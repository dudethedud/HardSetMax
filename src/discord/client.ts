import { ApplicationFlagsBitField, Client, GatewayIntentBits, IntentsBitField, Options, Routes, type APIApplication } from 'discord.js';

// GuildMembers is privileged (Developer Portal → Bot → Server Members Intent):
// needed to see role changes and to check everyone in the hourly sweep.
// GuildPresences is privileged (Developer Portal → Bot → Presence Intent): custom
// statuses, to see ".gg/femboii" for repping (never stored).
// GuildMessages (not privileged): when members talk, for check-in DMs, and DISBOARD's
// bump replies. Message text is never stored (see addMessageContentIfAllowed).
const REQUIRED_INTENTS = {
  Guilds: GatewayIntentBits.Guilds,
  GuildMembers: GatewayIntentBits.GuildMembers,
  GuildMessages: GatewayIntentBits.GuildMessages,
  GuildPresences: GatewayIntentBits.GuildPresences,
} as const;

export const REQUIRED_INTENT_NAMES = Object.keys(REQUIRED_INTENTS);

export function createClient(): Client {
  return new Client({
    intents: Object.values(REQUIRED_INTENTS),
    // Nothing the bot sends pings anyone.
    allowedMentions: { parse: [] },
    // The bot only needs to know *when* members talk (check-ins), never the messages
    // themselves: keep none in memory (discord.js keeps 200 per channel by default),
    // so every message in the server costs next to no CPU or memory.
    makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 0 }),
  });
}

/**
 * Message Content (privileged, Developer Portal → Bot → Message Content Intent) is only
 * for bump reminders: without it Discord hides embeds, and DISBOARD's next bump times
 * are in its "Bump done!" embed. Only DISBOARD's messages are read and none is stored.
 * Asking for it while it's switched off would stop Carter logging in, so ask Discord
 * first and only add it when it's on. Returns whether it was added.
 */
export async function addMessageContentIfAllowed(client: Client, token: string): Promise<boolean> {
  client.rest.setToken(token);
  const app = (await client.rest.get(Routes.currentApplication())) as APIApplication;
  const flags = new ApplicationFlagsBitField(app.flags ?? 0);
  if (!flags.any([ApplicationFlagsBitField.Flags.GatewayMessageContent, ApplicationFlagsBitField.Flags.GatewayMessageContentLimited])) return false;
  client.options.intents = new IntentsBitField([client.options.intents, GatewayIntentBits.MessageContent]).freeze();
  return true;
}
