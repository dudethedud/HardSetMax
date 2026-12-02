// Needs a real Postgres with migrations applied: set TEST_DATABASE_URL to run.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pino } from 'pino';
import { Collection, PermissionFlagsBits, PermissionsBitField, type Client, type GuildMember, type Role } from 'discord.js';
import { MAX_BALANCE } from '../core/economy.js';
import { createDb, type Db } from '../db/prisma.js';
import { EconomyService, cryptoRandom } from './economy.js';

const url = process.env['TEST_DATABASE_URL'];
const GUILD = '900000000000000001';
const BOARD = '900000000000000080';
const A = '600000000000000001';
const B = '600000000000000002';
const HOUR = 3600_000;

describe.skipIf(!url)('economy', () => {
  const db: Db = createDb({ connectionString: url }, 3);

  beforeEach(async () => {
    await db.$transaction([db.blackjackGame.deleteMany(), db.inventoryItem.deleteMany(), db.shopRole.deleteMany(), db.economyAccount.deleteMany(), db.economySettings.deleteMany()]);
  });
  afterAll(() => db.$disconnect());

  function setup() {
    const clock = { now: new Date('2026-12-02T20:00:00Z') };
    /** Random numbers the games will use, in order (then 0.5). */
    const rolls: number[] = [];
    const posted = new Map<string, { text: string; edits: number }>();
    let n = 0;
    const textOf = (o: { components: { toJSON(): { components: { content?: string }[] } }[] }) => o.components.flatMap((c) => c.toJSON().components.map((x) => x.content ?? '---')).join('\n');
    const channel = {
      isSendable: () => true,
      messages: {
        fetch: (id: string) => {
          const m = posted.get(id);
          return m ? Promise.resolve({ edit: (o: never) => ((m.text = textOf(o)), m.edits++, Promise.resolve({})), delete: () => (posted.delete(id), Promise.resolve({})) }) : Promise.reject(new Error('Unknown Message'));
        },
      },
      send: (o: never) => {
        const id = `m${++n}`;
        posted.set(id, { text: textOf(o), edits: 0 });
        return Promise.resolve({ id });
      },
    };
    const client = { guilds: { cache: new Map() }, channels: { fetch: (id: string) => Promise.resolve(id === BOARD ? channel : null) } } as unknown as Client;
    const service = new EconomyService(client, GUILD, db, pino({ level: 'silent' }), () => clock.now, () => rolls.shift() ?? 0.5);
    const later = (ms: number) => (clock.now = new Date(clock.now.getTime() + ms));
    const fund = (userId: string, balance: bigint) => db.economyAccount.upsert({ where: { userId }, create: { userId, balance }, update: { balance } });
    return { service, clock, rolls, posted, later, fund };
  }

  it('daily: 10K, once a day, streaks add up', async () => {
    const t = setup();
    expect(await t.service.daily(A)).toMatchObject({ ok: true, reward: 10_000n, streak: 1, balance: 10_000n });
    expect(await t.service.daily(A)).toMatchObject({ ok: false });
    t.later(25 * HOUR);
    expect(await t.service.daily(A)).toMatchObject({ ok: true, reward: 11_000n, streak: 2, balance: 21_000n });
  });

  it('work: once an hour, paid in the job range, promoted after enough shifts', async () => {
    const t = setup();
    t.rolls.push(0);
    expect(await t.service.work(A)).toMatchObject({ ok: true, pay: 500n, shifts: 1, balance: 500n });
    expect(await t.service.work(A)).toMatchObject({ ok: false });
    await db.economyAccount.update({ where: { userId: A }, data: { shifts: 9 } });
    t.later(HOUR);
    const r = await t.service.work(A);
    expect(r.ok && r.promotedTo?.name).toBe('Barista');
    expect((await t.service.profile(A)).job.name).toBe('Barista');
  });

  it('give: moves money; not to yourself, not to bots, not more than you have', async () => {
    const t = setup();
    await t.fund(A, 5_000n);
    expect(await t.service.give(A, B, '2k', false)).toMatchObject({ ok: true, amount: 2_000n, balance: 3_000n });
    expect(await t.service.balanceOf(B)).toBe(2_000n);
    expect(await t.service.give(A, A, '1', false)).toMatchObject({ ok: false });
    expect(await t.service.give(A, B, '1', true)).toMatchObject({ ok: false });
    expect(await t.service.give(A, B, '1m', false)).toMatchObject({ ok: false });
    expect(await t.service.balanceOf(A)).toBe(3_000n);
  });

  it('bets: shorthand and "all"; at least 100; never more than you have', async () => {
    const t = setup();
    await t.fund(A, 1_000_000n);
    t.rolls.push(0.1); // heads
    expect(await t.service.coinflip(A, '500k', 'heads')).toMatchObject({ ok: true, bet: 500_000n, win: true, paid: 1_000_000n, balance: 1_500_000n });
    t.rolls.push(0.9); // tails
    expect(await t.service.coinflip(A, 'all', 'heads')).toMatchObject({ ok: true, bet: 1_500_000n, win: false, paid: 0n, balance: 0n });
    expect(await t.service.coinflip(A, '50', 'heads')).toMatchObject({ ok: false });
    await t.fund(A, 100n);
    expect(await t.service.coinflip(A, '1k', 'heads')).toMatchObject({ ok: false });
  });

  it('no double spending: two all-in bets at once, only one goes through', async () => {
    const t = setup();
    await t.fund(A, 10_000n);
    t.rolls.push(0.9, 0.9); // both lose if they run
    const results = await Promise.all([t.service.coinflip(A, '10k', 'heads'), t.service.coinflip(A, '10k', 'heads')]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await t.service.balanceOf(A)).toBe(0n);
  });

  it('dice and slots pay what the rules say', async () => {
    const t = setup();
    await t.fund(A, 10_000n);
    t.rolls.push(0.99, 0); // you 6, Carter 1
    expect(await t.service.dice(A, '1k')).toMatchObject({ ok: true, you: 6, bot: 1, outcome: 'win', paid: 2_000n, balance: 11_000n });
    t.rolls.push(0.999, 0.999, 0.999); // 7️⃣7️⃣7️⃣
    expect(await t.service.slots(A, '1k')).toMatchObject({ ok: true, reels: ['7️⃣', '7️⃣', '7️⃣'], paid: 25_000n, balance: 35_000n });
  });

  it('balances never go over the cap (1 quintillion)', async () => {
    const t = setup();
    await t.fund(A, MAX_BALANCE);
    t.rolls.push(0.1);
    expect(await t.service.coinflip(A, 'half', 'heads')).toMatchObject({ ok: true, balance: MAX_BALANCE });
  });

  describe('blackjack', () => {
    /** A hand already dealt (bet taken), with chosen cards. */
    const hand = async (player: string[], dealer: string[], deck: string[], bet = 1_000n) =>
      db.blackjackGame.create({ data: { userId: A, bet, player: player.join(','), dealer: dealer.join(','), deck: deck.join(',') } });

    it('hit until bust: lost, nothing paid', async () => {
      const t = setup();
      await t.fund(A, 0n);
      const g = await hand(['10♠', '6♥'], ['10♦', '7♣'], ['9♠', '2♥']);
      const r = await t.service.blackjackAction(g.id, A, 'hit');
      expect(r.ok && r.view).toMatchObject({ finished: true, outcome: 'bust', paid: 0n, balance: 0n });
    });

    it('stand: the dealer draws, a win pays double, the dealer reveal has steps', async () => {
      const t = setup();
      await t.fund(A, 0n);
      const g = await hand(['10♠', '9♥'], ['10♦', '6♣'], ['K♠', '2♥']);
      const r = await t.service.blackjackAction(g.id, A, 'stand');
      expect(r.ok && r.view).toMatchObject({ finished: true, outcome: 'dealer-bust', paid: 2_000n, balance: 2_000n });
      expect(r.ok && r.view.dealerSteps).toEqual([
        ['10♦', '6♣'],
        ['10♦', '6♣', 'K♠'],
      ]);
    });

    it('double: takes a second bet, one card, then settles; needs the money', async () => {
      const t = setup();
      await t.fund(A, 1_000n);
      const g = await hand(['6♠', '5♥'], ['10♦', '7♣'], ['10♠', '2♥']);
      const r = await t.service.blackjackAction(g.id, A, 'double');
      expect(r.ok && r.view).toMatchObject({ finished: true, bet: 2_000n, player: ['6♠', '5♥', '10♠'], outcome: 'win', paid: 4_000n, balance: 4_000n });
      await t.fund(A, 0n);
      const g2 = await hand(['6♠', '5♥'], ['10♦', '7♣'], ['10♠']);
      expect(await t.service.blackjackAction(g2.id, A, 'double')).toMatchObject({ ok: false });
    });

    it("only the player can press the buttons; two quick presses pay once", async () => {
      const t = setup();
      await t.fund(A, 0n);
      const g = await hand(['10♠', '9♥'], ['10♦', '7♣'], ['K♠']);
      expect(await t.service.blackjackAction(g.id, B, 'stand')).toMatchObject({ ok: false });
      await Promise.all([t.service.blackjackAction(g.id, A, 'stand'), t.service.blackjackAction(g.id, A, 'stand')]);
      expect(await t.service.balanceOf(A)).toBe(2_000n);
    });

    it('a new hand: bet taken, one open hand at a time', async () => {
      const t = setup();
      await t.fund(A, 5_000n);
      const r = await t.service.startBlackjack(A, '1k');
      expect(r.ok).toBe(true);
      if (r.ok && !r.view.finished) {
        expect(r.view.dealer).toHaveLength(1); // the hole card stays hidden
        expect(await t.service.startBlackjack(A, '1k')).toMatchObject({ ok: false });
      }
    });
  });

  it('admin: take never goes below 0; reset wipes everyone', async () => {
    const t = setup();
    await t.fund(A, 500n);
    expect(await t.service.adjust(A, -1_000n)).toBe(0n);
    expect(await t.service.adjust(B, 2_000_000_000_000n)).toBe(2_000_000_000_000n);
    expect(await t.service.reset()).toBe(2);
    expect(await t.service.balanceOf(B)).toBe(0n);
  });

  it('live leaderboard: posted once, edited only when the top changes, reposted if deleted', async () => {
    const t = setup();
    await t.service.load();
    await t.fund(A, 1_250_000_000_000n);
    await t.fund(B, 840_000n);
    await t.service.setLeaderboardChannel(BOARD);
    const live = () => [...t.posted.values()];
    expect(live()).toHaveLength(1);
    expect(live()[0]!.text).toContain(`🥇 <@${A}> - **1.25T** pawcoins\n🥈 <@${B}> - **840K** pawcoins`);
    await t.service.refreshBoard(true);
    expect(live()[0]!.edits).toBe(0);
    await t.service.adjust(B, 2_000_000_000_000n);
    await t.service.refreshBoard();
    expect(live()[0]!.edits).toBe(1);
    expect(live()[0]!.text).toContain(`🥇 <@${B}> - **2T** pawcoins`);
    t.posted.clear();
    await t.service.refreshBoard(true);
    expect(live()).toHaveLength(1);
  });

  describe('shop', () => {
    it('items: bought with money, counted in the bag; not without the money', async () => {
      const t = setup();
      await t.fund(A, 60_000n);
      expect(await t.service.buyItem(A, 'charm')).toMatchObject({ ok: true });
      expect(await t.service.buyItem(A, 'charm')).toMatchObject({ ok: false });
      const bag = await t.service.bag(A);
      expect(bag.balance).toBe(10_000n);
      expect(bag.items.get('charm')).toBe(1);
      expect(await t.service.buyItem(A, 'nope')).toMatchObject({ ok: false });
    });

    it('lucky charm doubles the next shift, then is gone', async () => {
      const t = setup();
      await t.fund(A, 50_000n);
      await t.service.buyItem(A, 'charm');
      t.rolls.push(0, 0);
      expect(await t.service.work(A)).toMatchObject({ ok: true, pay: 1_000n, charm: true });
      t.later(HOUR);
      expect(await t.service.work(A)).toMatchObject({ ok: true, pay: 500n, charm: false });
    });

    it('energy drink: work again on a break, once per drink', async () => {
      const t = setup();
      await t.fund(A, 25_000n);
      await t.service.buyItem(A, 'energy');
      await t.service.work(A);
      expect(await t.service.work(A)).toMatchObject({ ok: false, energyLeft: 1 });
      expect(await t.service.work(A, { energy: true })).toMatchObject({ ok: true, energy: true });
      expect(await t.service.work(A, { energy: true })).toMatchObject({ ok: false, energyLeft: 0 });
    });

    it('streak saver keeps the streak after a missed day (used automatically)', async () => {
      const t = setup();
      await t.fund(A, 250_000n);
      await t.service.buyItem(A, 'saver');
      await t.service.daily(A);
      t.later(25 * HOUR);
      await t.service.daily(A); // streak 2
      t.later(60 * HOUR); // missed a day
      expect(await t.service.daily(A)).toMatchObject({ ok: true, streak: 3, saved: true, reward: 12_000n });
      t.later(60 * HOUR); // missed again, no saver left
      expect(await t.service.daily(A)).toMatchObject({ ok: true, streak: 1, saved: false });
    });

    it('insurance pays half back on a lost bet, once', async () => {
      const t = setup();
      await t.fund(A, 1_010_000n);
      await t.service.buyItem(A, 'insurance');
      t.rolls.push(0.9, 0.9); // two losses
      expect(await t.service.coinflip(A, '10k', 'heads')).toMatchObject({ ok: true, paid: 0n, insured: 5_000n, balance: 5_000n });
      await t.fund(A, 10_000n);
      expect(await t.service.coinflip(A, '10k', 'heads')).toMatchObject({ ok: true, paid: 0n, insured: 0n, balance: 0n });
    });

    it('titles: buying one puts it on; owned once; wear or take off; shown on the leaderboard', async () => {
      const t = setup();
      await t.fund(A, 2_000_000n);
      expect(await t.service.buyTitle(A, 'star')).toMatchObject({ ok: true });
      expect(await t.service.buyTitle(A, 'star')).toMatchObject({ ok: false });
      expect((await t.service.profile(A)).title?.name).toBe('rising star');
      expect((await t.service.richest())[0]).toMatchObject({ userId: A, title: 'star' });
      expect(await t.service.wearTitle(A, null)).toMatchObject({ ok: true });
      expect((await t.service.profile(A)).title).toBeNull();
      expect(await t.service.wearTitle(A, 'king')).toMatchObject({ ok: false }); // not owned
    });

    it('roles: staff sell safe roles; buying gives the role; refunded if Discord refuses', async () => {
      const t = setup();
      const memberRoles = new Collection<string, unknown>();
      const roles = new Collection<string, Role>();
      let refuse = false;
      const guild = { id: GUILD, roles: { cache: roles }, members: { me: { roles: { highest: { position: 50 } } } } };
      const role = (id: string, perms = 0n) => {
        const r = { id, guild, managed: false, position: 10, permissions: new PermissionsBitField(perms) } as unknown as Role;
        roles.set(id, r);
        return r;
      };
      const member = {
        id: A,
        guild,
        roles: { cache: memberRoles, add: (id: string) => (refuse ? Promise.reject(new Error('Missing Permissions')) : (memberRoles.set(id, {}), Promise.resolve())) },
      } as unknown as GuildMember;

      expect(await t.service.addShopRole(role('700', PermissionFlagsBits.BanMembers), 1_000n, null)).toMatchObject({ ok: false });
      expect(await t.service.addShopRole(role('701'), 50_000n, 'shiny')).toEqual({ ok: true });
      expect((await t.service.shopRoles()).map((r) => r.roleId)).toEqual(['701']);

      await t.fund(A, 60_000n);
      expect(await t.service.buyRole(member, '701')).toMatchObject({ ok: true });
      expect(memberRoles.has('701')).toBe(true);
      expect(await t.service.balanceOf(A)).toBe(10_000n);
      expect(await t.service.buyRole(member, '701')).toMatchObject({ ok: false }); // already has it

      await t.service.addShopRole(role('702'), 5_000n, null);
      refuse = true;
      expect(await t.service.buyRole(member, '702')).toMatchObject({ ok: false });
      expect(await t.service.balanceOf(A)).toBe(10_000n); // refunded

      expect(await t.service.removeShopRole('701')).toBe(true);
      expect(await t.service.removeShopRole('701')).toBe(false);
    });
  });

  it('ECONOMY_LEADERBOARD_CHANNEL_ID sets the leaderboard channel when none is set; the command still wins', async () => {
    const t = setup();
    expect((await t.service.load(BOARD)).leaderboardChannelId).toBe(BOARD);
    await t.fund(A, 5_000n);
    await t.service.refreshBoard(true);
    expect(t.posted.size).toBe(1);
    // Staff picked another channel: the setting doesn't take it back on the next start.
    await db.economySettings.update({ where: { guildId: GUILD }, data: { leaderboardChannelId: '900000000000000081' } });
    expect((await t.service.load(BOARD)).leaderboardChannelId).toBe('900000000000000081');
  });

  it('the real random numbers work (no fixed numbers): every game runs', async () => {
    for (let i = 0; i < 1000; i++) {
      const r = cryptoRandom();
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(1);
    }
    const t = setup();
    const real = new EconomyService({ guilds: { cache: new Map() } } as unknown as Client, GUILD, db, pino({ level: 'silent' }), () => t.clock.now);
    await t.fund(A, 1_000_000n);
    expect(await real.coinflip(A, '1k', 'heads')).toMatchObject({ ok: true });
    expect(await real.dice(A, '1k')).toMatchObject({ ok: true });
    expect(await real.slots(A, '1k')).toMatchObject({ ok: true });
    expect(await real.startBlackjack(A, '1k')).toMatchObject({ ok: true });
    expect(await real.work(A)).toMatchObject({ ok: true });
  });
});
