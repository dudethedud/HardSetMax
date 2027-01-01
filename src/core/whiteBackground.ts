// Removing an emoji's white background (docs/SPEC.md §15), on raw RGBA pixels.
// Only white that touches the edge of the picture is removed (a flood fill from the
// border), so white inside an outline, like a white cat's body, stays. Small gaps in
// the outline count as closed, so the fill doesn't leak inside through them. Edge
// pixels get their white taken out (colour to alpha) rather than leaving a pale rim.

/** How close to pure white a pixel must be to count as background (each of R, G, B). */
export const WHITE_MIN = 235;

/** The gap sizes tried: from 3 px up to about a sixteenth of the picture. */
export function gapRange(width: number, height: number): { min: number; max: number } {
  return { min: 3, max: Math.max(3, Math.round(Math.min(width, height) / 16)) };
}

/**
 * Picks how big a gap in an outline to treat as closed, per picture. Tries each size
 * from small to big and keeps the smallest one that no slightly bigger size (up to 3 px
 * more) beats by removing at least 10% less: removing much less means the smaller gap
 * was leaking into the drawing. Removing more with a bigger gap is never preferred.
 */
export function chooseGap(rgba: Uint8Array, width: number, height: number): number {
  const { min, max } = gapRange(width, height);
  const counts = new Map<number, number>();
  const cleared = (g: number) => {
    let n = counts.get(g);
    if (n === undefined) counts.set(g, (n = countOf(backgroundMask(rgba, width, height, g))));
    return n;
  };
  for (let gap = min; gap < max; gap++) {
    let beaten = false;
    for (let next = gap + 1; next <= Math.min(max, gap + 3) && !beaten; next++) beaten = cleared(next) < cleared(gap) * 0.9;
    if (!beaten) return gap;
  }
  return max;
}

function countOf(mask: Uint8Array): number {
  let n = 0;
  for (const v of mask) n += v;
  return n;
}

/** Clears the white background in place; returns how many pixels became transparent. */
export function removeWhiteBackground(rgba: Uint8Array, width: number, height: number, gap = chooseGap(rgba, width, height)): number {
  const total = width * height;
  const background = backgroundMask(rgba, width, height, gap);

  let cleared = 0;
  for (let p = 0; p < total; p++) {
    if (background[p]) {
      rgba[p * 4 + 3] = 0;
      cleared++;
    }
  }
  if (cleared === 0) return 0;
  // Edge pixels right next to the removed background are partly white (anti-aliasing):
  // take the white out of them ("colour to alpha"), so a pale grey edge pixel becomes a
  // slightly see-through dark one instead of a pale rim on dark mode.
  for (let p = 0; p < total; p++) {
    if (background[p]) continue;
    const x = p % width;
    const touches = (x > 0 && background[p - 1]) || (x < width - 1 && background[p + 1]) || (p >= width && background[p - width]) || (p < total - width && background[p + width]);
    if (touches) unmixWhite(rgba, p);
  }
  return cleared;
}

/** Removes white from one pixel: the least opaque colour that, over white, looks the same. */
export function unmixWhite(rgba: Uint8Array, p: number): void {
  const i = p * 4;
  const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!, a = rgba[i + 3]!;
  const opacity = (255 - Math.min(r, g, b)) / 255;
  if (opacity >= 1) return;
  if (opacity <= 0) {
    rgba[i + 3] = 0;
    return;
  }
  const unmix = (c: number) => Math.max(0, Math.min(255, Math.round((c - 255 * (1 - opacity)) / opacity)));
  rgba[i] = unmix(r);
  rgba[i + 1] = unmix(g);
  rgba[i + 2] = unmix(b);
  rgba[i + 3] = Math.round(a * opacity);
}

/** Which pixels are background (1) for a given gap size; doesn't change the picture. */
export function backgroundMask(rgba: Uint8Array, width: number, height: number, gap: number): Uint8Array {
  const total = width * height;
  if (rgba.length < total * 4) throw new Error('pixel data too short');
  const isWhite = (p: number) => rgba[p * 4 + 3]! > 0 && rgba[p * 4]! >= WHITE_MIN && rgba[p * 4 + 1]! >= WHITE_MIN && rgba[p * 4 + 2]! >= WHITE_MIN;
  const isInk = (p: number) => rgba[p * 4 + 3]! > 0 && !isWhite(p);

  // 1. Pixels near the drawing's lines block the fill, so it can't slip through small gaps.
  const near = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    if (!isInk(p)) continue;
    const x = p % width;
    const y = (p - x) / width;
    for (let dy = -gap; dy <= gap; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= height) continue;
      for (let dx = -gap; dx <= gap; dx++) {
        const xx = x + dx;
        if (xx >= 0 && xx < width) near[yy * width + xx] = 1;
      }
    }
  }

  // 2. Fill the white from the picture's edges, staying away from the lines.
  const background = new Uint8Array(total);
  let frontier: number[] = [];
  const push = (p: number, ignoreNear: boolean) => {
    if (!background[p] && isWhite(p) && (ignoreNear || !near[p])) {
      background[p] = 1;
      frontier.push(p);
    }
  };
  const neighbours = (p: number, visit: (q: number) => void) => {
    const x = p % width;
    if (x > 0) visit(p - 1);
    if (x < width - 1) visit(p + 1);
    if (p >= width) visit(p - width);
    if (p < total - width) visit(p + width);
  };
  for (let x = 0; x < width; x++) {
    push(x, false);
    push((height - 1) * width + x, false);
  }
  for (let y = 0; y < height; y++) {
    push(y * width, false);
    push(y * width + width - 1, false);
  }
  while (frontier.length) {
    const p = frontier.pop()!;
    neighbours(p, (q) => push(q, false));
  }

  // 3. Grow back up to the lines (only as far as the gap size, so it can't get inside).
  frontier = [];
  for (let p = 0; p < total; p++) if (background[p]) frontier.push(p);
  for (let step = 0; step <= gap && frontier.length; step++) {
    const current = frontier;
    frontier = [];
    for (const p of current) neighbours(p, (q) => push(q, true));
  }

  // 4. White left in tight corners outside the drawing: an area touching the background
  //    whose every pixel is close to a line is a leftover, not part of the drawing (a
  //    real white body always has pixels further from its outline).
  const seen = new Uint8Array(total);
  for (let start = 0; start < total; start++) {
    if (seen[start] || background[start] || !isWhite(start)) continue;
    const area: number[] = [start];
    seen[start] = 1;
    let touchesBackground = false;
    let farFromLines = false;
    for (let k = 0; k < area.length; k++) {
      const p = area[k]!;
      if (!near[p]) farFromLines = true;
      neighbours(p, (q) => {
        if (background[q]) touchesBackground = true;
        else if (!seen[q] && isWhite(q)) {
          seen[q] = 1;
          area.push(q);
        }
      });
    }
    if (touchesBackground && !farFromLines) for (const p of area) background[p] = 1;
  }

  return background;
}
