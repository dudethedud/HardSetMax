// Needs a real Postgres with migrations applied: set TEST_DATABASE_URL to run.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pino } from 'pino';
import { Collection, PermissionsBitField, type Client, type Guild, type GuildMember, type Presence, type Role, type User } from 'discord.js';
import { createDb, type Db } from '../db/prisma.js';
import { DmQueue } from './dm.js';
import { RepService } from './rep.js';

const url = process.env['TEST_DATABASE_URL'];
const GUILD = '900000000000000001';
const REP = '900000000000000090';
const LOG = '900000000000000091';
const id = (n: number) => `7000000000000000${String(n).padStart(2, '0')}`;
const MIN = 60_000;

describe.skipIf(!url)('repping (replaces roletag)', () => {
  const db: Db = createDb({ connectionString: url }, 3);

  beforeEach(async () => {
    await db.$transaction([db.repMember.deleteMany(), db.repSettings.deleteMany(), db.settings.deleteMany()]);
    await db.settings.create({ data: { guildId: GUILD, logChannelId: LOG } });
  });
  afterAll(() => db.$disconnect());

  function setup() {
    const clock = { now: new Date('2026-12-11T20:00:00Z') };
    const dms: string[] = [];
    const logged: string[] = [];
    /** Timers the service set (run them to "wait" for the grace). */
    const timers: (() => void)[] = [];
    const roles = new Collection<string, Role>();
    const members = new Collection<string, GuildMember>();
    const guild = {
      id: GUILD,
      name: 'Soft Hearts',
      roles: { cache: roles },
      members: {
        me: { roles: { highest: { position: 50 } } },
        cache: members,
        fetch: (q?: string | { user: string }) => {
          const uid = typeof q === 'object' ? q.user : q;
          return uid === undefined ? Promise.resolve(members) : members.has(uid) ? Promise.resolve(members.get(uid)) : Promise.reject(new Error('Unknown Member'));
        },
      },
    } as unknown as Guild;
    roles.set(REP, { id: REP, guild, managed: false, position: 10, permissions: new PermissionsBitField(0n) } as unknown as Role);
    /** A member: whether they wear the tag, and their presence (null = offline/unknown). */
    const member = (n: number, o: { tag?: boolean; status?: string | null; roles?: string[]; online?: boolean } = {}) => {
      const cache = new Collection<string, unknown>((o.roles ?? []).map((r) => [r, {}]));
      const m = {
        id: id(n),
        guild,
        user: { bot: false, primaryGuild: o.tag ? { identityGuildId: GUILD, identityEnabled: true, tag: 'SOFT', badge: null } : null },
        presence: o.online === false ? null : { status: 'online', activities: o.status ? [{ type: 4, state: o.status }] : [] },
        roles: {
          cache,
          add: (r: string) => (cache.set(r, {}), Promise.resolve()),
          remove: (r: string) => (cache.delete(r), Promise.resolve()),
        },
        send: (msg: { components: { toJSON(): unknown }[] }) => (dms.push(JSON.stringify(msg.components.map((c) => c.toJSON()))), Promise.resolve({})),
      } as unknown as GuildMember;
      members.set(m.id, m);
      return m;
    };
    const client = {
      channels: { fetch: (cid: string) => Promise.resolve(cid === LOG ? { isSendable: () => true, send: (o: { embeds: { toJSON(): { description?: string; title?: string } }[] }) => (logged.push(o.embeds[0]!.toJSON().description ?? o.embeds[0]!.toJSON().title ?? ''), Promise.resolve({})) } : null) },
    } as unknown as Client;
    const queue = new DmQueue(client, db, pino({ level: 'silent' }), () => clock.now.getTime(), () => Promise.resolve());
    const service = new RepService(client, GUILD, db, pino({ level: 'silent' }), queue, () => clock.now, (fn) => (timers.push(fn), null));
    const has = (m: GuildMember) => m.roles.cache.has(REP);
    const later = (ms: number) => (clock.now = new Date(clock.now.getTime() + ms));
    return { service, guild, member, dms, logged, timers, has, later };
  }

  async function ready() {
    const t = setup();
    await t.service.load();
    await t.service.setRole(REP);
    return t;
  }

  it('wearing the server tag or ".gg/femboii" in a status gives the role straight away, with the welcome guide', async () => {
    const t = await ready();
    const tagged = t.member(1, { tag: true });
    await t.service.check(tagged);
    expect(t.has(tagged)).toBe(true);
    const statused = t.member(2, { status: 'come hang .gg/femboii' });
    await t.service.check(statused);
    expect(t.has(statused)).toBe(true);
    expect(t.dms).toHaveLength(2);
    expect(t.dms[0]).toContain('thank u for repping');
    expect(t.logged).toEqual([`🏷️ <@${id(1)}> started repping ♡`, `🏷️ <@${id(2)}> started repping ♡`]);
    // Someone who doesn't rep: nothing happens.
    const plain = t.member(3, { status: 'hi' });
    await t.service.check(plain);
    expect(t.has(plain)).toBe(false);
  });

  it('stopping: the role comes off only after 10 minutes; repping again in time keeps it', async () => {
    const t = await ready();
    const m = t.member(1, { status: 'nothing here', roles: [REP] });
    await t.service.check(m);
    expect(t.has(m)).toBe(true); // grace started
    expect(t.timers).toHaveLength(1);
    t.later(9 * MIN);
    await t.service.check(m);
    expect(t.has(m)).toBe(true);
    t.later(MIN);
    await t.service.check(m);
    expect(t.has(m)).toBe(false);
    expect(t.logged.at(-1)).toBe(`🏷️ <@${id(1)}> stopped repping, so their repping role came off.`);

    // Back within the grace (they put the tag on after 5 minutes): nothing is lost, even later.
    await t.service.check(t.member(2, { status: 'nothing', roles: [REP] }));
    t.later(5 * MIN);
    const back = t.member(2, { tag: true, roles: [REP] });
    await t.service.check(back);
    t.later(10 * MIN);
    await t.service.check(back);
    expect(t.has(back)).toBe(true);
  });

  it('offline or invisible members keep their rep (their status is hidden)', async () => {
    const t = await ready();
    const m = t.member(1, { online: false, roles: [REP] });
    await t.service.check(m);
    t.later(60 * MIN);
    await t.service.check(m);
    expect(t.has(m)).toBe(true);
    expect(t.timers).toHaveLength(0);
  });

  it('the welcome guide is sent at most once every 30 days', async () => {
    const t = await ready();
    const m = t.member(1, { tag: true });
    await t.service.check(m);
    await m.roles.remove(REP);
    t.later(24 * 60 * MIN);
    await t.service.check(m);
    expect(t.dms).toHaveLength(1);
    await m.roles.remove(REP);
    t.later(31 * 24 * 60 * MIN);
    await t.service.check(m);
    expect(t.dms).toHaveLength(2);
  });

  it('many reps ending at once (a glitch): removals pause, staff are told once', async () => {
    const t = await ready();
    const all = Array.from({ length: 12 }, (_, i) => t.member(i, { status: 'x', roles: [REP] }));
    for (const m of all) await t.service.check(m); // grace starts for everyone
    t.later(11 * MIN);
    for (const m of all) await t.service.check(m);
    expect(all.filter((m) => !t.has(m))).toHaveLength(10);
    expect(all.filter((m) => t.has(m))).toHaveLength(2);
    expect(t.logged.filter((l) => l.includes('stopped repping within 5 minutes'))).toHaveLength(1);
  });

  it('the sweep checks everyone; nothing happens before a role is set', async () => {
    const t = setup();
    await t.service.load();
    t.member(1, { tag: true });
    expect(await t.service.sweep(t.guild)).toEqual({ checked: 0 });
    await t.service.setRole(REP);
    t.member(2, { status: '.gg/femboii' });
    expect(await t.service.sweep(t.guild)).toEqual({ checked: 2 });
    expect(t.service.counts(t.guild)).toEqual({ withRole: 2, tag: 1, status: 1 });
  });

  it('presence passed with the event wins over the cached one', async () => {
    const t = await ready();
    const m = t.member(1, { status: 'old status' });
    await t.service.check(m, { status: 'online', activities: [{ type: 4, state: 'NEW .GG/FEMBOII' }] } as unknown as Presence);
    expect(t.has(m)).toBe(true);
  });

  it('extra tag servers: wearing the exclusives server tag gives the role too; removing it stops counting', async () => {
    const t = await ready();
    const EXCLUSIVES = '900000000000000777';
    const m = t.member(1);
    (m.user as unknown as { primaryGuild: unknown }).primaryGuild = { identityGuildId: EXCLUSIVES, identityEnabled: true, tag: 'VIP', badge: null };
    await t.service.check(m);
    expect(t.has(m)).toBe(false);
    expect(await t.service.addTagServer(EXCLUSIVES)).toEqual({ ok: true });
    expect(await t.service.addTagServer(EXCLUSIVES)).toMatchObject({ ok: false });
    expect(await t.service.addTagServer(GUILD)).toMatchObject({ ok: false });
    await t.service.check(m);
    expect(t.has(m)).toBe(true);
    expect((await t.service.settings()).tagGuildIds).toEqual([EXCLUSIVES]);
    expect(await t.service.removeTagServer(EXCLUSIVES)).toBe(true);
    expect(await t.service.removeTagServer(EXCLUSIVES)).toBe(false);
    await t.service.check(m); // no longer reps: the 10-minute grace starts
    t.later(11 * MIN);
    await t.service.check(m);
    expect(t.has(m)).toBe(false);
  });

  it('a placeholder member (came online, not cached: no roles, no join date) is fetched fresh before deciding', async () => {
    const t = await ready();
    // The real member has the repping role but doesn't rep any more.
    const real = t.member(1, { status: 'nothing here', roles: [REP] });
    const placeholder = { ...real, joinedTimestamp: null, roles: { cache: new Collection() } } as unknown as GuildMember;
    await t.service.check(placeholder);
    expect(t.timers).toHaveLength(1); // the grace started for the real member
    t.later(11 * MIN);
    await t.service.check(placeholder);
    expect(t.has(real)).toBe(false); // removed: it saw the real roles
    // And someone who reps and already has the role: no second "started repping".
    const rep = t.member(2, { tag: true, roles: [REP] });
    const before = t.logged.length;
    await t.service.check({ ...rep, joinedTimestamp: null, roles: { cache: new Collection() } } as unknown as GuildMember);
    expect(t.logged.length).toBe(before + 0);
    expect(t.dms).toHaveLength(0);
  });

  it('putting the server tag on arrives as a user update: the role is given straight away', async () => {
    const t = await ready();
    const m = t.member(1, { status: 'hi' });
    (t.guild as unknown as { members: { cache: Collection<string, GuildMember> } }).members.cache.set(m.id, m);
    const client = (t.service as unknown as { client: { guilds?: unknown } }).client;
    client.guilds = { cache: new Map([[GUILD, t.guild]]) };
    const before = { id: m.id, primaryGuild: null } as unknown as User;
    const after = { id: m.id, primaryGuild: { identityGuildId: GUILD, identityEnabled: true, tag: 'SOFT', badge: null } } as unknown as User;
    (m.user as unknown as { primaryGuild: unknown }).primaryGuild = after.primaryGuild;
    await t.service.onUserUpdate(before, after);
    expect(t.has(m)).toBe(true);
    // A user change that isn't the tag (e.g. a new avatar): nothing to do.
    const other = t.member(2, { tag: true });
    await t.service.onUserUpdate({ id: other.id, primaryGuild: null } as unknown as User, { id: other.id, primaryGuild: null } as unknown as User);
    expect(t.has(other)).toBe(false);
  });
});
