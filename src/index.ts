// The colour menu bot (docs/SPEC.md): starts after taking the gateway-leader lock,
// so only one copy is ever connected to Discord.
import { StaffRoleService } from './services/staffRoles.js';
import { BumpService } from './services/bump.js';
import { EmojiService } from './services/emojis.js';
import { mayStillRep } from './core/rep.js';
import { DISBOARD_BOT_ID } from './core/bump.js';
import type { Server } from 'node:http';
import { Events } from 'discord.js';
import { loadEnv } from './config/env.js';
import { explainDbError, pgConfig } from './db/connection.js';
import { createDb } from './db/prisma.js';
import { addMessageContentIfAllowed, createClient } from './discord/client.js';
import type { AppContext } from './discord/commands/types.js';
import { handleInteraction } from './discord/interactions.js';
import { registerCommands } from './discord/registerCommands.js';
import { createLogger } from './logger.js';
import { ColourMenuService } from './services/colourMenus.js';
import { DonationService } from './services/donations.js';
import { CheckinService } from './services/checkins.js';
import { RepService } from './services/rep.js';
import { DmQueue } from './services/dm.js';
import { startWebhookServer } from './services/webhookServer.js';
import { acquireGatewayLeader } from './services/gatewayLeader.js';
import { createShutdown } from './services/shutdown.js';
import { VERSION } from './version.js';

const SWEEP_EVERY_MS = 60 * 60_000;
/** Check-ins: message times are saved this often; the daily run is checked hourly. */
const ACTIVITY_FLUSH_MS = 5 * 60_000;
const CHECKIN_TICK_MS = 60 * 60_000;

const env = loadEnv();
const log = createLogger(env.LOG_LEVEL);
const shutdown = createShutdown(log);

// A signal while waiting for the lock just stops waiting.
const waiting = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    waiting.abort(new Error(signal));
    void shutdown.run(signal);
  });
}
process.on('unhandledRejection', (err) => log.error({ err }, 'unhandled promise rejection'));
process.on('uncaughtException', (err) => {
  log.fatal({ err }, 'uncaught exception');
  void shutdown.run('uncaughtException', 1);
});

log.info({ version: VERSION }, 'starting');
const connection = pgConfig(env.DATABASE_URL, { caCertPath: env.DATABASE_CA_CERT });

// Become the only connected copy before touching Discord.
const leader = await acquireGatewayLeader(connection, log, {
  signal: waiting.signal,
  onLost: () => log.warn('lost the database connection; retrying'),
  onRegained: () => log.info('database connection back'),
  onTakenOver: () => void shutdown.run('another copy took gateway-leader', 1),
}).catch((err: unknown) => {
  if (waiting.signal.aborted) return null; // Shutting down; shutdown.run exits.
  log.fatal({ err, hint: explainDbError(err) ?? undefined }, 'could not connect to the database');
  process.exit(1);
});
if (!leader) await new Promise(() => undefined);

const db = createDb(connection, env.DATABASE_POOL_MAX);
const client = createClient();
// Every DM the bot sends goes through one queue (docs/SPEC.md §10).
const dms = new DmQueue(client, db, log);
const colours = new ColourMenuService(client, env.GUILD_ID, db, log, dms);
const donations = new DonationService(client, env.GUILD_ID, db, log);
const checkins = new CheckinService(dms, client, env.GUILD_ID, db, log, env.CHECKIN_DMS === 'on');
const rep = new RepService(client, env.GUILD_ID, db, log, dms);
// Someone Carter sees repping never loses their colour, even if another bot briefly removes the repping role.
colours.stillReps = (member) => {
  if (!rep.roleId) return false;
  return mayStillRep(rep.repping(member));
};
const staffRoles = new StaffRoleService(client, env.GUILD_ID, db, log);
const bump = new BumpService(client, env.GUILD_ID, db, log);
const emojis = new EmojiService(client, env.GUILD_ID, log);
const ctx: AppContext = { env, log, db, client, colours, donations, checkins, rep, staffRoles, bump, emojis };

// Steps run in order: stop taking Ko-fi donations before the database closes.
let webhook: Server | null = null;
shutdown.add({
  name: 'webhook server',
  run: () =>
    new Promise<void>((resolve) => {
      if (!webhook) return resolve();
      webhook.close(() => resolve());
      webhook.closeIdleConnections();
    }),
});
shutdown.add({ name: 'discord', run: () => client.destroy() });
// Save the last few minutes of message times before the database closes.
shutdown.add({ name: 'check-in activity', run: () => checkins.flush().then(() => undefined) });
shutdown.add({ name: 'database', run: () => db.$disconnect() });
shutdown.add({ name: 'gateway-leader', run: () => leader!.release() });

const logErrors = (what: string) => (err: unknown) => log.error({ err }, `${what} failed`);
const sweep = () => {
  const guild = client.guilds.cache.get(env.GUILD_ID);
  // Rep first (it may give or take repping roles), then colours.
  if (guild) void rep.sweep(guild).then(() => colours.sweep(guild)).catch(logErrors('rep/colour sweep'));
  if (guild) void staffRoles.sweep(guild).catch(logErrors('staff role sweep'));
};

client.once(Events.ClientReady, (c) => {
  log.info({ user: c.user.tag }, 'connected to Discord');
  if (!c.guilds.cache.has(env.GUILD_ID)) log.error({ guildId: env.GUILD_ID }, 'the bot is not in the GUILD_ID server: invite it, then restart');
  // Catch up on anyone who stopped repping while the bot was offline, then every hour.
  sweep();
  setInterval(sweep, SWEEP_EVERY_MS).unref();
  const guild = c.guilds.cache.get(env.GUILD_ID);
  // Check-ins: note when tracking started, save message times every 5 minutes, and
  // check hourly (from a minute after start) whether today's run is due.
  void checkins.state().catch(logErrors('check-in start'));
  setInterval(() => void checkins.flush().catch(logErrors('check-in activity save')), ACTIVITY_FLUSH_MS).unref();
  if (guild) {
    const checkinTick = () => void checkins.tick(guild).catch(logErrors('check-in run'));
    setTimeout(checkinTick, 60_000).unref();
    setInterval(checkinTick, CHECKIN_TICK_MS).unref();
  }
});
client.on(Events.MessageCreate, (message) => {
  checkins.noteMessage(message);
  if (message.author.id === DISBOARD_BOT_ID) {
    bump.onMessage({ id: message.id, guildId: message.guildId, authorId: message.author.id, embeds: message.embeds.map((e) => ({ title: e.title, description: e.description, fields: e.fields })) }).catch(logErrors('bump check'));
  }
});
// DISBOARD may post "thinking…" and edit in "Bump done!". Messages aren't cached, so
// discord.js drops those edits: read them from the raw gateway event instead.
client.on(Events.Raw, (packet: { t?: string; d?: { id?: string; guild_id?: string; author?: { id?: string }; embeds?: { title?: string; description?: string; fields?: { name: string; value: string }[] }[] } }) => {
  if (packet.t !== 'MESSAGE_UPDATE' || packet.d?.author?.id !== DISBOARD_BOT_ID || !packet.d.id) return;
  bump.onMessage({ id: packet.d.id, guildId: packet.d.guild_id, authorId: packet.d.author.id, embeds: packet.d.embeds ?? [] }).catch(logErrors('bump check'));
});
client.on(Events.InteractionCreate, (interaction) => {
  handleInteraction(interaction, ctx).catch(logErrors('interaction handler'));
});
client.on(Events.PresenceUpdate, (_before, presence) => {
  if (!presence.member) return;
  rep
    .check(presence.member, presence)
    // Then the colour check, so someone seen online without the tag or status (after another
    // bot dropped their repping role while they were offline) loses their colour right away.
    // rep.check has fetched the real member if the event only had a placeholder.
    .then(() => {
      const member = presence.guild?.members.cache.get(presence.userId);
      return member && member.joinedTimestamp !== null ? colours.onMemberUpdate(member) : 0;
    })
    .catch(logErrors('rep/colour check'));
});
client.on(Events.GuildMemberAdd, (member) => {
  rep.check(member).catch(logErrors('rep check'));
});
// Server tag changes only arrive as user updates.
client.on(Events.UserUpdate, (before, after) => {
  rep.onUserUpdate(before, after).catch(logErrors('rep check'));
});
client.on(Events.GuildMemberUpdate, (_before, after) => {
  rep.check(after).catch(logErrors('rep check'));
  colours.onMemberUpdate(after).catch(logErrors('colour check'));
  staffRoles.check(after).catch(logErrors('staff role check'));
});
client.on(Events.GuildMemberRemove, (member) => {
  staffRoles.onMemberLeave(member.guild, member.id).catch(logErrors('staff role cleanup'));
});
client.on(Events.GuildRoleDelete, (role) => {
  staffRoles.onRoleDelete(role).catch(logErrors('staff role cleanup'));
});
client.on(Events.Error, (err) => log.error({ err }, 'discord client error'));

try {
  await colours.load();
  await rep.load();
  await staffRoles.load();
  await bump.load();
  // Ko-fi donations: only when a token is set, on the host's port.
  const port = env.WEBHOOK_PORT ?? env.SERVER_PORT;
  if (env.KOFI_VERIFICATION_TOKEN && port) {
    const token = env.KOFI_VERIFICATION_TOKEN;
    webhook = await startWebhookServer(port, (body) => donations.handleKofi(body, token), log);
  } else if (env.KOFI_VERIFICATION_TOKEN) {
    log.warn('KOFI_VERIFICATION_TOKEN is set but there is no port (WEBHOOK_PORT or SERVER_PORT): Ko-fi donations are off');
  }
  await registerCommands(env, log);
  const canReadEmbeds = await addMessageContentIfAllowed(client, env.DISCORD_TOKEN).catch((err: unknown) => {
    log.warn({ err }, 'could not check the Message Content intent');
    return false;
  });
  if (!canReadEmbeds) {
    log.warn('Message Content intent is off (Developer Portal → Bot): bump reminders can’t see DISBOARD’s bumps');
    bump.noteCantReadEmbeds();
  }
  await client.login(env.DISCORD_TOKEN);
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('disallowed intents')) log.fatal('Discord refused the intents. Turn on Server Members Intent and Presence Intent in the Developer Portal (Bot page).');
  else log.fatal({ err }, 'startup failed');
  await shutdown.run('startup failed', 1);
}
