import { describe, expect, it } from 'vitest';
import { STAFF_GRACE_MS, checkRoleName, parseHexColour, parseIconEmoji, staffRoleDecision } from './staffRoles.js';

describe('parseHexColour', () => {
  it('reads #rrggbb, rrggbb and #rgb', () => {
    expect(parseHexColour('#ff77aa')).toBe(0xff77aa);
    expect(parseHexColour('FF77AA')).toBe(0xff77aa);
    expect(parseHexColour(' #f7a ')).toBe(0xff77aa);
  });
  it('refuses anything else', () => {
    for (const bad of ['', '#ff77a', 'pink', '#gggggg', '0xff77aa', '#ff77aa00']) expect(parseHexColour(bad)).toBeNull();
  });
});

describe('checkRoleName', () => {
  it('trims and squashes spaces', () => {
    expect(checkRoleName('  soft   boy  ')).toEqual({ ok: true, name: 'soft boy' });
  });
  it('refuses empty and too long names', () => {
    expect(checkRoleName('   ').ok).toBe(false);
    expect(checkRoleName('a'.repeat(101)).ok).toBe(false);
    expect(checkRoleName('a'.repeat(100)).ok).toBe(true);
  });
});

describe('parseIconEmoji', () => {
  it('takes one standard emoji, including ones with skin tones or joins', () => {
    expect(parseIconEmoji('🌸')).toEqual({ kind: 'unicode', emoji: '🌸' });
    expect(parseIconEmoji('❤️')).toEqual({ kind: 'unicode', emoji: '❤️' });
    expect(parseIconEmoji('👍🏽')).toEqual({ kind: 'unicode', emoji: '👍🏽' });
    expect(parseIconEmoji('🏳️‍🌈')).toEqual({ kind: 'unicode', emoji: '🏳️‍🌈' });
  });
  it("turns a server emoji into its image (still, for animated ones)", () => {
    expect(parseIconEmoji('<:heart:1574159137020051639>')).toEqual({ kind: 'custom', url: 'https://cdn.discordapp.com/emojis/1574159137020051639.png?size=128' });
    expect(parseIconEmoji('<a:spin:1574159137020051639>')).toEqual({ kind: 'custom', url: 'https://cdn.discordapp.com/emojis/1574159137020051639.png?size=128' });
  });
  it('refuses text', () => {
    for (const bad of ['', 'heart', ':heart:', '123', '<:x:12>', 'hi 🌸']) expect(parseIconEmoji(bad)).toBeNull();
  });
});

describe('staffRoleDecision', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  it('keeps the role while they are staff', () => {
    expect(staffRoleDecision({ isStaff: true, pendingSince: new Date(0), now })).toBe('keep');
  });
  it('waits 10 minutes after they stop being staff, then removes', () => {
    expect(staffRoleDecision({ isStaff: false, pendingSince: null, now })).toBe('start-grace');
    expect(staffRoleDecision({ isStaff: false, pendingSince: new Date(now.getTime() - STAFF_GRACE_MS + 1000), now })).toBe('start-grace');
    expect(staffRoleDecision({ isStaff: false, pendingSince: new Date(now.getTime() - STAFF_GRACE_MS), now })).toBe('remove');
  });
});
