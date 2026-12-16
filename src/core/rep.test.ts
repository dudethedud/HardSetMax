import { describe, expect, it } from 'vitest';
import { GUIDE_EVERY_MS, REP_GRACE_MS, guideDue, mayStillRep, perkLines, repDecision, statusReps, wearsTag } from './rep.js';

const GUILD = '900000000000000001';
const now = new Date('2026-12-11T20:00:00Z');
const custom = (state: string | null) => ({ type: 4, state });

describe('who reps', () => {
  it("wearing this server's tag (and showing it)", () => {
    expect(wearsTag({ identityGuildId: GUILD, identityEnabled: true }, GUILD)).toBe(true);
    expect(wearsTag({ identityGuildId: GUILD, identityEnabled: null }, GUILD)).toBe(true);
    expect(wearsTag({ identityGuildId: GUILD, identityEnabled: false }, GUILD)).toBe(false);
    expect(wearsTag({ identityGuildId: '1', identityEnabled: true }, GUILD)).toBe(false);
    expect(wearsTag(null, GUILD)).toBe(false);
  });

  it("another server's tag counts when staff added that server (e.g. the exclusives server)", () => {
    const EXCLUSIVES = '900000000000000777';
    expect(wearsTag({ identityGuildId: EXCLUSIVES, identityEnabled: true }, [GUILD, EXCLUSIVES])).toBe(true);
    expect(wearsTag({ identityGuildId: EXCLUSIVES, identityEnabled: true }, [GUILD])).toBe(false);
    expect(wearsTag({ identityGuildId: null, identityEnabled: true }, [GUILD])).toBe(false);
  });

  it('".gg/femboii" in a custom status, any case; discord.gg/ too; other activities do not count', () => {
    expect(statusReps({ status: 'online', activities: [custom('come say hi .gg/femboii ♡')] })).toBe(true);
    expect(statusReps({ status: 'idle', activities: [custom('DISCORD.GG/FEMBOII')] })).toBe(true);
    expect(statusReps({ status: 'dnd', activities: [custom('hi'), { type: 0, state: '.gg/femboii' }] })).toBe(false);
    expect(statusReps({ status: 'online', activities: [] })).toBe(false);
  });

  it('offline, invisible or unknown: the status cannot be seen', () => {
    expect(statusReps({ status: 'offline', activities: [] })).toBeNull();
    expect(statusReps({ status: 'invisible', activities: [custom('.gg/femboii')] })).toBeNull();
    expect(statusReps(null)).toBeNull();
  });
});

describe('what to do', () => {
  const d = (o: Partial<Parameters<typeof repDecision>[0]>) => repDecision({ tag: false, status: false, hasRole: true, pendingSince: null, now, ...o });

  it('repping: give the role (or keep it)', () => {
    expect(d({ tag: true, hasRole: false })).toBe('give');
    expect(d({ status: true, hasRole: false })).toBe('give');
    expect(d({ tag: true })).toBe('keep');
  });

  it('stopped: wait 10 minutes, then remove', () => {
    expect(d({})).toBe('start-grace');
    expect(d({ pendingSince: new Date(now.getTime() - REP_GRACE_MS + 1000) })).toBe('start-grace');
    expect(d({ pendingSince: new Date(now.getTime() - REP_GRACE_MS) })).toBe('remove');
  });

  it('offline with no tag: keep their rep until seen online without it', () => {
    expect(d({ status: null })).toBe('keep');
    expect(d({ status: null, pendingSince: new Date(0) })).toBe('keep');
  });

  it('not repping and no role: nothing to do', () => {
    expect(d({ hasRole: false })).toBe('none');
    expect(d({ hasRole: false, status: null })).toBe('none');
  });
});

describe('the welcome guide', () => {
  it('at most once every 30 days', () => {
    expect(guideDue(null, now)).toBe(true);
    expect(guideDue(new Date(now.getTime() - GUIDE_EVERY_MS + 1000), now)).toBe(false);
    expect(guideDue(new Date(now.getTime() - GUIDE_EVERY_MS), now)).toBe(true);
  });

  it('perks typed with | become lines', () => {
    expect(perkLines('custom colours |  2x daily|| image perms ')).toEqual(['custom colours', '2x daily', 'image perms']);
    expect(perkLines(null)).toEqual([]);
  });
});

describe('mayStillRep', () => {
  it('keeps the colour for the tag, the status, or an offline member', () => {
    expect(mayStillRep({ tag: true, status: false })).toBe(true);
    expect(mayStillRep({ tag: false, status: true })).toBe(true);
    expect(mayStillRep({ tag: false, status: null })).toBe(true); // offline: Bleed may have dropped the role
    expect(mayStillRep({ tag: false, status: false })).toBe(false);
  });
});
