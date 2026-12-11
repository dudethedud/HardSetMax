import { describe, expect, it } from 'vitest';
import { PermissionFlagsBits } from 'discord.js';
import { COMMANDS } from './index.js';

describe('commands', () => {
  it('every command is guild only; admin ones are hidden from members; /checkins and the economy are for everyone', () => {
    expect(COMMANDS.map((c) => [c.name, c.level])).toEqual([
      ['colours', 'admin'],
      ['donations', 'admin'],
      ['checkins', 'everyone'],
      ['balance', 'everyone'],
      ['daily', 'everyone'],
      ['work', 'everyone'],
      ['give', 'everyone'],
      ['shop', 'everyone'],
      ['inventory', 'everyone'],
      ['coinflip', 'everyone'],
      ['dice', 'everyone'],
      ['slots', 'everyone'],
      ['blackjack', 'everyone'],
      ['economy', 'admin'],
      ['rep', 'admin'],
    ]);
    const perms = { admin: PermissionFlagsBits.Administrator.toString(), everyone: undefined };
    for (const c of COMMANDS) {
      expect(c.data.default_member_permissions).toBe(perms[c.level as keyof typeof perms]);
      expect(c.data.contexts).toEqual([0]);
    }
    expect((COMMANDS[1]!.data.options ?? []).map((o) => o.name)).toEqual(['setup', 'goal', 'banner', 'tier', 'donor-role', 'add', 'remove', 'list', 'reset']);
    expect((COMMANDS[2]!.data.options ?? []).map((o) => o.name)).toEqual(['on', 'off', 'status']);
    expect((COMMANDS.at(-1)!.data.options ?? []).map((o) => o.name)).toEqual(['role', 'perks', 'tag-server-add', 'tag-server-remove', 'status', 'test-guide', 'sweep']);
    expect((COMMANDS.at(-2)!.data.options ?? []).map((o) => o.name)).toEqual(['casino-channel', 'leaderboard-channel', 'give', 'take', 'currency', 'shop-role', 'shop-role-remove', 'status', 'reset']);
  });

  it('has the menu, unlock-role, post and log-channel commands', () => {
    const options = (COMMANDS[0]!.data.options ?? []) as { name: string; options?: { name: string }[] }[];
    expect(options.map((o) => o.name)).toEqual(['menu', 'unlock-role', 'post', 'log-channel']);
    expect(options[0]!.options!.map((o) => o.name)).toEqual(['create', 'edit', 'delete', 'add-role', 'remove-role', 'list']);
    expect(options[1]!.options!.map((o) => o.name)).toEqual(['add', 'remove', 'list']);
  });
});
