// The economy's rules (pure, docs/SPEC.md §11): amounts like "2.5m" or "all",
// short numbers like "1.25T", daily streaks, jobs that pay more as you're promoted,
// and the four casino games. Money is bigint throughout so balances can reach
// trillions and beyond without losing precision. Just for fun: pawcoins can't be
// bought, cashed out or traded for anything real.
import { PLACE_EMOJI_NAMES } from './emojiText.js';

const HOUR_MS = 3600_000;

/** Balances never go above 1 quintillion (fits Postgres BIGINT with room to spare). */
export const MAX_BALANCE = 10n ** 18n;
export const MIN_BET = 100n;

// ---- Amounts ----

const UNITS: readonly [string, bigint][] = [
  ['qi', 10n ** 18n],
  ['qa', 10n ** 15n],
  ['t', 10n ** 12n],
  ['b', 10n ** 9n],
  ['m', 10n ** 6n],
  ['k', 10n ** 3n],
];
const SHORT: readonly [string, bigint][] = [
  ['Qi', 10n ** 18n],
  ['Qa', 10n ** 15n],
  ['T', 10n ** 12n],
  ['B', 10n ** 9n],
  ['M', 10n ** 6n],
  ['K', 10n ** 3n],
];

export type ParsedAmount = { ok: true; amount: bigint } | { ok: false; error: string };

/**
 * An amount a member typed: "500", "10,000", "5k", "2.5m", "1b", "3t", "1qa", "all" or
 * "half" (of `balance`). Always a whole number of at least 1.
 */
export function parseAmount(input: string, balance: bigint): ParsedAmount {
  const text = input.trim().toLowerCase().replace(/[,_\s]/g, '');
  if (text === 'all' || text === 'max') return balance > 0n ? { ok: true, amount: balance } : { ok: false, error: "You don't have any to use." };
  if (text === 'half') return balance >= 2n ? { ok: true, amount: balance / 2n } : { ok: false, error: "You don't have enough for half." };
  const m = /^(\d{1,21})(?:\.(\d{1,18}))?(qi|qa|k|m|b|t)?$/.exec(text);
  if (!m) return { ok: false, error: 'Use a number like `500`, `5k`, `2.5m`, `1b`, `3t`, or `all` / `half`.' };
  const unit = m[3] ? UNITS.find(([s]) => s === m[3])![1] : 1n;
  const whole = BigInt(m[1]!) * unit;
  const frac = m[2] ? (BigInt(m[2]) * unit) / 10n ** BigInt(m[2].length) : 0n;
  const amount = whole + frac;
  if (amount < 1n) return { ok: false, error: 'That rounds to 0.' };
  if (amount > MAX_BALANCE) return { ok: false, error: `That's more than the most anyone can have (${formatShort(MAX_BALANCE)}).` };
  return { ok: true, amount };
}

/** "1.25T", "840B", "12.5M", "999": two decimals at most, trailing zeros dropped. */
export function formatShort(n: bigint): string {
  const neg = n < 0n;
  const v = neg ? -n : n;
  const unit = SHORT.find(([, size]) => v >= size);
  if (!unit) return `${neg ? '-' : ''}${v}`;
  const [suffix, size] = unit;
  const whole = v / size;
  const cents = ((v % size) * 100n) / size;
  const decimals = cents ? `.${cents.toString().padStart(2, '0').replace(/0+$/, '')}` : '';
  return `${neg ? '-' : ''}${whole}${decimals}${suffix}`;
}

/** "1,250,000,000". */
export function formatFull(n: bigint): string {
  return n.toLocaleString('en-US');
}

/** Adds without going over the cap. */
export function capped(n: bigint): bigint {
  return n > MAX_BALANCE ? MAX_BALANCE : n;
}

/** A random whole number in [min, max], from a random number in [0, 1). */
export function randomBetween(min: bigint, max: bigint, random: number): bigint {
  const span = Number(max - min + 1n);
  return min + BigInt(Math.min(span - 1, Math.floor(random * span)));
}

// ---- Daily ----

export const DAILY_COOLDOWN_MS = 24 * HOUR_MS;
/** Claiming within this long of the last claim keeps the streak going. */
export const STREAK_WINDOW_MS = 48 * HOUR_MS;
export const DAILY_BASE = 10_000n;
export const STREAK_STEP = 1_000n;
export const STREAK_MAX_BONUS_DAYS = 10;

export type DailyResult = { ok: true; reward: bigint; streak: number } | { ok: false; nextAt: Date };

/** 10,000 a day, +1,000 for each day in a row (up to +10,000). Missing a day starts the streak again. */
export const dailyReward = (streak: number): bigint => DAILY_BASE + STREAK_STEP * BigInt(Math.min(Math.max(streak, 1) - 1, STREAK_MAX_BONUS_DAYS));

/**
 * 10,000 a day, +1,000 for each day in a row (up to +10,000). Missing a day starts the
 * streak again, unless `saveStreak` (a streak saver): then it carries on, and `saved` is set.
 */
export function daily(lastDailyAt: Date | null, streak: number, now: Date, saveStreak = false): DailyResult & { saved?: boolean } {
  if (lastDailyAt && now.getTime() - lastDailyAt.getTime() < DAILY_COOLDOWN_MS) return { ok: false, nextAt: new Date(lastDailyAt.getTime() + DAILY_COOLDOWN_MS) };
  const kept = !!lastDailyAt && now.getTime() - lastDailyAt.getTime() < STREAK_WINDOW_MS;
  const saved = !kept && saveStreak && streak > 0;
  const next = kept || saved ? streak + 1 : 1;
  return { ok: true, reward: dailyReward(next), streak: next, ...(saved ? { saved: true } : {}) };
}

/** Whether claiming now would break their streak (so a streak saver would help). */
export const streakWouldBreak = (lastDailyAt: Date | null, streak: number, now: Date): boolean =>
  !!lastDailyAt && streak > 0 && now.getTime() - lastDailyAt.getTime() >= STREAK_WINDOW_MS;

// ---- Work ----

export const WORK_COOLDOWN_MS = HOUR_MS;

export interface Job {
  name: string;
  emoji: string;
  /** Shifts worked before this job unlocks. */
  after: number;
  min: bigint;
  max: bigint;
}

/** Every promotion pays a lot more. Work makes millions; billions come from the casino. */
export const JOBS: readonly Job[] = [
  { name: 'Dog walker', emoji: '🐾', after: 0, min: 500n, max: 1_000n },
  { name: 'Barista', emoji: '☕', after: 10, min: 1_000n, max: 2_500n },
  { name: 'Artist', emoji: '🎨', after: 25, min: 2_500n, max: 6_000n },
  { name: 'DJ', emoji: '🎧', after: 50, min: 6_000n, max: 15_000n },
  { name: 'Developer', emoji: '💻', after: 100, min: 15_000n, max: 40_000n },
  { name: 'Streamer', emoji: '🎬', after: 200, min: 40_000n, max: 100_000n },
  { name: 'Banker', emoji: '🏦', after: 350, min: 100_000n, max: 250_000n },
  { name: 'CEO', emoji: '👑', after: 500, min: 250_000n, max: 600_000n },
  { name: 'Billionaire', emoji: '🚀', after: 1000, min: 1_000_000n, max: 2_500_000n },
];

export function jobFor(shifts: number): Job {
  return [...JOBS].reverse().find((j) => shifts >= j.after)!;
}

export function nextJob(shifts: number): Job | null {
  return JOBS.find((j) => j.after > shifts) ?? null;
}

export type WorkResult = { ok: true; job: Job; pay: bigint; shifts: number; promotedTo: Job | null } | { ok: false; nextAt: Date };

/** One shift, at most once an hour. Pay is random within the job's range; enough shifts promote you. */
export function work(lastWorkAt: Date | null, shifts: number, now: Date, random: number): WorkResult {
  if (lastWorkAt && now.getTime() - lastWorkAt.getTime() < WORK_COOLDOWN_MS) return { ok: false, nextAt: new Date(lastWorkAt.getTime() + WORK_COOLDOWN_MS) };
  const job = jobFor(shifts);
  const after = shifts + 1;
  const newJob = jobFor(after);
  return { ok: true, job, pay: randomBetween(job.min, job.max, random), shifts: after, promotedTo: newJob !== job ? newJob : null };
}

// ---- Games ----

/** What a game pays back in total (bet included) as a fraction: [numerator, denominator]. 0 = lost. */
export type Multiplier = readonly [bigint, bigint];
export const payout = (bet: bigint, [num, den]: Multiplier): bigint => (bet * num) / den;

export type Side = 'heads' | 'tails';
export function coinflip(side: Side, random: number): { result: Side; win: boolean; multiplier: Multiplier } {
  const result: Side = random < 0.5 ? 'heads' : 'tails';
  return { result, win: result === side, multiplier: result === side ? [2n, 1n] : [0n, 1n] };
}

/** You and the bot each roll a die: higher wins double, a tie gives the bet back. */
export function dice(r1: number, r2: number): { you: number; bot: number; outcome: 'win' | 'lose' | 'tie'; multiplier: Multiplier } {
  const you = 1 + Math.floor(r1 * 6);
  const bot = 1 + Math.floor(r2 * 6);
  const outcome = you > bot ? 'win' : you < bot ? 'lose' : 'tie';
  return { you, bot, outcome, multiplier: outcome === 'win' ? [2n, 1n] : outcome === 'tie' ? [1n, 1n] : [0n, 1n] };
}

export const DICE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

/** Reel symbols and how often each comes up (out of 100). */
export const SLOT_SYMBOLS: readonly { symbol: string; weight: number }[] = [
  { symbol: '🍒', weight: 30 },
  { symbol: '🍋', weight: 25 },
  { symbol: '🍇', weight: 20 },
  { symbol: '🔔', weight: 12 },
  { symbol: '💎', weight: 8 },
  { symbol: '7️⃣', weight: 5 },
];
const SLOT_TOTAL = SLOT_SYMBOLS.reduce((n, s) => n + s.weight, 0);

export function slotSymbol(random: number): string {
  let r = random * SLOT_TOTAL;
  for (const s of SLOT_SYMBOLS) {
    if (r < s.weight) return s.symbol;
    r -= s.weight;
  }
  return SLOT_SYMBOLS.at(-1)!.symbol;
}

/** Triple 7️⃣ 25×, triple 💎 10×, any other triple 4×, any pair 1.5× (about 95% paid back on average). */
export function slotsMultiplier(reels: readonly string[]): { multiplier: Multiplier; label: string } {
  const [a, b, c] = reels;
  if (a === b && b === c) {
    if (a === '7️⃣') return { multiplier: [25n, 1n], label: 'JACKPOT 7️⃣7️⃣7️⃣ ×25' };
    if (a === '💎') return { multiplier: [10n, 1n], label: 'triple 💎 ×10' };
    return { multiplier: [4n, 1n], label: 'triple ×4' };
  }
  if (a === b || b === c || a === c) return { multiplier: [3n, 2n], label: 'pair ×1.5' };
  return { multiplier: [0n, 1n], label: 'no match' };
}

// ---- Blackjack ----

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];

/** A shuffled 52-card deck, e.g. "A♠", "10♥". */
export function shuffledDeck(random: () => number): string[] {
  const deck = SUITS.flatMap((s) => RANKS.map((r) => `${r}${s}`));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}

/** Best total for a hand (aces count 11 unless that busts), and whether an ace still counts as 11. */
export function handValue(cards: readonly string[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    const rank = c.slice(0, -1);
    if (rank === 'A') {
      aces++;
      total += 11;
    } else total += ['J', 'Q', 'K'].includes(rank) ? 10 : Number(rank);
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

export const isBlackjack = (cards: readonly string[]): boolean => cards.length === 2 && handValue(cards).total === 21;

/** The dealer draws until 17 or more (stands on every 17). Returns the new dealer hand and deck. */
export function dealerPlay(dealer: readonly string[], deck: readonly string[]): { dealer: string[]; deck: string[] } {
  const hand = [...dealer];
  const rest = [...deck];
  while (handValue(hand).total < 17 && rest.length) hand.push(rest.shift()!);
  return { dealer: hand, deck: rest };
}

export type BlackjackOutcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust' | 'dealer-bust';

/** Who won, and what it pays back in total: blackjack 2.5× (3:2), win 2×, push 1×, lose 0. */
export function settleBlackjack(player: readonly string[], dealer: readonly string[]): { outcome: BlackjackOutcome; multiplier: Multiplier } {
  const p = handValue(player).total;
  const d = handValue(dealer).total;
  if (p > 21) return { outcome: 'bust', multiplier: [0n, 1n] };
  const pBj = isBlackjack(player);
  const dBj = isBlackjack(dealer);
  if (pBj && !dBj) return { outcome: 'blackjack', multiplier: [5n, 2n] };
  if (dBj && !pBj) return { outcome: 'lose', multiplier: [0n, 1n] };
  if (d > 21) return { outcome: 'dealer-bust', multiplier: [2n, 1n] };
  if (p > d) return { outcome: 'win', multiplier: [2n, 1n] };
  if (p === d) return { outcome: 'push', multiplier: [1n, 1n] };
  return { outcome: 'lose', multiplier: [0n, 1n] };
}

// ---- Shop ----

export type ItemId = 'charm' | 'energy' | 'saver' | 'insurance';
export interface ShopItem {
  id: ItemId;
  emoji: string;
  name: string;
  price: bigint;
  blurb: string;
}

/** Things to use. Charm, saver and insurance are used automatically when they help; an energy drink is a button on your work break. */
export const SHOP_ITEMS: readonly ShopItem[] = [
  { id: 'energy', emoji: '☕', name: 'energy drink', price: 25_000n, blurb: 'skip your /work break once (tap it when you’re on break)' },
  { id: 'charm', emoji: '🍀', name: 'lucky charm', price: 50_000n, blurb: 'your next /work pays 2×' },
  { id: 'saver', emoji: '🔥', name: 'streak saver', price: 250_000n, blurb: 'keeps your daily streak if you miss a day' },
  { id: 'insurance', emoji: '🛡️', name: 'insurance', price: 1_000_000n, blurb: 'get half back on your next lost bet' },
];
/** Nobody needs more than this many of one item. */
export const MAX_ITEM_STACK = 99;

export interface Title {
  id: string;
  emoji: string;
  name: string;
  price: bigint;
}

/** Bragging rights: shown on /balance and next to your name on the leaderboard. */
export const TITLES: readonly Title[] = [
  { id: 'star', emoji: '🌟', name: 'rising star', price: 1_000_000n },
  { id: 'roller', emoji: '🎲', name: 'high roller', price: 1_000_000_000n },
  { id: 'diamond', emoji: '💎', name: 'diamond paws', price: 100_000_000_000n },
  { id: 'king', emoji: '👑', name: 'casino king', price: 1_000_000_000_000n },
  { id: 'legend', emoji: '🌌', name: 'legend', price: 1_000_000_000_000_000n },
];

export const itemById = (id: string): ShopItem | undefined => SHOP_ITEMS.find((i) => i.id === id);
export const titleById = (id: string | null | undefined): Title | undefined => TITLES.find((t) => t.id === id);
/** Inventory key for an owned title. */
export const titleKey = (id: string) => `title:${id}`;
/** The shop sells at most this many roles (one page). */
export const MAX_SHOP_ROLES = 10;

// ---- Leaderboard ----

const PLACE_FALLBACKS = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
/** The server's `first`…`tenth` emojis by name (`{name|fallback}`), else medals and number keycaps. */
export const placeBadge = (i: number): string => (PLACE_EMOJI_NAMES[i] ? `{${PLACE_EMOJI_NAMES[i]}|${PLACE_FALLBACKS[i]}}` : `${i + 1}.`);

/** One line per place: "{first|🥇} <@id> 👑 - **1.25T** pawcoins" (the title's emoji when they wear one). */
export function richestLines(rows: readonly { userId: string; balance: bigint; title?: string | null }[], currency: string, limit = 10): string[] {
  return rows.slice(0, limit).map((r, i) => {
    const title = titleById(r.title);
    return `${placeBadge(i)} <@${r.userId}>${title ? ` ${title.emoji}` : ''} - **${formatShort(r.balance)}** ${currency}`;
  });
}
