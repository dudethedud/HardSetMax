import { describe, expect, it } from 'vitest';
import {
  JOBS,
  MAX_BALANCE,
  SLOT_SYMBOLS,
  capped,
  coinflip,
  daily,
  dealerPlay,
  dice,
  formatFull,
  formatShort,
  handValue,
  isBlackjack,
  jobFor,
  nextJob,
  parseAmount,
  payout,
  randomBetween,
  richestLines,
  settleBlackjack,
  shuffledDeck,
  slotSymbol,
  slotsMultiplier,
  work,
} from './economy.js';

const HOUR = 3600_000;

describe('amounts', () => {
  const ok = (input: string, balance = 0n) => {
    const r = parseAmount(input, balance);
    if (!r.ok) throw new Error(r.error);
    return r.amount;
  };

  it('plain numbers, commas and shorthand', () => {
    expect(ok('500')).toBe(500n);
    expect(ok('10,000')).toBe(10_000n);
    expect(ok('5k')).toBe(5_000n);
    expect(ok('2.5m')).toBe(2_500_000n);
    expect(ok('1B')).toBe(1_000_000_000n);
    expect(ok('3t')).toBe(3_000_000_000_000n);
    expect(ok('1.5qa')).toBe(1_500_000_000_000_000n);
    expect(ok(' 12.345k ')).toBe(12_345n);
  });

  it('all and half of your balance', () => {
    expect(ok('all', 12_345n)).toBe(12_345n);
    expect(ok('half', 12_345n)).toBe(6_172n);
    expect(parseAmount('all', 0n).ok).toBe(false);
  });

  it('refuses nonsense, zero and more than the cap', () => {
    expect(parseAmount('lots', 0n).ok).toBe(false);
    expect(parseAmount('-5', 0n).ok).toBe(false);
    expect(parseAmount('0', 0n).ok).toBe(false);
    expect(parseAmount('0.0001k', 0n).ok).toBe(false);
    expect(parseAmount('2qi', 0n).ok).toBe(false);
  });

  it('short and full numbers', () => {
    expect(formatShort(999n)).toBe('999');
    expect(formatShort(1_000n)).toBe('1K');
    expect(formatShort(12_500_000n)).toBe('12.5M');
    expect(formatShort(1_250_000_000_000n)).toBe('1.25T');
    expect(formatShort(840_000_000_000n)).toBe('840B');
    expect(formatShort(1_009_000n)).toBe('1M'); // 1.009 → two decimals
    expect(formatShort(1_050_000n)).toBe('1.05M');
    expect(formatShort(MAX_BALANCE)).toBe('1Qi');
    expect(formatFull(1_250_000_000n)).toBe('1,250,000,000');
    expect(capped(MAX_BALANCE + 5n)).toBe(MAX_BALANCE);
  });

  it('random amounts stay in range', () => {
    expect(randomBetween(500n, 1000n, 0)).toBe(500n);
    expect(randomBetween(500n, 1000n, 0.999999)).toBe(1000n);
  });
});

describe('daily', () => {
  const now = new Date('2026-12-02T20:00:00Z');
  it('10,000 the first time, then once every 24 hours', () => {
    expect(daily(null, 0, now)).toEqual({ ok: true, reward: 10_000n, streak: 1 });
    expect(daily(new Date(now.getTime() - 23 * HOUR), 1, now)).toEqual({ ok: false, nextAt: new Date(now.getTime() + HOUR) });
  });

  it('a streak saver carries the streak over a missed day', () => {
    expect(daily(new Date(now.getTime() - 60 * HOUR), 4, now, true)).toEqual({ ok: true, reward: 14_000n, streak: 5, saved: true });
    // Not needed when nothing was missed, and nothing to save on a first claim.
    expect(daily(new Date(now.getTime() - 25 * HOUR), 4, now, true)).toEqual({ ok: true, reward: 14_000n, streak: 5 });
    expect(daily(null, 0, now, true)).toEqual({ ok: true, reward: 10_000n, streak: 1 });
  });

  it('+1,000 per day in a row, up to +10,000; missing a day starts over', () => {
    expect(daily(new Date(now.getTime() - 25 * HOUR), 1, now)).toEqual({ ok: true, reward: 11_000n, streak: 2 });
    expect(daily(new Date(now.getTime() - 25 * HOUR), 30, now)).toEqual({ ok: true, reward: 20_000n, streak: 31 });
    expect(daily(new Date(now.getTime() - 49 * HOUR), 30, now)).toEqual({ ok: true, reward: 10_000n, streak: 1 });
  });
});

describe('work', () => {
  const now = new Date('2026-12-02T20:00:00Z');
  it('the job ladder pays more at every step', () => {
    for (let i = 1; i < JOBS.length; i++) {
      expect(JOBS[i]!.min).toBeGreaterThanOrEqual(JOBS[i - 1]!.max);
      expect(JOBS[i]!.after).toBeGreaterThan(JOBS[i - 1]!.after);
    }
    expect(jobFor(0).name).toBe('Dog walker');
    expect(jobFor(10).name).toBe('Barista');
    expect(jobFor(5000).name).toBe('Billionaire');
    expect(nextJob(10)?.name).toBe('Artist');
    expect(nextJob(1000)).toBeNull();
  });

  it('once an hour, paid within the job range, promoted on the shift that reaches the next job', () => {
    expect(work(new Date(now.getTime() - 30 * 60_000), 0, now, 0.5)).toEqual({ ok: false, nextAt: new Date(now.getTime() + 30 * 60_000) });
    const first = work(null, 0, now, 0);
    expect(first).toMatchObject({ ok: true, pay: 500n, shifts: 1, promotedTo: null });
    const promoted = work(null, 9, now, 0.999999);
    expect(promoted).toMatchObject({ ok: true, pay: 1_000n, shifts: 10 });
    expect(promoted.ok && promoted.promotedTo?.name).toBe('Barista');
  });
});

describe('coinflip and dice', () => {
  it('coinflip: right call doubles, wrong call loses', () => {
    expect(coinflip('heads', 0.1)).toEqual({ result: 'heads', win: true, multiplier: [2n, 1n] });
    expect(coinflip('heads', 0.9)).toEqual({ result: 'tails', win: false, multiplier: [0n, 1n] });
    expect(payout(1_000n, [2n, 1n])).toBe(2_000n);
  });

  it('dice: higher wins double, tie gives the bet back', () => {
    expect(dice(0.99, 0)).toMatchObject({ you: 6, bot: 1, outcome: 'win', multiplier: [2n, 1n] });
    expect(dice(0, 0.99)).toMatchObject({ outcome: 'lose', multiplier: [0n, 1n] });
    expect(dice(0.5, 0.5)).toMatchObject({ outcome: 'tie', multiplier: [1n, 1n] });
  });
});

describe('slots', () => {
  it('symbols follow their weights', () => {
    expect(slotSymbol(0)).toBe('🍒');
    expect(slotSymbol(0.3)).toBe('🍋');
    expect(slotSymbol(0.999)).toBe('7️⃣');
  });

  it('payouts: 777 ×25, 💎💎💎 ×10, other triples ×4, pairs ×1.5', () => {
    expect(slotsMultiplier(['7️⃣', '7️⃣', '7️⃣']).multiplier).toEqual([25n, 1n]);
    expect(slotsMultiplier(['💎', '💎', '💎']).multiplier).toEqual([10n, 1n]);
    expect(slotsMultiplier(['🍒', '🍒', '🍒']).multiplier).toEqual([4n, 1n]);
    expect(slotsMultiplier(['🍒', '🍋', '🍒']).multiplier).toEqual([3n, 2n]);
    expect(slotsMultiplier(['🍒', '🍋', '🍇']).multiplier).toEqual([0n, 1n]);
  });

  it('pays back about 95% on average (worked out exactly over every outcome)', () => {
    const total = SLOT_SYMBOLS.reduce((n, s) => n + s.weight, 0);
    let rtp = 0;
    for (const a of SLOT_SYMBOLS)
      for (const b of SLOT_SYMBOLS)
        for (const c of SLOT_SYMBOLS) {
          const p = (a.weight * b.weight * c.weight) / total ** 3;
          const [num, den] = slotsMultiplier([a.symbol, b.symbol, c.symbol]).multiplier;
          rtp += p * (Number(num) / Number(den));
        }
    expect(rtp).toBeGreaterThan(0.94);
    expect(rtp).toBeLessThan(0.97);
  });
});

describe('blackjack', () => {
  it('hand values with soft aces', () => {
    expect(handValue(['A♠', 'K♥'])).toEqual({ total: 21, soft: true });
    expect(handValue(['A♠', 'A♥', '9♦'])).toEqual({ total: 21, soft: true });
    expect(handValue(['A♠', '9♥', '5♦'])).toEqual({ total: 15, soft: false });
    expect(handValue(['K♠', 'Q♥', '5♦'])).toEqual({ total: 25, soft: false });
    expect(isBlackjack(['A♠', 'K♥'])).toBe(true);
    expect(isBlackjack(['A♠', '5♥', '5♦'])).toBe(false);
  });

  it('a full shuffled deck', () => {
    const deck = shuffledDeck(Math.random);
    expect(new Set(deck).size).toBe(52);
  });

  it('the dealer draws to 17 and stands on every 17', () => {
    expect(dealerPlay(['10♠', '6♥'], ['A♦', 'K♣']).dealer).toEqual(['10♠', '6♥', 'A♦']);
    expect(dealerPlay(['A♠', '6♥'], ['K♣']).dealer).toEqual(['A♠', '6♥']); // soft 17: stands
  });

  it('settling: blackjack 3:2, win 2×, push back, bust loses', () => {
    expect(settleBlackjack(['A♠', 'K♥'], ['10♠', '9♥'])).toEqual({ outcome: 'blackjack', multiplier: [5n, 2n] });
    expect(settleBlackjack(['10♠', '9♥'], ['10♦', '8♣'])).toEqual({ outcome: 'win', multiplier: [2n, 1n] });
    expect(settleBlackjack(['10♠', '8♥'], ['10♦', '8♣'])).toEqual({ outcome: 'push', multiplier: [1n, 1n] });
    expect(settleBlackjack(['10♠', '8♥', '5♦'], ['10♦', '8♣'])).toEqual({ outcome: 'bust', multiplier: [0n, 1n] });
    expect(settleBlackjack(['10♠', '8♥'], ['10♦', '6♣', '9♥'])).toEqual({ outcome: 'dealer-bust', multiplier: [2n, 1n] });
    expect(settleBlackjack(['10♠', '9♥'], ['A♦', 'K♣'])).toEqual({ outcome: 'lose', multiplier: [0n, 1n] });
    expect(payout(1_000n, [5n, 2n])).toBe(2_500n);
  });
});

describe('leaderboard lines', () => {
  it('place badges, short amounts and the currency', () => {
    expect(richestLines([{ userId: '1', balance: 1_250_000_000_000n }, { userId: '2', balance: 840_000n }], 'pawcoins')).toEqual([
      '{first|🥇} <@1> - **1.25T** pawcoins',
      '{second|🥈} <@2> - **840K** pawcoins',
    ]);
  });
});
