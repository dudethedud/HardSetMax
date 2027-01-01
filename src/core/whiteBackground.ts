// Removing an emoji's white background (docs/SPEC.md §15), on raw RGBA pixels.
// Only white that touches the edge of the picture is removed (a flood fill from the
// border), so white inside an outline, like a white cat's body, stays. Small gaps in
// the outline count as closed, so the fill doesn't leak inside through them. The light
// pixels along the cut are faded rather than left as a white halo.

/** How close to pure white a pixel must be to count as background (each of R, G, B). */
export const WHITE_MIN = 235;
/** Edge pixels at least this light are faded in proportion to how light they are. */
const FRINGE_MIN = 180;

/** Gaps in an outline up to about twice this many pixels wide count as closed. */
export function gapSize(width: number, height: number): number {
  return Math.max(2, Math.round(Math.min(width, height) / 48));
}

/** Clears the white background in place; returns how many pixels became transparent. */
export function removeWhiteBackground(rgba: Uint8Array, width: number, height: number): number {
  const total = width * height;
  if (rgba.length < total * 4) throw new Error('pixel data too short');
  const isWhite = (p: number) => rgba[p * 4 + 3]! > 0 && rgba[p * 4]! >= WHITE_MIN && rgba[p * 4 + 1]! >= WHITE_MIN && rgba[p * 4 + 2]! >= WHITE_MIN;
  const isInk = (p: number) => rgba[p * 4 + 3]! > 0 && !isWhite(p);
  const gap = gapSize(width, height);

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

  let cleared = 0;
  for (let p = 0; p < total; p++) {
    if (background[p]) {
      rgba[p * 4 + 3] = 0;
      cleared++;
    }
  }
  if (cleared === 0) return 0;
  // Fade light pixels right next to the removed background (anti-aliased edges).
  for (let p = 0; p < total; p++) {
    if (background[p]) continue;
    const x = p % width;
    const touches = (x > 0 && background[p - 1]) || (x < width - 1 && background[p + 1]) || (p >= width && background[p - width]) || (p < total - width && background[p + width]);
    if (!touches) continue;
    const light = Math.min(rgba[p * 4]!, rgba[p * 4 + 1]!, rgba[p * 4 + 2]!);
    if (light < FRINGE_MIN) continue;
    const keep = (255 - light) / (255 - FRINGE_MIN);
    rgba[p * 4 + 3] = Math.round(rgba[p * 4 + 3]! * keep);
  }
  return cleared;
}
