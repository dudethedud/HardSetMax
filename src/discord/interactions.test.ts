import { describe, expect, it, vi } from 'vitest';
import { pino } from 'pino';
import type { Interaction } from 'discord.js';
import { MENU_SELECT_PREFIX } from '../services/colourMenus.js';
import type { AppContext } from './commands/types.js';
import { handleInteraction } from './interactions.js';

const GUILD = '900000000000000001';
const ctx = (pick = vi.fn(() => Promise.resolve('🎨 ok'))) =>
  ({ env: { GUILD_ID: GUILD }, log: pino({ level: 'silent' }), colours: { pick, summaries: () => Promise.resolve([{ id: 1, title: 'Pinks', emoji: null, colours: [] }]) } }) as unknown as AppContext;

const base = (over: Record<string, unknown>) =>
  ({
    guildId: GUILD,
    guild: { ownerId: 'owner' },
    user: { id: 'u1' },
    inCachedGuild: () => true,
    isStringSelectMenu: () => false,
    isButton: () => false,
    isAutocomplete: () => false,
    isChatInputCommand: () => false,
    ...over,
  }) as unknown as Interaction;

describe('interactions', () => {
  it('a member without Administrator is refused /colours', async () => {
    const reply = vi.fn(() => Promise.resolve());
    const deferReply = vi.fn();
    await handleInteraction(base({ isChatInputCommand: () => true, commandName: 'colours', memberPermissions: { has: () => false }, reply, deferReply }), ctx());
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ content: 'Admins only.' }));
    expect(deferReply).not.toHaveBeenCalled();
  });

  it('autocomplete suggests nothing to non-admins', async () => {
    const respond = vi.fn(() => Promise.resolve());
    await handleInteraction(base({ isAutocomplete: () => true, commandName: 'colours', memberPermissions: { has: () => false }, respond }), ctx());
    expect(respond).toHaveBeenCalledWith([]);
  });

  it('routes a menu pick to the service and answers privately', async () => {
    const pick = vi.fn(() => Promise.resolve('🎨 You’re now Rose!'));
    const editReply = vi.fn(() => Promise.resolve());
    const member = { id: 'u1' };
    await handleInteraction(
      base({
        isStringSelectMenu: () => true,
        customId: `${MENU_SELECT_PREFIX}7`,
        values: ['900000000000000020'],
        member,
        deferReply: vi.fn(() => Promise.resolve()),
        editReply,
        message: { components: [], edit: () => Promise.resolve() },
      }),
      ctx(pick),
    );
    expect(pick).toHaveBeenCalledWith(member, 7, '900000000000000020');
    expect(editReply).toHaveBeenCalledWith({ content: '🎨 You’re now Rose!', allowedMentions: { parse: [] } });
  });

  it('an unknown dropdown says it no longer works', async () => {
    const reply = vi.fn(() => Promise.resolve());
    await handleInteraction(base({ isStringSelectMenu: () => true, customId: 'old:thing', reply }), ctx());
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ content: 'This menu no longer works.' }));
  });

  it('"Stop these DMs" in a check-in DM opts them out, confirms and removes the button (works with no server, after restarts)', async () => {
    const setOptOut = vi.fn(() => Promise.resolve());
    const reply = vi.fn(() => Promise.resolve());
    const edit = vi.fn(() => Promise.resolve());
    const c = { ...ctx(), checkins: { setOptOut } } as unknown as AppContext;
    await handleInteraction(base({ isButton: () => true, customId: 'checkins:stop', guildId: null, guild: null, inCachedGuild: () => false, inGuild: () => false, reply, message: { edit } }), c);
    expect(setOptOut).toHaveBeenCalledWith('u1', true, 'button');
    expect(reply).toHaveBeenCalledWith({ content: 'Done! No more check-ins ♡ Turn them back on with /checkins on' });
    expect(edit).toHaveBeenCalledWith({ components: [] });
  });

  it("a blackjack button from someone else's hand: a private no, nothing changes", async () => {
    const reply = vi.fn(() => Promise.resolve());
    const blackjackAction = vi.fn(() => Promise.resolve({ ok: false, error: "This isn't your hand. Start your own with /blackjack." }));
    const c = { ...ctx(), economy: { blackjackAction } } as unknown as AppContext;
    await handleInteraction(base({ isButton: () => true, customId: 'bj:hit:7', reply }), c);
    expect(blackjackAction).toHaveBeenCalledWith(7, 'u1', 'hit');
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ content: "This isn't your hand. Start your own with /blackjack.", flags: 64 }));
  });

  it("someone else's energy drink button: a private no", async () => {
    const reply = vi.fn(() => Promise.resolve());
    const work = vi.fn();
    const c = { ...ctx(), economy: { work } } as unknown as AppContext;
    await handleInteraction(base({ isButton: () => true, customId: 'eco:energy:someone-else', reply }), c);
    expect(work).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ content: "That's not your energy drink ☕", flags: 64 }));
  });

  it("someone else's (public) shop or bag: a private no, nothing bought", async () => {
    const reply = vi.fn(() => Promise.resolve());
    const buyItem = vi.fn();
    const wearTitle = vi.fn();
    const c = { ...ctx(), economy: { buyItem, wearTitle } } as unknown as AppContext;
    await handleInteraction(base({ isButton: () => true, customId: 'shop:100000000000000099:buy:item:charm', reply }), c);
    await handleInteraction(base({ isStringSelectMenu: () => true, customId: 'inv:title:100000000000000099', values: ['king'], reply }), c);
    expect(buyItem).not.toHaveBeenCalled();
    expect(wearTitle).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledTimes(2);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ content: "That's someone else's ♡ open your own with /shop or /inventory.", flags: 64 }));
  });
});
