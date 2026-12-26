// Bump reminders against Postgres, with a fake channel and clock.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pino } from 'pino';
import type { Client, Role } from 'discord.js';
import { DISBOARD_BOT_ID } from '../core/bump.js';
import { createDb, type Db } from '../db/prisma.js';
import { BumpService, type BumpMessage } from './bump.js';

const url = process.env['TEST_DATABASE_URL'];
const GUILD = '900000000000000001';
const CHANNEL = '900000000000000060';
const PING = '900000000000000061';

describe.skipIf(!url)('bump reminders', () => {
  const db: Db = createDb({ connectionString: url }, 3);
  const log = pino({ level: 'silent' });
  let clock = 1_798_200_000_000;
  let timers: { fn: () => void; ms: number }[] = [];
  type Sent = { content: string; allowedMentions: unknown; components: unknown[]; edits: unknown[] };
  let sent: Sent[] = [];
  const channel = {
    isSendable: () => true,
    send: (o: Omit<Sent, 'edits'>) => {
      const m: Sent & { edit: (e: unknown) => Promise<unknown> } = { ...o, edits: [], edit: (e: unknown) => (m.edits.push(e), Promise.resolve(m)) };
      sent.push(m);
      return Promise.resolve(m);
    },
  };
  const client = { channels: { fetch: (id: string) => Promise.resolve(id === CHANNEL ? channel : null) } } as unknown as Client;
  const service = () => new BumpService(client, GUILD, db, log, () => clock, (fn, ms) => (timers.push({ fn, ms }), null));
  const role = { id: PING, guild: { id: GUILD }, toString: () => `<@&${PING}>` } as unknown as Role;
  const s = (ms: number) => Math.floor(ms / 1000);
  const fire = async () => {
    const t = timers.pop()!;
    clock += t.ms;
    t.fn();
    await new Promise((r) => setTimeout(r, 50));
  };
  const done = (id: string, description: string, authorId = DISBOARD_BOT_ID): BumpMessage => ({ id, guildId: GUILD, authorId, embeds: [{ title: 'Bump done! :thumbsup:', description }] });

  beforeEach(async () => {
    await db.bumpSettings.deleteMany();
    timers = [];
    sent = [];
  });
  afterAll(() => db.$disconnect());

  it('a quick bump: reminds 30 minutes later with the quick bumps left, pinging the role', async () => {
    const b = service();
    await b.load();
    expect(await b.setup(CHANNEL, role)).toMatch(/pinging/);
    const quick = clock + 30 * 60_000;
    const text = `⚡ Bumped early with **DISBOARD Pro**! Used 1 accelerated bump (7 of 12 left).\n\nReminder set for <t:${s(quick)}:F> (<t:${s(quick)}:R>), when a DISBOARD Pro accelerated bump becomes available. A normal bump is possible <t:${s(clock + 7_200_000)}:R>.`;
    expect(await b.onMessage(done('m1', text))).toBe(true);
    // The same message again (DISBOARD edits it) is counted once.
    expect(await b.onMessage(done('m1', text))).toBe(false);
    expect(timers.at(-1)!.ms).toBe(30 * 60_000);
    expect(b.status()).toMatch(/quick bump/);
    expect(b.status()).toMatch(/7 of 12/);
    await fire();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.content).toContain(`<@&${PING}>`);
    expect(sent[0]!.content).toContain('Quick bump ready');
    expect(sent[0]!.content).toContain('7 of 12 quick bumps left');
    expect(sent[0]!.allowedMentions).toEqual({ parse: [], roles: [PING] });
    expect(sent[0]!.components).toHaveLength(1); // the "I bumped" button
    // Safety repeat armed for 2 hours later.
    expect(timers.at(-1)!.ms).toBe(7_200_000);
  });

  it('no quick bumps left: reminds at the normal time; unreadable: after 2 hours', async () => {
    const b = service();
    await b.load();
    await b.setup(CHANNEL, null);
    await b.onMessage(done('m2', `Used 1 accelerated bump (0 of 12 left). A normal bump is possible <t:${s(clock + 7_200_000)}:R>.`));
    expect(timers.at(-1)!.ms).toBe(7_200_000);
    await fire();
    expect(sent[0]!.content).toMatch(/^🔔 \*\*Time to bump!\*\*/);
    await b.onMessage(done('m3', 'Check it out on DISBOARD.'));
    expect(timers.at(-1)!.ms).toBe(7_200_000);
  });

  it('ignores other bots, other servers and DISBOARD messages that aren’t a bump', async () => {
    const b = service();
    await b.load();
    await b.setup(CHANNEL, null);
    expect(await b.onMessage(done('x1', 'Bump done!', '123'))).toBe(false);
    expect(await b.onMessage({ ...done('x2', 'Bump done!'), guildId: '999' })).toBe(false);
    expect(await b.onMessage({ id: 'x3', guildId: GUILD, authorId: DISBOARD_BOT_ID, embeds: [{ description: 'With DISBOARD Pro, this server can be bumped …' }] })).toBe(false);
    expect(b.state.nextAt).toBeNull();
  });

  it('survives a restart, and a reminder missed while offline is sent on start', async () => {
    const b = service();
    await b.load();
    await b.setup(CHANNEL, role);
    await b.onMessage(done('m4', `Reminder set for <t:${s(clock + 1_800_000)}:F>, when a DISBOARD Pro accelerated bump becomes available. A normal bump is possible <t:${s(clock + 7_200_000)}:R>.`));
    timers = [];
    clock += 3_600_000; // offline past the reminder
    const restarted = service();
    await restarted.load();
    expect(timers.at(-1)!.ms).toBe(0);
    await fire();
    expect(sent).toHaveLength(1);
  });

  it('refuses @everyone as the ping, and off stops reminders', async () => {
    const b = service();
    await b.load();
    expect(await b.setup(CHANNEL, { id: GUILD, guild: { id: GUILD } } as unknown as Role)).toMatch(/not @everyone/);
    await b.setup(CHANNEL, null);
    expect(await b.off()).toMatch(/off/);
    expect(await b.onMessage(done('m5', 'Bump done!'))).toBe(true);
    expect(b.status()).toMatch(/off/);
  });

  it('"I bumped": next reminder in 30 minutes (2 hours with no quick bumps left), counted once, button taken off', async () => {
    const b = service();
    await b.load();
    await b.setup(CHANNEL, role);
    expect(await b.remindNow()).toMatch(/Reminder posted/);
    expect(sent).toHaveLength(1);
    expect((await b.tapBumped('u1')).content).toMatch(/Thanks for bumping!.*quick bump/);
    expect(timers.at(-1)!.ms).toBe(30 * 60_000);
    expect(sent[0]!.edits).toEqual([{ components: [] }]);
    // A second tap right after is the same bump.
    expect((await b.tapBumped('u2')).content).toMatch(/Already noted/);
    expect(timers.at(-1)!.ms).toBe(30 * 60_000);
    await fire();
    expect(sent[1]!.content).toContain('Quick bump ready');
    // A public "Bump done!" saying 0 left, then a tap later: 2 hours.
    await b.onMessage(done('m6', `Used 1 accelerated bump (0 of 12 left). A normal bump is possible <t:${s(clock + 7_200_000)}:R>.`));
    clock += 10 * 60_000;
    expect((await b.tapBumped('u1')).content).not.toMatch(/quick/);
    expect(timers.at(-1)!.ms).toBe(7_200_000);
  });

  it('safety repeat: nobody bumps after a reminder, so it reminds again 2 hours later, saying so', async () => {
    const b = service();
    await b.load();
    await b.setup(CHANNEL, null);
    await b.remindNow();
    expect(timers.at(-1)!.ms).toBe(7_200_000);
    await fire();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.content).toContain('Still time to bump');
    expect(sent[0]!.edits).toEqual([{ components: [] }]); // only the newest keeps its button
    expect((await service().tapBumped('u1')).content).toMatch(/off/); // a fresh service before load knows nothing
  });

  it('all quick bumps used: DISBOARD’s 2-hour time is a normal bump, and taps can’t pull it earlier', async () => {
    const b = service();
    await b.load();
    await b.setup(CHANNEL, null);
    await b.remindNow();
    // The real 8:28 message: no "accelerated", no "of 12 left", just the reminder time.
    await b.onMessage(done('m7', `Check it out on DISBOARD.\n\nReminder set for <t:${s(clock + 7_200_000)}:F> (<t:${s(clock + 7_200_000)}:R>).`));
    expect(timers.at(-1)!.ms).toBe(7_200_000);
    expect(b.state.quick).toBe(false);
    clock += 10 * 60_000;
    expect((await b.tapBumped('u1')).content).toMatch(/already confirmed/);
    expect(timers.at(-1)!.ms).toBe(7_200_000);
    await fire();
    expect(sent.at(-1)!.content).toMatch(/Time to bump/);
    expect(sent.at(-1)!.content).toContain('Only tap **I bumped** if DISBOARD said **bumped this server**');
  });

  it('status warns when the Message Content intent is off', async () => {
    const b = service();
    await b.load();
    await b.setup(CHANNEL, null);
    expect(b.status()).not.toMatch(/Message Content/);
    b.noteCantReadEmbeds();
    expect(b.status()).toMatch(/turn on \*\*Message Content Intent\*\*/);
  });

  it('the dropdown after a tap: 0 left switches to 2 hours, a number comes back to 30 minutes, DISBOARD’s own count wins', async () => {
    const b = service();
    await b.load();
    await b.setup(CHANNEL, null);
    await b.remindNow();
    const tap = await b.tapBumped('u1');
    expect(tap.components).toHaveLength(1); // the dropdown
    expect(timers.at(-1)!.ms).toBe(30 * 60_000);
    // "0 left": the pending reminder becomes the normal 2 hours after the bump.
    expect(await b.setQuickLeft(0, 'member')).toMatch(/0 of 12 .*normal bump/);
    expect(timers.at(-1)!.ms).toBe(7_200_000);
    expect(b.status()).toMatch(/0 of 12/);
    // Later someone says one came back: 30 minutes after the bump (or now, if that's passed).
    expect(await b.setQuickLeft(1, 'member')).toMatch(/1 of 12 .*quick bump/);
    expect(b.state.quick).toBe(true);
    expect(await b.setQuickLeft(null, 'member')).toMatch(/stays/);
    // A second tap right after doesn't ask again.
    expect((await b.tapBumped('u2')).components).toHaveLength(0);
    // DISBOARD's public count for the bump wins over a member's answer; an admin can still set it.
    clock += 40 * 60_000;
    await b.onMessage(done('m8', `Used 1 accelerated bump (6 of 12 left). Reminder set for <t:${s(clock + 1_800_000)}:F>, when a DISBOARD Pro accelerated bump becomes available.`));
    expect(await b.setQuickLeft(2, 'member')).toMatch(/DISBOARD already said: 6 of 12/);
    expect(await b.setQuickLeft(2, 'admin')).toMatch(/Saved: 2 of 12/);
    expect(await b.setQuickLeft(13, 'admin')).toMatch(/0 to 12/);
  });
});
