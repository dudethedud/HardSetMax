import { describe, expect, it } from 'vitest';
import { isBumpDone, nextAfterButton, nextBump, NORMAL_BUMP_MS, parseBump, QUICK_BUMP_MS } from './bump.js';

const T = 1_798_200_000; // seconds
const quickText = `Check it out on DISBOARD.\n\n⚡ Bumped early with **DISBOARD Pro**! Used 1 accelerated bump (7 of 12 left).\n\nReminder set for <t:${T + 1800}:F> (<t:${T + 1800}:R>), when a DISBOARD Pro accelerated bump becomes available. A normal bump is possible <t:${T + 7200}:R>.`;

describe('bump rules', () => {
  it('spots a successful bump', () => {
    expect(isBumpDone('Bump done! :thumbsup:', 'Check it out')).toBe(true);
    expect(isBumpDone(null, 'With DISBOARD Pro, this server can be bumped …')).toBe(false);
  });

  it('reads the quick and normal times and the quick bumps left', () => {
    expect(parseBump(quickText)).toEqual({ quickAt: (T + 1800) * 1000, normalAt: (T + 7200) * 1000, quickLeft: 7, quickTotal: 12 });
  });

  it('reminds at the quick bump while there are some, else the normal one, else after 2 hours', () => {
    const now = T * 1000;
    expect(nextBump(parseBump(quickText), now)).toEqual({ at: (T + 1800) * 1000, quick: true, fallback: false });
    // A normal bump (no ⚡ line) still mentions the next quick bump.
    const plain = `Reminder set for <t:${T + 1800}:F>, when a DISBOARD Pro accelerated bump becomes available. A normal bump is possible <t:${T + 7200}:R>.`;
    expect(nextBump(parseBump(plain), now).quick).toBe(true);
    // No quick bumps left: the normal time.
    expect(nextBump(parseBump(quickText.replace('7 of 12', '0 of 12')), now)).toEqual({ at: (T + 7200) * 1000, quick: false, fallback: false });
    // Only a normal time.
    expect(nextBump(parseBump(`A normal bump is possible <t:${T + 7200}:R>.`), now)).toEqual({ at: (T + 7200) * 1000, quick: false, fallback: false });
    // Nothing readable (or times in the past): 2 hours.
    expect(nextBump(parseBump('Bump done!'), now)).toEqual({ at: now + NORMAL_BUMP_MS, quick: false, fallback: true });
    expect(nextBump(parseBump(`Reminder set for <t:${T - 10}:F>`), now).fallback).toBe(true);
  });

  it('"I bumped": 30 minutes, or 2 hours when no quick bumps are left', () => {
    expect(nextAfterButton(null, 0)).toEqual({ at: QUICK_BUMP_MS, quick: true });
    expect(nextAfterButton(5, 0)).toEqual({ at: QUICK_BUMP_MS, quick: true });
    expect(nextAfterButton(0, 0)).toEqual({ at: NORMAL_BUMP_MS, quick: false });
  });

  it('a reminder time without "accelerated" is a normal bump (all quick bumps used)', () => {
    const text = `Check it out on DISBOARD.\n\nReminder set for <t:${T + 7200}:F> (<t:${T + 7200}:R>).`;
    expect(parseBump(text)).toEqual({ quickAt: null, normalAt: (T + 7200) * 1000, quickLeft: null, quickTotal: null });
    expect(nextBump(parseBump(text), T * 1000)).toEqual({ at: (T + 7200) * 1000, quick: false, fallback: false });
  });
});
