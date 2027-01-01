// Decodes an emoji image, removes its white background (core/whiteBackground.ts) and
// saves it as a PNG. Only still PNG and JPG images: GIFs and WebP are left as they are.
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { imageExtension } from '../core/banner.js';
import { EMOJI_MAX_BYTES } from '../core/emojiNames.js';
import { removeWhiteBackground } from '../core/whiteBackground.js';

/** Bigger pictures are refused before decoding (Discord shows emojis at 128 px anyway). */
const MAX_SIDE = 2048;

export type ClearWhiteResult = { data: Buffer; note: null } | { data: Buffer; note: string };

/** Returns the cleaned PNG, or the original with a note saying why it wasn't changed. */
export function clearWhiteBackground(data: Buffer): ClearWhiteResult {
  const ext = imageExtension(data);
  if (ext !== 'png' && ext !== 'jpg') return { data, note: 'background kept: only PNG and JPG can be cleaned' };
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
