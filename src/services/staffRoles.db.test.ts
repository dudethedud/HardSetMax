// Needs a real Postgres with migrations applied: set TEST_DATABASE_URL to run.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pino } from 'pino';
import type { Client, Guild, GuildMember, Role } from 'discord.js';
import { STAFF_GRACE_MS } from '../core/staffRoles.js';
import { createDb, type Db } from '../db/prisma.js';
import { STAFF_COLOUR_COOLDOWN_MS, StaffRoleService } from './staffRoles.js';

const url = process.env['TEST_DATABASE_URL'];
const GUILD = '900000000000000001';
const STAFF = '900000000000000050';
const id = (n: number) => `7000000000000000${String(n).padStart(2, '0')}`;

type FakeRole = { id: string; position: number; managed: boolean; data: Record<string, unknown>; guild: Guild; edit: ReturnType<typeof vi.fn>; setPosition: ReturnType<typeof vi.fn> };

function fakeGuild(features: string[] = ['ENHANCED_ROLE_COLORS', 'ROLE_ICONS']) {
  const roles = new Map<string, FakeRole>();
  const members = new Map<string, GuildMember>();
  let next = 100;
  const create = vi.fn((data: Record<string, unknown>) => Promise.resolve(addRole(String(next++), 1, data)));
  const guild = {
    id: GUILD,
    features,
    roles: {
      cache: roles,
      fetch: (rid: string) => Promise.resolve(roles.get(rid) ?? null),
      create,
      delete: vi.fn((rid: string) => {
        if (!roles.delete(rid)) return Promise.reject(Object.assign(new Error('Unknown Role'), { code: 10011 }));
        return Promise.resolve();
      }),
    },
    members: {
      me: { roles: { highest: { position: 50 } } },
      fetchMe: () => Promise.resolve(guild.members.me),
      cache: members,
      fetch: (uid: string) => (members.has(uid) ? Promise.resolve(members.get(uid)) : Promise.reject(new Error('Unknown Member'))),
    },
  } as unknown as Guild;
  function addRole(rid: string, position: number, data: Record<string, unknown> = {}): FakeRole {
    const role: FakeRole = {
      id: rid,
      position,
      managed: false,
      data,
      guild,
      edit: vi.fn((d: Record<string, unknown>) => (Object.assign(role.data, d), Promise.resolve(role))),
      setPosition: vi.fn((p: number) => ((role.position = p), Promise.resolve(role))),
    };
    roles.set(rid, role);
    return role;
  }
  addRole(STAFF, 20);
  function member(uid: string, roleIds: string[]): GuildMember {
    const cache = new Map(roleIds.map((r) => [r, {}]));
    const m = {
      id: uid,
      guild,
      user: { tag: `user${uid.slice(-2)}`, bot: false },
      roles: { cache, add: vi.fn((r: string | { id: string }) => (cache.set(typeof r === 'string' ? r : r.id, {}), Promise.resolve())) },
    } as unknown as GuildMember;
    members.set(uid, m);
    return m;
  }
  return { guild, roles, addRole, member, create };
}

const req = (over: Partial<Parameters<StaffRoleService['upsert']>[1]> = {}) => ({ name: 'soft boy', colour: '#ff77aa', colour2: '#a8d8f0', emoji: null, image: null, ...over });

describe.skipIf(!url)('staff colour roles', () => {
  const db: Db = createDb({ connectionString: url }, 3);
  const log = pino({ level: 'silent' });
  const client = { channels: { fetch: () => Promise.resolve(null) } } as unknown as Client;
  let now = new Date('2026-12-23T12:00:00Z');
  let timers: (() => void)[] = [];
  const service = () => new StaffRoleService(client, GUILD, db, log, () => now, (fn) => (timers.push(fn), null));

  beforeEach(async () => {
    now = new Date('2026-12-23T12:00:00Z');
    timers = [];
    await db.$transaction([db.staffColourRole.deleteMany(), db.staffRoleSettings.deleteMany(), db.settings.deleteMany()]);
  });
  afterAll(() => db.$disconnect());

  async function setup(features?: string[]) {
    const g = fakeGuild(features);
    const s = service();
    await s.load();
    expect(await s.setStaffRole(g.roles.get(STAFF) as unknown as Role)).toMatch(/^✅/);
    return { ...g, s };
  }

  it('the staff role must be below Carter, and not @everyone or managed', async () => {
    const g = fakeGuild();
    const s = service();
    const high = g.addRole('900000000000000060', 60);
    expect(await s.setStaffRole(high as unknown as Role)).toMatch(/must be \*\*above\*\*/);
    expect(await s.setStaffRole(g.addRole(GUILD, 0) as unknown as Role)).toMatch(/everyone/);
    expect(s.staffRoleId).toBeNull();
  });

  it('only staff can make one', async () => {
    const t = await setup();
    expect(await t.s.upsert(t.member(id(1), []), req())).toMatch(/Only members with/);
    expect(t.create).not.toHaveBeenCalled();
  });

  it('makes a gradient role with no permissions, right below the staff role, and gives it to them', async () => {
    const t = await setup();
    const m = t.member(id(1), [STAFF]);
    expect(await t.s.upsert(m, req({ emoji: '🌸' }))).toMatch(/^✅ Made your role/);
    const data = t.create.mock.calls[0]![0];
    expect(data).toMatchObject({ name: 'soft boy', colors: { primaryColor: 0xff77aa, secondaryColor: 0xa8d8f0 }, permissions: 0n, hoist: false, mentionable: false, unicodeEmoji: '🌸', icon: null });
    const roleId = t.s.roles.get(id(1))!;
    expect(t.roles.get(roleId)!.setPosition).toHaveBeenCalledWith(19, expect.anything()); // made at the bottom, moved to just under the staff role (20)
    expect(m.roles.cache.has(roleId)).toBe(true);
    expect(await db.staffColourRole.findUnique({ where: { userId: id(1) } })).toMatchObject({ roleId });
  });

  it('using it again edits the same role (after a cooldown)', async () => {
    const t = await setup();
    const m = t.member(id(1), [STAFF]);
    await t.s.upsert(m, req());
    expect(await t.s.upsert(m, req({ name: 'new name' }))).toMatch(/^⏳/);
    now = new Date(now.getTime() + STAFF_COLOUR_COOLDOWN_MS);
    expect(await t.s.upsert(m, req({ name: 'new name', colour2: null }))).toMatch(/^✅ Updated/);
    expect(t.create).toHaveBeenCalledTimes(1);
    const role = t.roles.get(t.s.roles.get(id(1))!)!;
    expect(role.data).toMatchObject({ name: 'new name', colors: { primaryColor: 0xff77aa, secondaryColor: null }, permissions: 0n });
  });

  it('falls back to one colour and no icon when the server lacks those features, and says so', async () => {
    const t = await setup([]);
    const reply = await t.s.upsert(t.member(id(1), [STAFF]), req({ emoji: '🌸' }));
    expect(reply).toMatch(/gradient/);
    expect(reply).toMatch(/icons/);
    const data = t.create.mock.calls[0]![0];
    expect(data['colors']).toEqual({ primaryColor: 0xff77aa, secondaryColor: null });
    expect(data).not.toHaveProperty('unicodeEmoji');
  });

  it('refuses bad input', async () => {
    const t = await setup();
    const m = t.member(id(1), [STAFF]);
    expect(await t.s.upsert(m, req({ colour: 'pink' }))).toMatch(/hex colour/);
    expect(await t.s.upsert(m, req({ colour2: 'blue' }))).toMatch(/colour2/);
    expect(await t.s.upsert(m, req({ name: '   ' }))).toMatch(/empty/);
    expect(await t.s.upsert(m, req({ emoji: 'heart' }))).toMatch(/one emoji/);
    expect(await t.s.upsert(m, req({ emoji: '🌸', image: { url: 'https://cdn.discordapp.com/a.png', size: 10 } }))).toMatch(/not both/);
    expect(await t.s.upsert(m, req({ image: { url: 'https://cdn.discordapp.com/a.png', size: 300 * 1024 } }))).toMatch(/256 KB/);
    expect(t.create).not.toHaveBeenCalled();
  });

  it('deletes the role 10 minutes after they lose the staff role, not if they get it back', async () => {
    const t = await setup();
    const m = t.member(id(1), [STAFF]);
    await t.s.upsert(m, req());
    const roleId = t.s.roles.get(id(1))!;
    m.roles.cache.delete(STAFF);
    await t.s.check(m);
    expect(timers).toHaveLength(1);
    expect(t.roles.has(roleId)).toBe(true);
    // Back within the grace: kept.
    m.roles.cache.set(STAFF, {} as never);
    await t.s.check(m);
    now = new Date(now.getTime() + STAFF_GRACE_MS);
    await t.s.check(m);
    expect(t.roles.has(roleId)).toBe(true);
    // Lost again for the whole grace: deleted.
    m.roles.cache.delete(STAFF);
    await t.s.check(m);
    now = new Date(now.getTime() + STAFF_GRACE_MS);
    timers.at(-1)!();
    await vi.waitFor(() => expect(t.roles.has(roleId)).toBe(false));
    expect(t.s.roles.has(id(1))).toBe(false);
    expect(await db.staffColourRole.findUnique({ where: { userId: id(1) } })).toBeNull();
  });

  it('puts their role back if something else took it off while they are staff', async () => {
    const t = await setup();
    const m = t.member(id(1), [STAFF]);
    await t.s.upsert(m, req());
    const roleId = t.s.roles.get(id(1))!;
    m.roles.cache.delete(roleId);
    await t.s.check(m);
    expect(m.roles.cache.has(roleId)).toBe(true);
  });

  it('deletes it at once when they leave, and forgets roles deleted by hand', async () => {
    const t = await setup();
    await t.s.upsert(t.member(id(1), [STAFF]), req());
    await t.s.upsert(t.member(id(2), [STAFF]), req());
    const left = t.s.roles.get(id(1))!;
    await t.s.onMemberLeave(t.guild, id(1));
    expect(t.roles.has(left)).toBe(false);
    const byHand = t.s.roles.get(id(2))!;
    await t.s.onRoleDelete({ id: byHand } as Role);
    expect(t.s.roles.size).toBe(0);
    expect(await db.staffColourRole.count()).toBe(0);
  });

  it('their own remove deletes it', async () => {
    const t = await setup();
    const m = t.member(id(1), [STAFF]);
    expect(await t.s.removeOwn(m)).toMatch(/don’t have/);
    await t.s.upsert(m, req());
    expect(await t.s.removeOwn(m)).toMatch(/^✅/);
    expect(t.s.roles.size).toBe(0);
  });

  it('pauses deletions when lots of staff lose the role at once', async () => {
    const t = await setup();
    const members = Array.from({ length: 12 }, (_, i) => t.member(id(i + 1), [STAFF]));
    for (const m of members) await t.s.upsert(m, req());
    for (const m of members) m.roles.cache.delete(STAFF);
    for (const m of members) await t.s.check(m);
    now = new Date(now.getTime() + STAFF_GRACE_MS);
    for (const m of members) await t.s.check(m);
    // The first 10 go; past that the brake holds the rest.
    expect(t.s.roles.size).toBe(2);
  });

  it('remembers roles across restarts', async () => {
    const t = await setup();
    await t.s.upsert(t.member(id(1), [STAFF]), req());
    const again = service();
    await again.load();
    expect(again.staffRoleId).toBe(STAFF);
    expect(again.roles.get(id(1))).toBe(t.s.roles.get(id(1)));
  });
});
