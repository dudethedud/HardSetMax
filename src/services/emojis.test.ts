import { describe, expect, it } from 'vitest';
import { Collection, type Client } from 'discord.js';
import pino from 'pino';
import { PNG } from 'pngjs';
import { EmojiService, type EmojiReply, type EmojiSource } from './emojis.js';

const TINY_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function setup(opts: { canAdd?: boolean; existing?: { name: string; animated?: boolean }[]; tier?: number; failCreate?: (name: string) => Error | null; image?: Buffer } = {}) {
  const emojis = new Collection<string, { name: string; animated: boolean }>();
  (opts.existing ?? []).forEach((e, i) => emojis.set(String(i), { name: e.name, animated: e.animated ?? false }));
  const created: string[] = [];
  const uploads: Buffer[] = [];
  const guild = {
    premiumTier: opts.tier ?? 3,
    members: { me: { permissions: { has: () => opts.canAdd ?? true } } },
    emojis: {
      fetch: () => Promise.resolve(emojis),
      create: ({ name, attachment }: { name: string; attachment: Buffer }) => {
        const err = opts.failCreate?.(name);
        if (err) return Promise.reject(err);
        created.push(name);
        uploads.push(attachment);
        emojis.set(`new${created.length}`, { name, animated: false });
        return Promise.resolve({ toString: () => `<:${name}:1>` });
      },
    },
  };
  const client = { guilds: { fetch: () => Promise.resolve(guild) } } as unknown as Client;
  let now = 1_000;
  const fetchImpl = (() => Promise.resolve(new Response(opts.image ?? TINY_PNG))) as typeof fetch;
  const service = new EmojiService(client, 'g', pino({ level: 'silent' }), () => now, fetchImpl);
  return { service, created, uploads, advance: (ms: number) => (now += ms) };
}

const upload = (label: string, extra: Partial<EmojiSource> = {}): EmojiSource => ({
  label,
  url: `https://cdn.discordapp.com/attachments/1/2/${label}`,
  size: 10_000,
  contentType: 'image/png',
  animated: false,
  ...extra,
});

const tokenOf = (reply: EmojiReply) => reply.components[0]!.components.map((c) => (c.toJSON() as { custom_id: string }).custom_id);

describe('EmojiService', () => {
  it('names from file names with group prefixes, unique against the server, and adds nothing yet', async () => {
    const { service, created } = setup({ existing: [{ name: 'heart_mint' }] });
    const reply = await service.preview('u1', [upload('Mint Heart.png'), upload('boykisser-wave.png'), upload('Mint Heart.png')]);
    expect(reply.content).toContain('`heart_mint_2` ← Mint Heart.png');
    expect(reply.content).toContain('`bk_wave` ← boykisser-wave.png');
    expect(reply.content).toContain('`heart_mint_3` ← Mint Heart.png');
    expect(created).toEqual([]);
  });

  it('skips files that are too big, not images, or not on Discord, and respects free slots', async () => {
    const { service } = setup({ tier: 0, existing: Array.from({ length: 49 }, (_, i) => ({ name: `e${i}` })) });
    const reply = await service.preview('u1', [
      upload('big.png', { size: 300 * 1024 }),
      upload('doc.pdf', { contentType: 'application/pdf' }),
      upload('x.png', { url: 'https://example.com/x.png' }),
      upload('one.png'),
      upload('two.png'),
    ]);
    expect(reply.content).toContain('big.png: 300 KB');
    expect(reply.content).toContain('doc.pdf: not a PNG');
    expect(reply.content).toContain('x.png: not uploaded to Discord');
    expect(reply.content).toContain('`one` ← one.png');
    expect(reply.content).toContain('two.png: no free still emoji slots');
  });

  it('needs the Create Expressions permission', async () => {
    const { service } = setup({ canAdd: false });
    expect((await service.preview('u1', [upload('a.png')])).content).toContain('Create Expressions');
  });

  it('Add all adds each one; only the same admin can press; a preview is used once', async () => {
    const { service, created } = setup();
    const [add] = tokenOf(await service.preview('u1', [upload('snowman.png'), upload('wave.png')]));
    expect(await service.press(add!, 'u2', async () => {})).toContain('Only the admin who ran');
    const steps: string[] = [];
    const done = await service.press(add!, 'u1', (t) => (steps.push(t), Promise.resolve()));
    expect(created).toEqual(['xmas_snowman', 'wave']);
    expect(done).toContain('Added 2 of 2');
    expect(steps).toHaveLength(2);
    expect(await service.press(add!, 'u1', async () => {})).toContain('expired');
    expect(created).toHaveLength(2);
  });

  it('Cancel adds nothing; previews expire', async () => {
    const { service, created, advance } = setup();
    const [, cancel] = tokenOf(await service.preview('u1', [upload('a1.png')]));
    expect(await service.press(cancel!, 'u1', async () => {})).toContain('Nothing was added');
    const [add] = tokenOf(await service.preview('u1', [upload('a2.png')]));
    advance(15 * 60_000);
    expect(await service.press(add!, 'u1', async () => {})).toContain('expired');
    expect(created).toEqual([]);
  });

  it('reports a refused emoji and keeps going', async () => {
    const { service, created } = setup({ failCreate: (n) => (n === 'bad' ? new Error('nope') : null) });
    const [add] = tokenOf(await service.preview('u1', [upload('bad.png'), upload('good.png')]));
    const done = await service.press(add!, 'u1', async () => {});
    expect(created).toEqual(['good']);
    expect(done).toContain('Added 1 of 2');
    expect(done).toContain('`bad`: Discord refused it');
  });

  it('remove-white sends a PNG with the white background cleared', async () => {
    const png = new PNG({ width: 64, height: 64 });
    png.data.fill(255);
    for (let y = 24; y < 40; y++) for (let x = 24; x < 40; x++) png.data.set([0, 0, 0, 255], (y * 64 + x) * 4);
    const { service, uploads } = setup({ image: PNG.sync.write(png) });
    const reply = await service.preview('u1', [upload('dot.png')], { clearWhite: true });
    expect(reply.content).toContain('White backgrounds will be removed');
    const [add] = tokenOf(reply);
    const done = await service.press(add!, 'u1', () => Promise.resolve());
    expect(done).toContain('Added 1 of 1');
    const sent = PNG.sync.read(uploads[0]!);
    expect(sent.data[3]).toBe(0); // corner is now clear
    expect(sent.data[(32 * 64 + 32) * 4 + 3]).toBe(255); // the drawing stays
  });

  it('remove-white cleans every frame of a GIF', async () => {
    const { GifWriter, GifReader } = await import('omggif');
    const buf = Buffer.alloc(20_000);
    const writer = new GifWriter(buf, 64, 64, { loop: 0 });
    for (let f = 0; f < 2; f++) {
      const px = new Array<number>(64 * 64).fill(0); // palette 0 = white
      for (let y = 24; y < 40; y++) for (let x = 24 + f * 4; x < 40 + f * 4; x++) px[y * 64 + x] = 1; // black square, moving
      writer.addFrame(0, 0, 64, 64, px, { palette: [0xffffff, 0x000000], delay: 10 });
    }
    const gif = buf.subarray(0, writer.end());
    const { service, uploads } = setup({ image: Buffer.from(gif) });
    const [add] = tokenOf(await service.preview('u1', [upload('wave.gif', { contentType: 'image/gif', animated: true })], { clearWhite: true }));
    expect(await service.press(add!, 'u1', () => Promise.resolve())).toContain('Added 1 of 1');
    const out = new GifReader(uploads[0]!);
    expect(out.numFrames()).toBe(2);
    for (let f = 0; f < 2; f++) {
      const rgba = new Uint8Array(64 * 64 * 4);
      out.decodeAndBlitFrameRGBA(f, rgba);
      expect(rgba[3]).toBe(0); // corner clear
      expect(rgba[(32 * 64 + 32) * 4 + 3]).toBe(255); // square kept
    }
  });
});
