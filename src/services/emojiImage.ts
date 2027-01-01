// Decodes an emoji image, removes its white background (core/whiteBackground.ts) and
// saves it again: PNG and JPG as a PNG, GIFs as a GIF (every frame cleaned). WebP is
// left as it is.
import jpeg from 'jpeg-js';
import { GifReader, GifWriter } from 'omggif';
import { PNG } from 'pngjs';
import { imageExtension } from '../core/banner.js';
import { EMOJI_MAX_BYTES } from '../core/emojiNames.js';
import { chooseGap, removeWhiteBackground } from '../core/whiteBackground.js';

/** Bigger pictures are refused before decoding (Discord shows emojis at 128 px anyway). */
const MAX_SIDE = 2048;
/** GIFs: at most this many pixels across all frames (keeps the work small on the host). */
const MAX_GIF_PIXELS = 40_000_000;
const MAX_GIF_SIDE = 512;

export type ClearWhiteResult = { data: Buffer; note: null } | { data: Buffer; note: string };

/** Returns the cleaned PNG, or the original with a note saying why it wasn't changed. */
export function clearWhiteBackground(data: Buffer): ClearWhiteResult {
  const ext = imageExtension(data);
  if (ext === 'gif') return clearGif(data);
  if (ext !== 'png' && ext !== 'jpg') return { data, note: 'background kept: WebP can’t be cleaned' };
  try {
    let width: number;
    let height: number;
    let pixels: Uint8Array;
    if (ext === 'png') {
      // Width and height are in the PNG header: check them before decoding.
      if (data.readUInt32BE(16) > MAX_SIDE || data.readUInt32BE(20) > MAX_SIDE) return { data, note: 'background kept: picture too large' };
      const png = PNG.sync.read(data);
      ({ width, height } = png);
      pixels = png.data;
    } else {
      const img = jpeg.decode(data, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 4, maxMemoryUsageInMB: 64 });
      ({ width, height } = img);
      pixels = img.data;
    }
    if (removeWhiteBackground(pixels, width, height) === 0) return { data, note: 'no white background found' };
    const png = new PNG({ width, height });
    png.data = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
    const out = PNG.sync.write(png, { colorType: 6 });
    if (out.length > EMOJI_MAX_BYTES) return { data, note: 'background kept: the cleaned image would be over 256 KB' };
    return { data: out, note: null };
  } catch {
    return { data, note: 'background kept: couldn’t read the image' };
  }
}

/** Rebuilds every frame (honouring each frame's disposal), cleans it, and writes a new GIF. */
function clearGif(data: Buffer): ClearWhiteResult {
  try {
    const reader = new GifReader(data);
    const { width, height } = reader;
    const frames = reader.numFrames();
    if (width > MAX_GIF_SIDE || height > MAX_GIF_SIDE || width * height * frames > MAX_GIF_PIXELS) return { data, note: 'background kept: GIF too large to clean' };
    const size = width * height * 4;
    const canvas = new Uint8Array(size);
    let saved: Uint8Array | null = null;
    const out = Buffer.alloc(frames * (width * height * 2 + 1024) + 4096);
    const loop = reader.loopCount();
    const writer = new GifWriter(out, width, height, loop === null ? {} : { loop });
    let cleared = 0;
    let gap: number | null = null;
    for (let f = 0; f < frames; f++) {
      const info = reader.frameInfo(f);
      if (info.disposal === 3) saved = canvas.slice();
      reader.decodeAndBlitFrameRGBA(f, canvas);
      const frame = canvas.slice();
      // The gap size is chosen on the first frame and kept, so frames don't flicker.
      gap ??= chooseGap(frame, width, height);
      cleared += removeWhiteBackground(frame, width, height, gap);
      const { indexed, palette } = toIndexed(frame);
      writer.addFrame(0, 0, width, height, indexed, { palette, delay: info.delay, disposal: 2, transparent: 0 });
      // Prepare the canvas for the next frame, as the original GIF would.
      if (info.disposal === 2) {
        for (let y = info.y; y < info.y + info.height; y++) canvas.fill(0, (y * width + info.x) * 4, (y * width + info.x + info.width) * 4);
      } else if (info.disposal === 3 && saved) {
        canvas.set(saved);
      }
    }
    if (cleared === 0) return { data, note: 'no white background found' };
    const result = out.subarray(0, writer.end());
    if (result.length > EMOJI_MAX_BYTES) return { data, note: 'background kept: the cleaned GIF would be over 256 KB' };
    return { data: Buffer.from(result), note: null };
  } catch {
    return { data, note: 'background kept: couldn’t read the GIF' };
  }
}

/**
 * RGBA → palette indexes for one GIF frame. Index 0 is transparent (GIFs have no partly
 * see-through pixels, so under half opacity counts as clear). If a frame has more than
 * 255 colours, colours are rounded until they fit.
 */
function toIndexed(rgba: Uint8Array): { indexed: number[]; palette: number[] } {
  const pixels = rgba.length / 4;
  for (let drop = 0; drop <= 4; drop++) {
    const mask = (0xff << drop) & 0xff;
    const colours = new Map<number, number>();
    const indexed = new Array<number>(pixels);
    let fits = true;
    for (let p = 0; p < pixels; p++) {
      if (rgba[p * 4 + 3]! < 128) {
        indexed[p] = 0;
        continue;
      }
      const c = ((rgba[p * 4]! & mask) << 16) | ((rgba[p * 4 + 1]! & mask) << 8) | (rgba[p * 4 + 2]! & mask);
      let index = colours.get(c);
      if (index === undefined) {
        if (colours.size >= 255) {
          fits = false;
          break;
        }
        index = colours.size + 1;
        colours.set(c, index);
      }
      indexed[p] = index;
    }
    if (!fits) continue;
    let length = 2;
    while (length < colours.size + 1) length *= 2;
    const palette = new Array<number>(length).fill(0);
    for (const [c, i] of colours) palette[i] = c;
    return { indexed, palette };
  }
  throw new Error('too many colours');
}
