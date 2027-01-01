import { describe, expect, it } from 'vitest';
import { chooseGap, gapRange, removeWhiteBackground } from './whiteBackground.js';

type RGBA = [number, number, number, number];
const WHITE: RGBA = [255, 255, 255, 255];
const BLACK: RGBA = [0, 0, 0, 255];

/** A 96×96 white picture with a black square outline from 30 to 66, 2 px thick. */
function outlined(opts: { gapPx?: number; fill?: RGBA } = {}) {
  const size = 96;
  const rgba = new Uint8Array(size * size * 4);
  const set = (x: number, y: number, c: RGBA) => rgba.set(c, (y * size + x) * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) set(x, y, opts.fill ?? WHITE);
  for (let i = 30; i <= 66; i++) {
    for (let t = 0; t < 2; t++) {
      set(i, 30 + t, BLACK);
      set(i, 65 + t, BLACK);
      set(30 + t, i, BLACK);
      set(65 + t, i, BLACK);
    }
  }
  // Open a gap in the top edge.
  for (let x = 46; x < 46 + (opts.gapPx ?? 0); x++) for (let t = 0; t < 2; t++) set(x, 30 + t, WHITE);
  const alpha = (x: number, y: number) => rgba[(y * size + x) * 4 + 3];
  return { rgba, size, set, alpha };
}

describe('removeWhiteBackground', () => {
  it('clears white outside the outline and keeps white inside', () => {
    const img = outlined();
    expect(removeWhiteBackground(img.rgba, img.size, img.size)).toBeGreaterThan(0);
    expect(img.alpha(0, 0)).toBe(0);
    expect(img.alpha(28, 48)).toBe(0); // right up to the outline
    expect(img.alpha(48, 48)).toBe(255); // inside
    expect(img.alpha(30, 48)).toBe(255); // the outline
  });

  it('does not leak inside through a small gap in the outline', () => {
    expect(gapRange(96, 96)).toEqual({ min: 3, max: 6 });
    const img = outlined({ gapPx: 9 });
    expect(chooseGap(img.rgba, img.size, img.size)).toBeGreaterThanOrEqual(5);
    removeWhiteBackground(img.rgba, img.size, img.size);
    expect(img.alpha(0, 0)).toBe(0);
    expect(img.alpha(48, 48)).toBe(255);
    expect(img.alpha(48, 40)).toBe(255);
  });

  it('fades light pixels along the cut instead of leaving a halo', () => {
    const img = outlined();
    img.set(29, 48, [217, 217, 217, 255]); // anti-aliased edge just outside the outline
    removeWhiteBackground(img.rgba, img.size, img.size);
    expect(img.alpha(29, 48)).toBeGreaterThan(0);
    expect(img.alpha(29, 48)).toBeLessThan(255);
  });

  it('changes nothing without a white background', () => {
    const img = outlined({ fill: [40, 120, 200, 255] });
    expect(removeWhiteBackground(img.rgba, img.size, img.size)).toBe(0);
    expect(img.alpha(0, 0)).toBe(255);
  });

  it('keeps the smallest gap when a bigger one changes nothing', () => {
    const img = outlined();
    expect(chooseGap(img.rgba, img.size, img.size)).toBe(3);
  });

  it('takes the white out of anti-aliased edge pixels', async () => {
    const { unmixWhite } = await import('./whiteBackground.js');
    const px = new Uint8Array([217, 217, 217, 255]);
    unmixWhite(px, 0);
    expect([...px]).toEqual([0, 0, 0, 38]);
  });
});
