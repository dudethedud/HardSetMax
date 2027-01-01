// Needs a real Postgres with migrations applied: set TEST_DATABASE_URL to run.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pino } from 'pino';
import { Collection, PermissionFlagsBits, PermissionsBitField, type Client, type Role } from 'discord.js';
import { createDb, type Db } from '../db/prisma.js';
import { DonationService } from './donations.js';

const url = process.env['TEST_DATABASE_URL'];
const GUILD = '900000000000000001';
const PANEL = '900000000000000060';
const LOG = '900000000000000061';
const DONOR_ROLE = '900000000000000062';
const ALICE = '100000000000000001';
const TOKEN = 'kofi-test-token';

const kofi = (over: Record<string, unknown> = {}) =>
  new URLSearchParams({
    data: JSON.stringify({ verification_token: TOKEN, message_id: 'k1', type: 'Donation', is_public: true, from_name: 'Bubbles', message: '', amount: '5.00', currency: 'USD', ...over }),
  }).toString();

describe.skipIf(!url)('donations', () => {
  const db: Db = createDb({ connectionString: url }, 3);

  beforeEach(async () => {
    await db.$transaction([db.donation.deleteMany(), db.donationCode.deleteMany(), db.donationBanner.deleteMany(), db.donationTier.deleteMany(), db.donationSettings.deleteMany(), db.settings.deleteMany()]);
    await db.settings.create({ data: { guildId: GUILD, logChannelId: LOG } });
  });
  afterAll(() => db.$disconnect());

  function setup() {
    const sent: { channelId: string; opts: Record<string, unknown> }[] = [];
    const messages = new Map<string, { id: string; edits: unknown[]; edit: (o: unknown) => Promise<unknown> }>();
    const channel = (channelId: string) => ({
      id: channelId,
      isSendable: () => true,
      messages: { fetch: (id: string) => (messages.has(id) ? Promise.resolve(messages.get(id)) : Promise.reject(new Error('Unknown Message'))) },
      send: (opts: Record<string, unknown>) => {
        sent.push({ channelId, opts });
        const m = { id: `m${sent.length}`, edits: [] as unknown[], edit: (o: unknown) => (m.edits.push(o), Promise.resolve(m)) };
        messages.set(m.id, m);
        return Promise.resolve(m);
      },
    });
    const aliceRoles = new Collection<string, unknown>();
    const list = (r: string | string[]) => (Array.isArray(r) ? r : [r]);
    const alice = {
      id: ALICE,
      displayName: 'Alice',
      roles: {
        cache: aliceRoles,
        add: (r: string | string[]) => (list(r).forEach((id) => aliceRoles.set(id, {})), Promise.resolve()),
        remove: (r: string | string[]) => (list(r).forEach((id) => aliceRoles.delete(id)), Promise.resolve()),
      },
    };
    const roles = new Collection<string, Role>();
    const emojis = new Collection([
      ['700000000000000001', { id: '700000000000000001', name: 'blue_heart_anim', animated: true, available: true, toString: () => '<a:blue_heart_anim:700000000000000001>' }],
      ['700000000000000002', { id: '700000000000000002', name: 'lvl_01', animated: false, available: true, toString: () => '<:lvl_01:700000000000000002>' }],
    ]);
    const guild = { id: GUILD, emojis: { cache: emojis }, roles: { cache: roles }, members: { me: { roles: { highest: { position: 50 } } }, fetch: (id: string) => (id === ALICE ? Promise.resolve(alice) : Promise.reject(new Error('Unknown Member'))) } };
    const client = { guilds: { cache: new Map([[GUILD, guild]]) }, channels: { fetch: (id: string) => Promise.resolve(channel(id)) } } as unknown as Client;
    let n = 0;
    const service = new DonationService(client, GUILD, db, pino({ level: 'silent' }), () => Uint8Array.from([n++, 1, 2, 3]));
    // Roles for donor role/tier tests: safe ones below the bot, one with mod permissions.
    const role = (id: string, perms = 0n) => {
      const r = { id, guild, managed: false, position: 10, permissions: new PermissionsBitField(perms), members: new Collection(), toString: () => `<@&${id}>` } as unknown as Role;
      roles.set(id, r);
      return r;
    };
    return { service, sent, messages, channel, aliceRoles, role };
  }

  const embedOf = (opts: Record<string, unknown>) => (opts['embeds'] as { toJSON(): { title?: string; fields?: { name: string; value: string }[] } }[])[0]!.toJSON();
  const text = (opts: Record<string, unknown>) => JSON.stringify((opts['components'] as { toJSON(): unknown }[]).map((c) => c.toJSON()));

  it('setup posts the panel; a bad Ko-fi link is refused', async () => {
    const t = setup();
    expect(await t.service.setup(t.channel(PANEL) as never, 'https://paypal.me/x')).toMatch(/Ko-fi page link/);
    expect(await t.service.setup(t.channel(PANEL) as never, 'https://ko-fi.com/softhearts')).toMatch(/posted/);
    expect(text(t.sent[0]!.opts)).toContain('giveaway fund');
    expect(text(t.sent[0]!.opts)).toContain('$0.00');
  });

  it('a Ko-fi donation with a member’s code: thanked (only they are pinged), donor role, panel, log; counted once', async () => {
    const t = setup();
    await t.service.setup(t.channel(PANEL) as never, 'https://ko-fi.com/softhearts');
    await t.service.setDonorRole(t.role(DONOR_ROLE));
    const code = await t.service.codeFor(ALICE);
    expect(await t.service.codeFor(ALICE)).toBe(code);

    expect(await t.service.handleKofi(kofi({ message: `yay ${code.toLowerCase()}` }), TOKEN)).toBe(200);
    const thanks = t.sent.find((s) => s.channelId === PANEL && typeof s.opts['content'] === 'string')!;
    expect(thanks.opts).toMatchObject({ content: `<a:blue_heart_anim:700000000000000001> <@${ALICE}> donated **$5.00** to the **giveaway fund**! thank u sm ✧˚₊ ✦`, allowedMentions: { users: [ALICE] } });
    expect(t.aliceRoles.has(DONOR_ROLE)).toBe(true);
    const log = t.sent.find((s) => s.channelId === LOG)!;
    expect(embedOf(log.opts)).toMatchObject({ title: '💙 Donation' });
    expect(text(t.messages.get('m1')!.edits.at(-1) as Record<string, unknown>)).toContain('$5.00');

    // Ko-fi sending the same donation again changes nothing.
    const before = t.sent.length;
    expect(await t.service.handleKofi(kofi({ message: `yay ${code}` }), TOKEN)).toBe(200);
    expect(t.sent.length).toBe(before);
    expect(await db.donation.count()).toBe(1);
  });

  it('a private donation is anonymous; a wrong token is refused and nothing is saved', async () => {
    const t = setup();
    await t.service.setup(t.channel(PANEL) as never, 'https://ko-fi.com/softhearts');
    expect(await t.service.handleKofi(kofi({ verification_token: 'nope' }), TOKEN)).toBe(401);
    expect(await db.donation.count()).toBe(0);
    expect(await t.service.handleKofi(kofi({ message_id: 'k2', is_public: false, from_name: 'Secret Sam' }), TOKEN)).toBe(200);
    const thanks = t.sent.find((s) => typeof s.opts['content'] === 'string' && String(s.opts['content']).includes('donated'))!;
    expect(thanks.opts).toMatchObject({ content: '<a:blue_heart_anim:700000000000000001> Someone donated **$5.00** to the **giveaway fund**! thank u sm ✧˚₊ ✦', allowedMentions: { users: [] } });
    expect(JSON.stringify(t.sent)).not.toContain('Secret Sam');
  });

  it('totals, top donors and the goal bar; manual add/remove; reset starts from $0 but keeps history', async () => {
    const t = setup();
    await t.service.setup(t.channel(PANEL) as never, 'https://ko-fi.com/softhearts');
    expect(await t.service.setGoal(null, 2000)).toMatch(/goal \$20\.00/);
    await t.service.handleKofi(kofi({ message_id: 'k3', amount: '3.00' }), TOKEN);
    expect(await t.service.addManual(ALICE, 500, '100000000000000099')).toMatch(/Added \$5\.00/);
    const panel = text(await t.service.render());
    expect(panel).toContain('**$8.00** raised of **$20.00**');
    expect(panel).toContain('▰▰▰▰▱▱▱▱▱▱ 40%');
    // Place 1 uses the server's `first` badge; place 2 falls back (no `second` in this fake server).
    expect(panel).toContain(`<:lvl_01:700000000000000002> <@${ALICE}> · $5.00`);
    expect(panel).toContain('🥈 **Bubbles** · $3.00');
    const list = await t.service.list();
    expect(list).toMatch(/\$8\.00 from 2 donation/);
    const id = Number(/#(\d+) · \$3\.00/.exec(list)![1]);
    expect(await t.service.remove(id, '100000000000000099')).toMatch(/Removed/);
    expect(text(await t.service.render())).toContain('**$5.00** raised');
    expect(await t.service.reset('100000000000000099')).toMatch(/New round/);
    expect(text(await t.service.render())).toContain('**$0.00** raised');
    expect(await db.donation.count()).toBe(1);
  });

  it('the Donate button gives the member their code and the Ko-fi link', async () => {
    const t = setup();
    expect((await t.service.donateReply(ALICE)).content).toMatch(/aren’t set up/);
    await t.service.setup(t.channel(PANEL) as never, 'https://ko-fi.com/softhearts');
    const reply = await t.service.donateReply(ALICE);
    expect(reply.content).toContain(await t.service.codeFor(ALICE));
    expect(JSON.stringify((reply.components as { toJSON(): unknown }[])[0]!.toJSON())).toContain('https://ko-fi.com/softhearts');
  });

  it('top and bottom images sit inside the box, like the rules post; they stay on updates; size is capped', async () => {
    const t = setup();
    await t.service.setup(t.channel(PANEL) as never, 'https://ko-fi.com/softhearts');
    expect(await t.service.setBanner('top', { name: 'banner.gif', data: Buffer.from('GIF89a-top') })).toMatch(/panel is updated/);
    expect(await t.service.setBanner('bottom', { name: 'banner.gif', data: Buffer.from('GIF89a-bottom') })).toMatch(/panel is updated/);
    const out = await t.service.render();
    const box = (out.components as unknown as { toJSON(): { components: { type: number; items?: { media: { url: string } }[] }[] } }[])[0]!.toJSON();
    expect(box.components[0]).toMatchObject({ type: 12, items: [{ media: { url: 'attachment://top-banner.gif' } }] });
    expect(box.components.at(-1)).toMatchObject({ type: 12, items: [{ media: { url: 'attachment://bottom-banner.gif' } }] });
    expect((out.files as unknown as { name: string }[]).map((f) => f.name).sort()).toEqual(['bottom-banner.gif', 'top-banner.gif']);
    // A donation update re-sends the images, replacing the old copies.
    await t.service.handleKofi(kofi({ message_id: 'k9' }), TOKEN);
    const edit = t.messages.get('m1')!.edits.at(-1) as { files: unknown[]; attachments: unknown[] };
    expect(edit.files).toHaveLength(2);
    expect(edit.attachments).toEqual([]);
    // Too big together; then removing one.
    expect(await t.service.setBanner('top', { name: 'big.gif', data: Buffer.alloc(10 * 1024 * 1024) })).toMatch(/10 MB or less/);
    expect(await t.service.setBanner('bottom', null)).toMatch(/Removed the bottom/);
    expect(await db.donationBanner.count()).toBe(1);
  });

  it('tiers: lifetime total gives the highest tier only, on top of the Donor role; removing a donation drops a tier; unsafe roles refused', async () => {
    const t = setup();
    await t.service.setup(t.channel(PANEL) as never, 'https://ko-fi.com/softhearts');
    const SUPPORTER = '900000000000000070';
    const SUPER = '900000000000000071';
    expect(await t.service.setDonorRole(t.role(DONOR_ROLE))).toMatch(/Everyone who has donated/);
    expect(await t.service.setTier(t.role('900000000000000079', PermissionFlagsBits.BanMembers), 500)).toMatch(/moderator or admin/);
    expect(await t.service.setTier(t.role(DONOR_ROLE), 500)).toMatch(/base Donor role/);
    expect(await t.service.setTier(t.role(SUPPORTER), 500)).toMatch(/\$5\.00\+/);
    expect(await t.service.setTier(t.role(SUPER), 1500)).toMatch(/\$15\.00\+/);
    expect(await t.service.setTier(t.role('900000000000000072'), 1500)).toMatch(/already starts at \$15\.00/);

    await t.service.addManual(ALICE, 300, '100000000000000099');
    expect([...t.aliceRoles.keys()].sort()).toEqual([DONOR_ROLE]);
    await t.service.addManual(ALICE, 300, '100000000000000099');
    expect([...t.aliceRoles.keys()].sort()).toEqual([DONOR_ROLE, SUPPORTER].sort());
    // Totals count across rounds: a reset doesn't take tiers away.
    await t.service.reset('100000000000000099');
    const big = await t.service.addManual(ALICE, 1000, '100000000000000099');
    expect([...t.aliceRoles.keys()].sort()).toEqual([DONOR_ROLE, SUPER].sort());
    const log = embedOf(t.sent.filter((s) => s.channelId === LOG).at(-1)!.opts);
    expect(log.fields?.find((f) => f.name === 'Roles')?.value).toBe(`gave <@&${SUPER}> · took <@&${SUPPORTER}>`);
    // Removing the big donation drops them back to Supporter.
    await t.service.remove(Number(/#(\d+)/.exec(big)![1]), '100000000000000099');
    expect([...t.aliceRoles.keys()].sort()).toEqual([DONOR_ROLE, SUPPORTER].sort());
    // The panel lists the perks.
    const panel = text(await t.service.render());
    expect(panel).toContain(`any donation · <@&${DONOR_ROLE}>`);
    expect(panel).toContain(`$5.00+ · <@&${SUPPORTER}>`);
    expect(await t.service.listTiers()).toContain(`$15.00+ in total: <@&${SUPER}>`);
  });
});
