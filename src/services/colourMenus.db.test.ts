// Needs a real Postgres with migrations applied: set TEST_DATABASE_URL to run.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pino } from 'pino';
import { Collection, ComponentType, DiscordAPIError, MessageFlags, PermissionFlagsBits, PermissionsBitField, RESTJSONErrorCodes, type Client, type GuildMember, type Role } from 'discord.js';
import { createDb, type Db } from '../db/prisma.js';
import { ColourMenuService, MENU_SELECT_PREFIX, REP_MESSAGE } from './colourMenus.js';
import { DmQueue } from './dm.js';

const url = process.env['TEST_DATABASE_URL'];
const GUILD = '900000000000000001';
const BOT_TOP = '900000000000000099';
const TAG = '900000000000000010';
const STATUS = '900000000000000011';
const ROSE = '900000000000000020';
const GOLD = '900000000000000021';
const MOCHA = '900000000000000022';
const CANDY = '900000000000000023';
const HOLLY = '900000000000000024';
const MOD = '900000000000000030';
const HIGH = '900000000000000031';
const LOG = '900000000000000040';
const CHANNEL = '900000000000000041';
const USER = '100000000000000001';

describe.skipIf(!url)('colour menus', () => {
  const db: Db = createDb({ connectionString: url }, 3);

  beforeEach(async () => {
    await db.$transaction([db.menuColour.deleteMany(), db.colourMenu.deleteMany(), db.unlockRole.deleteMany(), db.settings.deleteMany()]);
  });
  afterAll(() => db.$disconnect());

  function setup() {
    const roles = new Collection<string, Role>();
    const guild = {
      id: GUILD,
      name: 'femboii',
      roles: { cache: roles },
      members: { me: { roles: { highest: { position: 50 } } }, fetch: () => Promise.resolve(members) },
    } as unknown as Role['guild'];
    const role = (id: string, name: string, position: number, perms: bigint = 0n, managed = false) => {
      const r = { id, name, position, managed, guild, permissions: new PermissionsBitField(perms), toString: () => `<@&${id}>` } as unknown as Role;
      roles.set(id, r);
      return r;
    };
    role(BOT_TOP, 'Bot', 50);
    const roleObjs = {
      tag: role(TAG, 'Repper (tag)', 5),
      status: role(STATUS, 'Repper (status)', 5),
      rose: role(ROSE, 'Rose ⸝⸝', 10),
      gold: role(GOLD, 'Gold ⸝⸝', 10),
      mocha: role(MOCHA, 'Mocha ⸝⸝', 10),
      candy: role(CANDY, 'Candy Cane', 10),
      holly: role(HOLLY, 'Holly Green', 10),
      mod: role(MOD, 'Mod colour', 10, PermissionFlagsBits.KickMembers),
      high: role(HIGH, 'Above bot', 60),
    };
    const members = new Collection<string, GuildMember>();
    const changes: string[] = [];
    const dms: { to: string; content: string }[] = [];
    const closedDms = new Set<string>();
    const member = (id: string, start: string[]) => {
      const cache = new Collection<string, Role>(start.map((r) => [r, roles.get(r)!]));
      const m = {
        id,
        guild,
        user: { bot: false, tag: `user${id.slice(-2)}` },
        displayName: `user${id.slice(-2)}`,
        displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png',
        send: (o: { content: string }) => (closedDms.has(id) ? Promise.reject(new DiscordAPIError({ message: 'Cannot send messages to this user', code: RESTJSONErrorCodes.CannotSendMessagesToThisUser }, RESTJSONErrorCodes.CannotSendMessagesToThisUser, 403, 'POST', '/channels/x/messages', {})) : (dms.push({ to: id, content: o.content }), Promise.resolve())),
        roles: {
          cache,
          set: (ids: string[]) => {
            cache.clear();
            for (const r of ids) cache.set(r, roles.get(r)!);
            changes.push(`set:${ids.join(',')}`);
            return Promise.resolve();
          },
          remove: (ids: string[]) => {
            for (const r of ids) cache.delete(r);
            changes.push(`remove:${ids.join(',')}`);
            return Promise.resolve();
          },
        },
      } as unknown as GuildMember;
      members.set(id, m);
      return m;
    };
    const sent: { channelId: string; opts: Record<string, unknown> }[] = [];
    const messages = new Map<string, { id: string; edits: unknown[]; deleted: boolean; edit: (o: unknown) => Promise<unknown>; delete: () => Promise<unknown> }>();
    const channel = (channelId: string) => ({
      id: channelId,
      isSendable: () => true,
      isTextBased: () => true,
      messages: { fetch: (mid: string) => (messages.get(mid) && !messages.get(mid)!.deleted ? Promise.resolve(messages.get(mid)) : Promise.reject(new Error('Unknown Message'))) },
      send: (opts: Record<string, unknown>) => {
        sent.push({ channelId, opts });
        const msg = { id: `m${sent.length}`, edits: [] as unknown[], deleted: false, edit: (o: unknown) => (msg.edits.push(o), Promise.resolve(msg)), delete: () => ((msg.deleted = true), Promise.resolve(msg)) };
        messages.set(msg.id, msg);
        return Promise.resolve(msg);
      },
    });
    const client = { guilds: { cache: new Map([[GUILD, guild]]) }, channels: { fetch: (id: string) => Promise.resolve(channel(id)) } } as unknown as Client;
    const clock = { now: 1_800_000_000_000 };
    const log = pino({ level: 'silent' });
    // The real shared DM queue, on the test clock (its 3-second gap doesn't really wait).
    const service = new ColourMenuService(client, GUILD, db, log, new DmQueue(client, db, log, () => clock.now, () => Promise.resolve()), () => clock.now);
    const pauses: number[] = [];
    service.pause = (ms) => (pauses.push(ms), Promise.resolve());
    return { service, guild, roles: roleObjs, member, changes, sent, messages, channel, dms, closedDms, pauses, clock };
  }

  async function withMenus(t: ReturnType<typeof setup>) {
    await t.service.createMenu('Pinks/Magentas', '🫐', null);
    await t.service.createMenu('Golds/Browns', null, null);
    const all = await t.service.menus();
    const pinks = all.find((x) => x.title === 'Pinks/Magentas');
    const golds = all.find((x) => x.title === 'Golds/Browns');
    await t.service.addColour(pinks!.id, t.roles.rose);
    await t.service.addColour(golds!.id, t.roles.gold);
    await t.service.addColour(golds!.id, t.roles.mocha);
    await t.service.addUnlockRole(t.roles.tag);
    await t.service.addUnlockRole(t.roles.status);
    return { pinks: pinks!.id, golds: golds!.id };
  }

  it('only safe, reachable roles go in menus, once', async () => {
    const t = setup();
    await t.service.createMenu('Pinks', null, null);
    const [menu] = await t.service.menus();
    expect(await t.service.addColour(menu!.id, t.roles.mod)).toMatch(/moderator or admin/);
    expect(await t.service.addColour(menu!.id, t.roles.high)).toMatch(/above the bot/);
    expect(await t.service.addColour(menu!.id, t.roles.rose)).toMatch(/Added/);
    expect(await t.service.addColour(menu!.id, t.roles.rose)).toMatch(/already in/);
    await t.service.addUnlockRole(t.roles.tag);
    expect(await t.service.addColour(menu!.id, t.roles.tag)).toMatch(/unlock role/);
    expect(await t.service.addUnlockRole(t.roles.rose)).toMatch(/colour role/);
  });

  it('reppers pick one colour across all menus; others are told how to unlock', async () => {
    const t = setup();
    const m = await withMenus(t);
    const stranger = t.member(USER, ['member']);
    expect(await t.service.pick(stranger, m.pinks, ROSE)).toBe(REP_MESSAGE);
    expect(t.changes).toEqual([]);

    const repper = t.member('100000000000000002', ['member', TAG]);
    expect(await t.service.pick(repper, m.pinks, ROSE)).toMatch(/You're now/);
    expect([...repper.roles.cache.keys()]).toEqual(['member', TAG, ROSE]);
    // Picking from another menu swaps it.
    expect(await t.service.pick(repper, m.golds, GOLD)).toMatch(/You're now/);
    expect([...repper.roles.cache.keys()]).toEqual(['member', TAG, GOLD]);
    expect(await t.service.pick(repper, m.golds, GOLD)).toMatch(/already wearing/);
    // A colour from a different menu than the dropdown is refused.
    expect(await t.service.pick(repper, m.pinks, GOLD)).toMatch(/isn’t available/);
    expect(await t.service.pick(repper, m.golds, 'none')).toMatch(/removed/);
    expect([...repper.roles.cache.keys()]).toEqual(['member', TAG]);
  });

  it('free menus: anyone picks one colour from them, worn alongside a repper colour, and never taken off', async () => {
    const t = setup();
    // Works even before any unlock role is set up.
    await t.service.createMenu('Christmas Colours', '🎄', null, true);
    const [xmas] = await t.service.menus();
    await t.service.addColour(xmas!.id, t.roles.candy);
    await t.service.addColour(xmas!.id, t.roles.holly);
    const stranger = t.member(USER, ['member']);
    expect(await t.service.pick(stranger, xmas!.id, CANDY)).toMatch(/You're now/);
    expect(await t.service.pick(stranger, xmas!.id, HOLLY)).toMatch(/You're now/);
    expect([...stranger.roles.cache.keys()]).toEqual(['member', HOLLY]); // one at a time

    const m = await withMenus(t);
    // A repper wears one repper colour and one Christmas colour; each only swaps within its own slot.
    const repper = t.member('100000000000000002', ['member', TAG]);
    await t.service.pick(repper, m.pinks, ROSE);
    expect(await t.service.pick(repper, xmas!.id, CANDY)).toMatch(/You're now/);
    expect([...repper.roles.cache.keys()]).toEqual(['member', TAG, ROSE, CANDY]);
    await t.service.pick(repper, m.golds, GOLD);
    expect([...repper.roles.cache.keys()]).toEqual(['member', TAG, CANDY, GOLD]);
    await t.service.pick(repper, xmas!.id, HOLLY);
    expect([...repper.roles.cache.keys()]).toEqual(['member', TAG, GOLD, HOLLY]);
    await t.service.pick(repper, xmas!.id, 'none');
    expect([...repper.roles.cache.keys()]).toEqual(['member', TAG, GOLD]);
    await t.service.pick(repper, xmas!.id, CANDY);
    // Non-reppers still can't pick from the other menus.
    expect(await t.service.pick(stranger, m.pinks, ROSE)).toBe(REP_MESSAGE);

    // Christmas colours stay: on member updates, when a repper stops repping, and in the sweep.
    expect(await t.service.onMemberUpdate(stranger)).toBe(0);
    // A repper who stops repping loses the repper colour but keeps the Christmas one.
    repper.roles.cache.delete(TAG);
    expect(await t.service.onMemberUpdate(repper)).toBe(1);
    expect([...repper.roles.cache.keys()]).toEqual(['member', CANDY]);
    expect(t.dms).toHaveLength(1);

    // The menu says it's free.
    expect(JSON.stringify(t.service.render((await t.service.menus()).find((x) => x.id === xmas!.id)!, t.guild))).toContain('Free for everyone');

    // Decoration: shown at the top and bottom of the box, and can be removed.
    const decor = '<a:snowball2:1> <a:snowball1:2> <a:reindeer_smoosh:3> <:blanket:4>';
    await t.service.editMenu(xmas!.id, { decor });
    const box = (t.service.render((await t.service.menus()).find((x) => x.id === xmas!.id)!, t.guild).components!.at(-1) as { toJSON: () => { components: { content?: string }[] } }).toJSON().components;
    expect(box[0]!.content).toBe(decor);
    expect(box.at(-1)!.content).toBe(decor);
    await t.service.editMenu(xmas!.id, { decor: null });
    expect(JSON.stringify(t.service.render((await t.service.menus()).find((x) => x.id === xmas!.id)!, t.guild))).not.toContain('snowball');

    // Made reppers-only again: non-reppers lose its colours at the next check.
    expect(await t.service.editMenu(xmas!.id, { free: false })).toMatch(/needs an unlock role again/);
    expect(await t.service.check(stranger)).toBe(1);
    expect([...stranger.roles.cache.keys()]).toEqual(['member']);
  });

  it('losing the last unlock role takes the colour off (and logs it); keeping one does not', async () => {
    const t = setup();
    await withMenus(t);
    await t.service.setLogChannel(LOG);
    const both = t.member('100000000000000003', [TAG, STATUS, ROSE]);
    both.roles.cache.delete(TAG);
    expect(await t.service.check(both)).toBe(0);
    both.roles.cache.delete(STATUS);
    expect(await t.service.check(both)).toBe(1);
    expect([...both.roles.cache.keys()]).toEqual([]);
    expect(t.sent.at(-1)).toMatchObject({ channelId: LOG, opts: { allowedMentions: { parse: [] } } });
    const embed = (t.sent.at(-1)!.opts['embeds'] as { toJSON(): Record<string, unknown> }[])[0]!.toJSON();
    expect(embed).toMatchObject({
      title: '🎨 Colour removed',
      description: '<@100000000000000003> no longer reps the server, so their colour was taken off.',
      fields: [
        { name: 'Removed', value: `<@&${ROSE}>`, inline: true },
        { name: 'Reason', value: 'Lost their last unlock role', inline: true },
        { name: 'DM', value: 'Sent ✅', inline: true },
      ],
      footer: { text: 'User ID: 100000000000000003' },
    });
  });

  it('the sweep fixes everyone; removing an unlock role sweeps too', async () => {
    const t = setup();
    await withMenus(t);
    t.member('100000000000000004', [ROSE]);
    t.member('100000000000000005', [STATUS, GOLD]);
    expect(await t.service.sweep(t.guild)).toBe(1);
    expect(await t.service.removeUnlockRole(STATUS)).toMatch(/Took colours off 1/);
  });

  it('a menu is a banner plus a box with the heading, the roles, "Max Selection: 1" and the dropdown', async () => {
    const t = setup();
    await t.service.createMenu('Pinks/Magentas', '🫐', { name: 'banner.png', data: Buffer.from([1, 2, 3]) });
    const [menu] = await t.service.menus();
    await t.service.addColour(menu!.id, t.roles.rose);
    const [full] = await t.service.menus();
    const out = t.service.render(full!, t.guild);
    expect(out.flags).toBe(MessageFlags.IsComponentsV2);
    const json = (out.components as { toJSON(): { type: number; components?: { type: number; content?: string; components?: { custom_id?: string; placeholder?: string; options?: { label: string; value: string }[] }[] }[] } }[]).map((c) => c.toJSON());
    expect(json[0]!.type).toBe(ComponentType.MediaGallery);
    const box = json[1]!;
    expect(box.type).toBe(ComponentType.Container);
    expect(box.components![0]!.content).toBe('## 🫐 __Pinks/Magentas__');
    expect(box.components![2]!.content).toBe(`<@&${ROSE}>\n╰ Max Selection: **1**`);
    const select = box.components![4]!.components![0]!;
    expect(select).toMatchObject({ custom_id: MENU_SELECT_PREFIX + menu!.id, placeholder: 'Make a selection' });
    expect(select.options!.map((o) => o.value)).toEqual([ROSE, 'none']);
  });

  it('posts menus in order, then edits them in place; fresh reposts', async () => {
    const t = setup();
    await withMenus(t);
    expect(await t.service.post(t.channel(CHANNEL) as never, false)).toMatch(/2 posted, 0 updated/);
    expect(t.sent.map((s) => s.channelId)).toEqual([CHANNEL, CHANNEL]);
    expect(await t.service.post(t.channel(CHANNEL) as never, false)).toMatch(/0 posted, 2 updated/);
    // Adding a colour updates the posted message.
    const [pinks] = await t.service.menus();
    expect(await t.service.addColour(pinks!.id, t.roles.mocha)).toMatch(/already in/);
    expect(await t.service.removeColour(MOCHA)).toMatch(/posted menu is updated/);
    expect(await t.service.post(t.channel(CHANNEL) as never, true)).toMatch(/2 posted, 0 updated/);
    expect(t.messages.get('m1')!.deleted).toBe(true);
  });

  it('menu: posts just one menu elsewhere and leaves the others where they are', async () => {
    const t = setup();
    const m = await withMenus(t);
    await t.service.post(t.channel(CHANNEL) as never, false);
    const OTHER = '900000000000000042';
    expect(await t.service.post(t.channel(OTHER) as never, false, m.golds)).toMatch(/Golds\/Browns\*\* in <#900000000000000042>: 1 posted, 0 updated\. Moved here: \*\*Golds\/Browns\*\* \(from <#900000000000000041>\)/);
    const after = await t.service.menus();
    expect(after.find((x) => x.id === m.pinks)!.channelId).toBe(CHANNEL);
    expect(after.find((x) => x.id === m.golds)!.channelId).toBe(OTHER);
    // Only the moved menu's old message was deleted.
    expect([...t.messages.values()].filter((x) => x.deleted)).toHaveLength(1);
    // Posting the same menu there again edits it in place.
    expect(await t.service.post(t.channel(OTHER) as never, false, m.golds)).toMatch(/0 posted, 1 updated/);
    expect(await t.service.post(t.channel(CHANNEL) as never, false, 9999)).toMatch(/no longer exists/);
  });

  it('summaries (autocomplete, list) never load banners', async () => {
    const t = setup();
    await t.service.createMenu('Pinks', '🍓', { name: 'banner.gif', data: Buffer.alloc(1024 * 1024, 7) });
    const [menu] = await t.service.menus();
    await t.service.addColour(menu!.id, t.roles.rose);
    const [summary] = await t.service.summaries();
    expect(summary).toEqual({ id: menu!.id, title: 'Pinks', emoji: '🍓', position: 0, free: false, channelId: null, messageId: null, colours: [{ roleId: ROSE }] });
    expect(summary).not.toHaveProperty('banner');
  });

  it('DMs the member why their colour was removed; closed DMs are skipped; the sweep paces DMs', async () => {
    const t = setup();
    await withMenus(t);
    await t.service.post(t.channel(CHANNEL) as never, false);
    const m = t.member('100000000000000006', [TAG, ROSE]);
    m.roles.cache.delete(TAG);
    expect(await t.service.check(m)).toBe(1);
    expect(t.dms).toEqual([
      {
        to: '100000000000000006',
        content: `🎨 Your **Rose ⸝⸝** colour was removed because you're no longer repping **femboii** (server tag or \`.gg/femboii\` in your status). Rep again and pick a new colour in <#${CHANNEL}>!`,
      },
    ]);
    // Someone with closed DMs still loses the colour; nothing breaks.
    t.closedDms.add('100000000000000007');
    const closed = t.member('100000000000000007', [GOLD]);
    await t.service.setLogChannel(LOG);
    expect(await t.service.check(closed)).toBe(1);
    expect([...closed.roles.cache.keys()]).toEqual([]);
    const logged = (t.sent.at(-1)!.opts['embeds'] as { toJSON(): { fields: { name: string; value: string }[] } }[])[0]!.toJSON();
    expect(logged.fields.find((f) => f.name === 'DM')?.value).toBe("Couldn't send (DMs closed)");
    // A sweep that removes two colours waits between their DMs; nobody else is messaged.
    t.member('100000000000000008', [MOCHA]);
    t.member('100000000000000009', [ROSE]);
    t.member('100000000000000010', [TAG, GOLD]);
    t.dms.length = 0;
    expect(await t.service.sweep(t.guild)).toBe(2);
    expect(t.dms.map((d) => d.to)).toEqual(['100000000000000008', '100000000000000009']);
    expect(t.pauses).toEqual([3000, 3000]);
  });

  it('mass-removal brake: over 10 reppers losing their colour within 5 minutes pauses removals and DMs, and tells staff once', async () => {
    const t = setup();
    await withMenus(t);
    await t.service.post(t.channel(CHANNEL) as never, false);
    await t.service.setLogChannel(LOG);
    // The tag bot glitches: 12 reppers lose their rep role a few seconds apart.
    const lost = Array.from({ length: 12 }, (_, i) => t.member(`2000000000000000${String(i).padStart(2, '0')}`, [ROSE]));
    const removed: number[] = [];
    for (const m of lost) {
      removed.push(await t.service.onMemberUpdate(m));
      t.clock.now += 5000;
    }
    expect(removed).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0]);
    expect(t.dms).toHaveLength(10);
    expect([...lost[11]!.roles.cache.keys()]).toEqual([ROSE]); // kept
    const titles = t.sent.filter((x) => x.channelId === LOG).map((x) => (x.opts['embeds'] as { toJSON(): { title?: string } }[])[0]!.toJSON().title);
    expect(titles.filter((x) => x === '⚠️ Colour removals paused')).toHaveLength(1);

    // While it's on, the hourly check doesn't take anything off either...
    expect(await t.service.sweep(t.guild)).toBe(0);
    // ...but a sweep staff asked for (removing an unlock role) still runs.
    expect(await t.service.sweep(t.guild, { force: true })).toBe(2);

    // 15 minutes after the last loss it's off: the next hourly check catches up.
    t.member('300000000000000001', [GOLD]);
    t.clock.now += 15 * 60_000;
    expect(await t.service.sweep(t.guild)).toBe(1);
  });

  it('colour-removal DMs share the DM limits: over 30 in an hour, the colour still comes off but the DM is skipped', async () => {
    const t = setup();
    await withMenus(t);
    await t.service.setLogChannel(LOG);
    for (let i = 0; i < 31; i++) {
      await t.service.check(t.member(`4000000000000000${String(i).padStart(2, '0')}`, [GOLD]));
      t.clock.now += 60_000; // one a minute
    }
    expect(t.dms).toHaveLength(30);
    const last = (t.sent.at(-1)!.opts['embeds'] as { toJSON(): { fields: { name: string; value: string }[] } }[])[0]!.toJSON();
    expect(last.fields.find((f) => f.name === 'DM')?.value).toBe('Skipped (DM limit: 30 an hour)');
  });

  it('someone Carter sees repping keeps their colour even if the repping role is briefly missing', async () => {
    const t = setup();
    await withMenus(t);
    await t.service.setLogChannel(LOG);
    const m = t.member('500000000000000001', [ROSE]); // colour, but the unlock role was just removed
    t.service.stillReps = (member) => member.id === '500000000000000001';
    expect(await t.service.onMemberUpdate(m)).toBe(0);
    expect(await t.service.check(m)).toBe(0);
    expect([...m.roles.cache.keys()]).toEqual([ROSE]);
    expect(t.dms).toHaveLength(0);
    // Someone who really stopped repping still loses it.
    const gone = t.member('500000000000000002', [GOLD]);
    expect(await t.service.onMemberUpdate(gone)).toBe(1);
    expect([...gone.roles.cache.keys()]).toEqual([]);
  });
});
