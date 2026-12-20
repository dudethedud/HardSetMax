// Needs a real Postgres with migrations applied: set TEST_DATABASE_URL to run.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pino } from 'pino';
import type { Message } from 'discord.js';
import { createDb, type Db } from '../db/prisma.js';
import { FakeBanService, MAX_FAKE_BAN_BANNERS } from './fakeBan.js';

const url = process.env['TEST_DATABASE_URL'];
const GUILD = '900000000000000001';
const gif = (tag: number) => ({ name: 'banner.gif', data: Buffer.from([0x47, 0x49, 0x46, 0x38, tag]) });

describe.skipIf(!url)('fake ban banners', () => {
  const db: Db = createDb({ connectionString: url }, 3);
  const log = pino({ level: 'silent' });
  beforeEach(async () => {
    await db.fakeBanBanner.deleteMany();
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it('adds, counts, clears, and stops at the limit', async () => {
    const s = new FakeBanService(db, GUILD, log);
    expect(await s.randomBanner()).toBeNull();
    for (let i = 0; i < MAX_FAKE_BAN_BANNERS; i++) expect(await s.addBanner(gif(i))).toMatch(/^✅/);
    expect(await s.addBanner(gif(99))).toMatch(/^❌/);
    expect(await s.bannerCount()).toBe(MAX_FAKE_BAN_BANNERS);
    expect(await s.clearBanners()).toBe(MAX_FAKE_BAN_BANNERS);
    expect(await s.bannerCount()).toBe(0);
  });

  it('picks between the banners at random (Joker or Harley)', async () => {
    let r = 0;
    const s = new FakeBanService(db, GUILD, log, () => r);
    await s.addBanner(gif(1));
    await s.addBanner(gif(2));
    r = 0;
    expect((await s.randomBanner())!.data[4]).toBe(1);
    r = 0.99;
    expect((await s.randomBanner())!.data[4]).toBe(2);
  });

  it('sends the picked GIF on top of the ban', async () => {
    const s = new FakeBanService(db, GUILD, log, () => 0);
    await s.addBanner(gif(7));
    const sent: { files: { attachment: Buffer; name: string }[]; components: { toJSON(): unknown }[] }[] = [];
    const message = {
      content: '.ban <@500000000000000002>',
      author: { id: '500000000000000001', bot: false },
      webhookId: null,
      guildId: GUILD,
      inGuild: () => true,
      guild: { ownerId: '500000000000000001' },
      member: { permissions: { has: () => true } },
      mentions: { repliedUser: null },
      client: { users: { fetch: (id: string) => Promise.resolve({ id, displayName: 'bestie', displayAvatarURL: () => 'https://cdn.example/a.png' }) } },
      delete: vi.fn(() => Promise.resolve()),
      channel: { send: vi.fn((m: (typeof sent)[number]) => (sent.push(m), Promise.resolve())) },
    } as unknown as Message;
    expect(await s.handle(message)).toBe(true);
    expect(sent[0]!.files[0]!.attachment[4]).toBe(7);
    expect(sent[0]!.components[0]!.toJSON()).toEqual({ type: 12, items: [{ media: { url: 'attachment://banner.gif' } }] });
  });
});
