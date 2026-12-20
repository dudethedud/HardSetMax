import { describe, expect, it, vi } from 'vitest';
import pino from 'pino';
import type { Message } from 'discord.js';
import { FakeBanService } from './fakeBan.js';

const GUILD = '900000000000000001';
const ADMIN = '500000000000000001';
const TARGET = '500000000000000002';

function fakeMessage(content: string, { admin = true, guildId = GUILD, replyTo = null as string | null } = {}) {
  const ban = vi.fn();
  const sent: unknown[] = [];
  const message = {
    content,
    author: { id: ADMIN, bot: false },
    webhookId: null,
    guildId,
    inGuild: () => true,
    guild: { ownerId: '1', members: { ban } },
    member: { permissions: { has: () => admin } },
    mentions: { repliedUser: replyTo ? { id: replyTo } : null },
    client: { users: { cache: new Map(), fetch: (id: string) => Promise.resolve({ id, displayName: 'bestie', displayAvatarURL: () => 'https://cdn.example/a.png' }) } },
    delete: vi.fn(() => Promise.resolve()),
    channel: { send: vi.fn((m: unknown): Promise<void> => (sent.push(m), Promise.resolve())) },
  };
  return { message: message as unknown as Message, raw: message, sent, ban };
}

const log = pino({ level: 'silent' });
const handleFakeBan = (message: Message, guildId: string, _log: unknown, random: () => number = Math.random) => new FakeBanService(guildId, log, random).handle(message);

describe('fake .ban', () => {
  it('admins get a real-looking ban panel; nobody is banned', async () => {
    const t = fakeMessage(`.ban <@${TARGET}> too fluffy`);
    expect(await handleFakeBan(t.message, GUILD, log, () => 0)).toBe(true);
    expect(t.raw.delete).toHaveBeenCalled();
    expect(t.sent).toHaveLength(1);
    const json = JSON.stringify(t.sent[0]);
    expect(json).toContain('bestie has been banned');
    expect(json).toContain('too fluffy');
    expect(json).toContain('fakeban:appeal');
    expect(json).toContain('"type":24');
    expect(json).toContain('More information');
    // A random GIF on top, straight from its link: nothing uploaded.
    expect(json).toContain('{"type":12,"items":[{"media":{"url":"https://i.yourimageshare.com/D6uDxocr5O.gif"}}]}');
    expect((t.sent[0] as { files?: unknown }).files).toBeUndefined();
    expect(t.ban).not.toHaveBeenCalled();
  });

  it('sends the ban without the dropdown if Discord refuses it', async () => {
    const t = fakeMessage(`.ban <@${TARGET}>`);
    t.raw.channel.send.mockImplementationOnce(() => Promise.reject(new Error('Invalid Form Body')));
    expect(await handleFakeBan(t.message, GUILD, log, () => 0)).toBe(true);
    expect(t.sent).toHaveLength(1);
    const json = JSON.stringify(t.sent[0]);
    expect(json).toContain('has been banned');
    expect(json).not.toContain('More information');
  });

  it('works as a reply with a made-up reason', async () => {
    const t = fakeMessage('.ban', { replyTo: TARGET });
    expect(await handleFakeBan(t.message, GUILD, log, () => 0)).toBe(true);
    expect(JSON.stringify(t.sent[0])).toContain('skill issue');
  });

  it('members, other servers, and a .ban with no target do nothing', async () => {
    for (const t of [fakeMessage(`.ban <@${TARGET}>`, { admin: false }), fakeMessage(`.ban <@${TARGET}>`, { guildId: '9' }), fakeMessage('.ban'), fakeMessage('hello')]) {
      expect(await handleFakeBan(t.message, GUILD, log)).toBe(false);
      expect(t.raw.delete).not.toHaveBeenCalled();
      expect(t.sent).toHaveLength(0);
    }
  });
});
