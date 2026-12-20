import { describe, expect, it } from 'vitest';
import { BANNER_GIFS, DURATIONS, FOOTERS, TROLL_REASONS, caseNumber, parseFakeBan, pick, pickSome, rollFakeBan } from './fakeBan.js';

const ID = '500000000000000001';

describe('parseFakeBan', () => {
  it('reads a mention, a nickname mention or a raw ID, with or without a reason', () => {
    expect(parseFakeBan(`.ban <@${ID}>`)).toEqual({ targetId: ID, reason: null });
    expect(parseFakeBan(`.ban <@!${ID}> being too fluffy`)).toEqual({ targetId: ID, reason: 'being too fluffy' });
    expect(parseFakeBan(`.BAN ${ID} spam`)).toEqual({ targetId: ID, reason: 'spam' });
  });

  it('allows no target (used as a reply)', () => {
    expect(parseFakeBan('.ban')).toEqual({ targetId: null, reason: null });
    expect(parseFakeBan('.ban for being silly')).toEqual({ targetId: null, reason: 'for being silly' });
  });

  it('ignores anything else', () => {
    expect(parseFakeBan('.banana')).toBeNull();
    expect(parseFakeBan('hey .ban')).toBeNull();
    expect(parseFakeBan('!ban @x')).toBeNull();
    expect(parseFakeBan('')).toBeNull();
  });

  it('caps long reasons', () => {
    expect(parseFakeBan(`.ban ${ID} ${'a'.repeat(500)}`)!.reason).toHaveLength(300);
  });
});

describe('picks', () => {
  it('stays inside the list and makes 4-digit case numbers', () => {
    expect(pick(TROLL_REASONS, () => 0)).toBe(TROLL_REASONS[0]);
    expect(pick(TROLL_REASONS, () => 0.9999999)).toBe(TROLL_REASONS[TROLL_REASONS.length - 1]);
    expect(caseNumber(() => 0)).toBe(1000);
    expect(caseNumber(() => 0.9999999)).toBe(9999);
  });
});

describe('rollFakeBan', () => {
  it('fills every line from the pools, with 5 different info lines', () => {
    for (let i = 0; i < 200; i++) {
      const r = rollFakeBan('bestie', null);
      expect(r.title).toContain('bestie');
      expect(TROLL_REASONS).toContain(r.reason);
      expect(DURATIONS).toContain(r.duration);
      expect(FOOTERS).toContain(r.footer);
      expect(new Set(r.info).size).toBe(5);
      expect(r.auraLost).toBeGreaterThanOrEqual(1000);
      expect(r.auraLost).toBeLessThan(100000);
    }
  });

  it("keeps the admin's reason, and names with $ in them", () => {
    const r = rollFakeBan('$& $1', 'too silly', () => 0);
    expect(r.reason).toBe('too silly');
    expect(r.title).toBe('🔨 $& $1 has been banned');
  });

  it('really varies between bans', () => {
    const titles = new Set(Array.from({ length: 300 }, () => JSON.stringify(rollFakeBan('x', null))));
    expect(titles.size).toBeGreaterThan(290);
  });

  it('pickSome never repeats and stops when the list runs out', () => {
    expect(pickSome([1, 2, 3], 5, () => 0)).toEqual([1, 2, 3]);
    expect(pickSome([1, 2, 3], 2, () => 0.99)).toEqual([3, 2]);
  });
});

describe('banner GIFs', () => {
  it('are 10 different direct https GIF links', () => {
    expect(BANNER_GIFS).toHaveLength(10);
    expect(new Set(BANNER_GIFS).size).toBe(10);
    for (const url of BANNER_GIFS) expect(url).toMatch(/^https:\/\/i\.yourimageshare\.com\/[A-Za-z0-9]{10}\.gif$/);
  });
});
