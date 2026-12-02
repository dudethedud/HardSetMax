// Economy (docs/SPEC.md §11): balances, /daily, /work with promotions, /give, the
// four casino games and the live richest-members leaderboard. Money is settled
// in the database before any animation plays, in single conditional updates, so a
// crash or two quick clicks can never lose or double money. Rules: core/economy.ts.
import { randomInt } from 'node:crypto';
import type { Client } from 'discord.js';
import {
  MAX_BALANCE,
  MIN_BET,
  coinflip as flip,
  daily as dailyRule,
  dealerPlay,
  dice as rollDice,
  formatShort,
  handValue,
  isBlackjack,
  jobFor,
  nextJob,
  parseAmount,
  payout,
  settleBlackjack,
  shuffledDeck,
  slotSymbol,
  slotsMultiplier,
  work as workRule,
  type BlackjackOutcome,
  type Job,
  type Side,
} from '../core/economy.js';
import { fillEmojis } from '../core/emojiText.js';
import type { Db } from '../db/prisma.js';
import type { EconomySettings } from '../generated/prisma/client.js';
import type { Logger } from '../logger.js';
import { boardMessage, type Currency } from '../discord/economyUi.js';

/** Unpredictable numbers for the games (crypto, not Math.random). */
const cryptoRandom = () => randomInt(0, 2 ** 48) / 2 ** 48;
/** Unfinished blackjack hands older than this are finished (stood) when the player starts another. */
const BLACKJACK_STALE_MS = 15 * 60_000;
/** The leaderboard is checked every minute; this often even when nothing changed (to repost it if deleted). */
const BOARD_RECHECK_MS = 15 * 60_000;

export type Fail = { ok: false; error: string };

export interface BlackjackView {
  id: number;
  userId: string;
  bet: bigint;
  player: string[];
  /** While playing, only the first dealer card is shown. */
  dealer: string[];
  finished: boolean;
  /** The dealer's hand after each card they drew when the hand ended (for the reveal animation). */
  dealerSteps: string[][];
  outcome: BlackjackOutcome | null;
  paid: bigint;
  balance: bigint;
  canDouble: boolean;
}

export class EconomyService {
  #settings: EconomySettings | null = null;
  #boardShown: string | null = null;
  #boardDirty = true;
  #boardCheckedAt = 0;
  #boardRunning = false;

  constructor(
    private readonly client: Client,
    private readonly guildId: string,
    private readonly db: Db,
    private readonly log: Logger,
    private readonly now: () => Date = () => new Date(),
    private readonly random: () => number = cryptoRandom,
  ) {}

  // ---- Settings ----

  async load(): Promise<EconomySettings> {
    this.#settings = await this.db.economySettings.upsert({ where: { guildId: this.guildId }, create: { guildId: this.guildId }, update: {} });
    return this.#settings;
  }

  async #s(): Promise<EconomySettings> {
    return this.#settings ?? this.load();
  }

  /** The casino channel, known without waiting (to decide whether a game reply is private). */
  get casinoChannelId(): string | null {
    return this.#settings?.casinoChannelId ?? null;
  }

  async currency(): Promise<Currency> {
    const s = await this.#s();
    return { name: s.currencyName, emoji: s.currencyEmoji };
  }

  /** Fills `{name|fallback}` with the server's emoji of that name (any case), or the fallback. */
  emojis(text: string): string {
    const emojis = this.client.guilds.cache.get(this.guildId)?.emojis?.cache;
    return fillEmojis(text, (name) => emojis?.find((e) => e.name?.toLowerCase() === name.toLowerCase() && e.available !== false)?.toString() ?? null);
  }

  // ---- Money ----

  async #ensure(userId: string) {
    return this.db.economyAccount.upsert({ where: { userId }, create: { userId }, update: {} });
  }

  async balanceOf(userId: string): Promise<bigint> {
    return (await this.db.economyAccount.findUnique({ where: { userId }, select: { balance: true } }))?.balance ?? 0n;
  }

  /** Takes money only if they have it, in one step (two quick clicks can't both spend it). */
  async #debit(userId: string, amount: bigint): Promise<boolean> {
    const { count } = await this.db.economyAccount.updateMany({ where: { userId, balance: { gte: amount } }, data: { balance: { decrement: amount } } });
    if (count) this.#boardDirty = true;
    return count === 1;
  }

  /** Adds money, never above the cap. */
  async #credit(userId: string, amount: bigint): Promise<bigint> {
    if (amount <= 0n) return this.balanceOf(userId);
    await this.#ensure(userId);
    const add = amount > MAX_BALANCE ? MAX_BALANCE : amount;
    await this.db.$executeRaw`UPDATE "EconomyAccount" SET "balance" = LEAST("balance" + ${add}, ${MAX_BALANCE}) WHERE "userId" = ${userId}`;
    this.#boardDirty = true;
    return this.balanceOf(userId);
  }

  /** A bet typed like "5k" or "all": checked and taken from their balance. */
  async #placeBet(userId: string, input: string): Promise<{ ok: true; bet: bigint } | Fail> {
    const balance = (await this.#ensure(userId)).balance;
    const parsed = parseAmount(input, balance);
    if (!parsed.ok) return parsed;
    const { name } = await this.currency();
    if (parsed.amount < MIN_BET) return { ok: false, error: `The smallest bet is ${MIN_BET} ${name}.` };
    if (!(await this.#debit(userId, parsed.amount))) return { ok: false, error: `You only have **${formatShort(balance)}** ${name}.` };
    return { ok: true, bet: parsed.amount };
  }

  // ---- Balance, daily, work, give ----

  async profile(userId: string): Promise<{ balance: bigint; rank: number | null; job: Job; next: Job | null; shifts: number; streak: number }> {
    const a = await this.#ensure(userId);
    const higher = a.balance > 0n ? await this.db.economyAccount.count({ where: { balance: { gt: a.balance } } }) : null;
    return { balance: a.balance, rank: higher === null ? null : higher + 1, job: jobFor(a.shifts), next: nextJob(a.shifts), shifts: a.shifts, streak: a.dailyStreak };
  }

  async daily(userId: string): Promise<({ ok: true; reward: bigint; streak: number; balance: bigint } | { ok: false; nextAt: Date })> {
    const a = await this.#ensure(userId);
    const now = this.now();
    const r = dailyRule(a.lastDailyAt, a.dailyStreak, now);
    if (!r.ok) return r;
    // Claimed once: the update only happens if nobody claimed since we looked.
    const { count } = await this.db.economyAccount.updateMany({ where: { userId, lastDailyAt: a.lastDailyAt }, data: { lastDailyAt: now, dailyStreak: r.streak } });
    if (!count) return { ok: false, nextAt: new Date(now.getTime() + 24 * 3600_000) };
    return { ok: true, reward: r.reward, streak: r.streak, balance: await this.#credit(userId, r.reward) };
  }

  async work(userId: string): Promise<({ ok: true; job: Job; pay: bigint; shifts: number; promotedTo: Job | null; next: Job | null; balance: bigint } | { ok: false; nextAt: Date })> {
    const a = await this.#ensure(userId);
    const now = this.now();
    const r = workRule(a.lastWorkAt, a.shifts, now, this.random());
    if (!r.ok) return r;
    const { count } = await this.db.economyAccount.updateMany({ where: { userId, lastWorkAt: a.lastWorkAt, shifts: a.shifts }, data: { lastWorkAt: now, shifts: r.shifts } });
    if (!count) return { ok: false, nextAt: new Date(now.getTime() + 3600_000) };
    return { ...r, next: nextJob(r.shifts), balance: await this.#credit(userId, r.pay) };
  }

  async give(fromId: string, toId: string, input: string, toIsBot: boolean): Promise<{ ok: true; amount: bigint; balance: bigint } | Fail> {
    if (fromId === toId) return { ok: false, error: "You can't give to yourself." };
    if (toIsBot) return { ok: false, error: "Bots don't need money." };
    const balance = (await this.#ensure(fromId)).balance;
    const parsed = parseAmount(input, balance);
    if (!parsed.ok) return parsed;
    const { name } = await this.currency();
    if (!(await this.#debit(fromId, parsed.amount))) return { ok: false, error: `You only have **${formatShort(balance)}** ${name}.` };
    await this.#credit(toId, parsed.amount);
    return { ok: true, amount: parsed.amount, balance: await this.balanceOf(fromId) };
  }

  // ---- Games (settled before any animation plays) ----

  async coinflip(userId: string, input: string, side: Side) {
    const placed = await this.#placeBet(userId, input);
    if (!placed.ok) return placed;
    const r = flip(side, this.random());
    const paid = payout(placed.bet, r.multiplier);
    const balance = await this.#credit(userId, paid);
    return { ok: true as const, bet: placed.bet, side, result: r.result, win: r.win, paid, balance: paid ? balance : await this.balanceOf(userId) };
  }

  async dice(userId: string, input: string) {
    const placed = await this.#placeBet(userId, input);
    if (!placed.ok) return placed;
    const r = rollDice(this.random(), this.random());
    const paid = payout(placed.bet, r.multiplier);
    await this.#credit(userId, paid);
    return { ok: true as const, bet: placed.bet, you: r.you, bot: r.bot, outcome: r.outcome, paid, balance: await this.balanceOf(userId) };
  }

  async slots(userId: string, input: string) {
    const placed = await this.#placeBet(userId, input);
    if (!placed.ok) return placed;
    const reels = [slotSymbol(this.random()), slotSymbol(this.random()), slotSymbol(this.random())];
    const { multiplier, label } = slotsMultiplier(reels);
    const paid = payout(placed.bet, multiplier);
    await this.#credit(userId, paid);
    return { ok: true as const, bet: placed.bet, reels, label, paid, balance: await this.balanceOf(userId) };
  }

  // ---- Blackjack ----

  async startBlackjack(userId: string, input: string): Promise<{ ok: true; view: BlackjackView } | Fail> {
    const open = await this.db.blackjackGame.findFirst({ where: { userId, finished: false } });
    if (open) {
      if (this.now().getTime() - open.createdAt.getTime() < BLACKJACK_STALE_MS) return { ok: false, error: 'Finish your blackjack hand first (use its buttons).' };
      await this.#finish(open.id, open.deck.split(','), open.player.split(','), open.dealer.split(','), open.bet, userId, open.player);
    }
    const placed = await this.#placeBet(userId, input);
    if (!placed.ok) return placed;
    const deck = shuffledDeck(this.random);
    const player = [deck.shift()!, deck.shift()!];
    const dealer = [deck.shift()!, deck.shift()!];
    const game = await this.db.blackjackGame.create({ data: { userId, bet: placed.bet, deck: deck.join(','), player: player.join(','), dealer: dealer.join(','), createdAt: this.now() } });
    // A natural blackjack (either side) ends the hand straight away.
    if (isBlackjack(player) || isBlackjack(dealer)) return { ok: true, view: await this.#finish(game.id, deck, player, dealer, placed.bet, userId, game.player, true) };
    return { ok: true, view: await this.#view(game.id) };
  }

  /** A button on a blackjack hand. Only its player can use it. */
  async blackjackAction(gameId: number, userId: string, action: 'hit' | 'stand' | 'double'): Promise<{ ok: true; view: BlackjackView } | Fail> {
    const game = await this.db.blackjackGame.findUnique({ where: { id: gameId } });
    if (!game) return { ok: false, error: 'That hand is gone.' };
    if (game.userId !== userId) return { ok: false, error: "This isn't your hand. Start your own with /blackjack." };
    if (game.finished) return { ok: true, view: await this.#view(gameId) };
    const deck = game.deck.split(',');
    let player = game.player.split(',');
    const dealer = game.dealer.split(',');
    let bet = game.bet;
    if (action === 'double') {
      if (player.length !== 2) return { ok: false, error: 'You can only double on your first two cards.' };
      if (!(await this.#debit(userId, game.bet))) return { ok: false, error: "You don't have enough to double." };
      bet = game.bet * 2n;
    }
    if (action === 'hit' || action === 'double') {
      player = [...player, deck.shift()!];
      // Applied only if nobody else pressed a button in between (same cards as we read).
      const { count } = await this.db.blackjackGame.updateMany({ where: { id: gameId, finished: false, player: game.player }, data: { player: player.join(','), deck: deck.join(','), bet } });
      if (!count) {
        if (action === 'double') await this.#credit(userId, game.bet);
        return { ok: true, view: await this.#view(gameId) };
      }
      if (action === 'hit' && handValue(player).total < 21) return { ok: true, view: await this.#view(gameId) };
      return { ok: true, view: await this.#finish(gameId, deck, player, dealer, bet, userId, player.join(',')) };
    }
    return { ok: true, view: await this.#finish(gameId, deck, player, dealer, bet, userId, game.player) };
  }

  /** The dealer plays (unless the player bust), the hand is settled and paid, once. */
  async #finish(gameId: number, deck: string[], player: string[], dealer: string[], bet: bigint, userId: string, playerWas: string, natural = false): Promise<BlackjackView> {
    const bust = handValue(player).total > 21;
    const played = bust || natural ? { dealer, deck } : dealerPlay(dealer, deck);
    const steps: string[][] = [];
    for (let n = 2; n <= played.dealer.length; n++) steps.push(played.dealer.slice(0, n));
    const { outcome, multiplier } = settleBlackjack(player, played.dealer);
    const paid = payout(bet, multiplier);
    const { count } = await this.db.blackjackGame.updateMany({
      where: { id: gameId, finished: false, player: playerWas },
      data: { finished: true, player: player.join(','), dealer: played.dealer.join(','), deck: played.deck.join(','), bet },
    });
    if (count) await this.#credit(userId, paid);
    const view = await this.#view(gameId);
    return count ? { ...view, dealerSteps: steps, outcome, paid } : view;
  }

  async #view(gameId: number): Promise<BlackjackView> {
    const g = await this.db.blackjackGame.findUniqueOrThrow({ where: { id: gameId } });
    const player = g.player.split(',');
    const dealer = g.dealer.split(',');
    const settled = g.finished ? settleBlackjack(player, dealer) : null;
    return {
      id: g.id,
      userId: g.userId,
      bet: g.bet,
      player,
      dealer: g.finished ? dealer : dealer.slice(0, 1),
      finished: g.finished,
      dealerSteps: g.finished ? [dealer] : [],
      outcome: settled?.outcome ?? null,
      paid: settled ? payout(g.bet, settled.multiplier) : 0n,
      balance: await this.balanceOf(g.userId),
      canDouble: !g.finished && player.length === 2,
    };
  }

  // ---- Admin ----

  async setCasino(channelId: string | null): Promise<void> {
    this.#settings = await this.db.economySettings.upsert({ where: { guildId: this.guildId }, create: { guildId: this.guildId, casinoChannelId: channelId }, update: { casinoChannelId: channelId } });
  }

  async setLeaderboardChannel(channelId: string | null): Promise<void> {
    const old = await this.#s();
    if (old.leaderboardMessageId && old.leaderboardChannelId) await this.#deleteBoard(old.leaderboardChannelId, old.leaderboardMessageId);
    this.#settings = await this.db.economySettings.update({ where: { guildId: this.guildId }, data: { leaderboardChannelId: channelId, leaderboardMessageId: null } });
    this.#boardShown = null;
    this.#boardDirty = true;
    if (channelId) await this.refreshBoard(true);
  }

  async setCurrency(name: string, emoji: string): Promise<void> {
    this.#settings = await this.db.economySettings.update({ where: { guildId: this.guildId }, data: { currencyName: name, currencyEmoji: emoji } });
    this.#boardDirty = true;
  }

  /** Staff add (positive) or take (negative) money. Taking never goes below 0. */
  async adjust(userId: string, delta: bigint): Promise<bigint> {
    if (delta >= 0n) return this.#credit(userId, delta);
    await this.#ensure(userId);
    await this.db.$executeRaw`UPDATE "EconomyAccount" SET "balance" = GREATEST("balance" - ${-delta}, 0) WHERE "userId" = ${userId}`;
    this.#boardDirty = true;
    return this.balanceOf(userId);
  }

  /** Wipes every balance, job and streak, and any hands in play. */
  async reset(): Promise<number> {
    const [, { count }] = await this.db.$transaction([this.db.blackjackGame.deleteMany(), this.db.economyAccount.deleteMany()]);
    this.#boardDirty = true;
    return count;
  }

  // ---- Live leaderboard ----

  async richest(limit = 10): Promise<{ userId: string; balance: bigint }[]> {
    return this.db.economyAccount.findMany({ where: { balance: { gt: 0n } }, orderBy: [{ balance: 'desc' }, { createdAt: 'asc' }], take: limit, select: { userId: true, balance: true } });
  }

  /** Called every minute: edits the live message when the top 10 changed; reposts it if deleted. */
  async refreshBoard(force = false): Promise<void> {
    if (this.#boardRunning) return;
    const now = this.now().getTime();
    if (!force && !this.#boardDirty && now - this.#boardCheckedAt < BOARD_RECHECK_MS) return;
    this.#boardRunning = true;
    try {
      this.#boardDirty = false;
      this.#boardCheckedAt = now;
      const s = await this.#s();
      if (!s.leaderboardChannelId) return;
      const board = boardMessage(await this.richest(), { name: s.currencyName, emoji: s.currencyEmoji }, s.casinoChannelId, (t) => this.emojis(t));
      const shown = JSON.stringify(board.components.map((c) => c.toJSON()));
      const channel = await this.client.channels.fetch(s.leaderboardChannelId).catch(() => null);
      if (!channel?.isSendable() || !('messages' in channel)) {
        this.log.error({ channelId: s.leaderboardChannelId }, "economy: can't post in the leaderboard channel");
        return;
      }
      const message = s.leaderboardMessageId ? await channel.messages.fetch(s.leaderboardMessageId).catch(() => null) : null;
      if (message) {
        if (shown === this.#boardShown) return;
        await message.edit({ components: board.components, allowedMentions: { parse: [] } });
      } else {
        const posted = await channel.send({ ...board, allowedMentions: { parse: [] } });
        this.#settings = await this.db.economySettings.update({ where: { guildId: this.guildId }, data: { leaderboardMessageId: posted.id } });
      }
      this.#boardShown = shown;
    } finally {
      this.#boardRunning = false;
    }
  }

  async #deleteBoard(channelId: string, messageId: string): Promise<void> {
    const channel = await this.client.channels.fetch(channelId).catch(() => null);
    if (channel && 'messages' in channel) await (await channel.messages.fetch(messageId).catch(() => null))?.delete().catch(() => undefined);
  }

  /** For staff: is the economy set up? */
  async setupStatus(): Promise<string> {
    const s = await this.#s();
    const accounts = await this.db.economyAccount.count();
    return [
      `**Casino channel:** ${s.casinoChannelId ? `<#${s.casinoChannelId}>` : 'not set'}`,
      `**Leaderboard channel:** ${s.leaderboardChannelId ? `<#${s.leaderboardChannelId}>` : 'not set'}`,
      `**Currency:** ${s.currencyEmoji} ${s.currencyName}`,
      `**Accounts:** ${accounts}`,
    ].join('\n');
  }
}
