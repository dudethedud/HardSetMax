import { describe, expect, it } from 'vitest';
import { TROLL_REASONS, caseNumber, parseFakeBan, pick } from './fakeBan.js';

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
