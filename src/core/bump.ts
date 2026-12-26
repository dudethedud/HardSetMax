// Bump reminders for DISBOARD (docs/SPEC.md §14). Pure rules: no Discord or DB.

/** DISBOARD's bot user, and its /bump command (for a clickable </bump:id> mention). */
export const DISBOARD_BOT_ID = '302050872383242240';
export const DISBOARD_BUMP_COMMAND_ID = '947088344167366698';
/** A normal DISBOARD bump is every 2 hours: the fallback when no time can be read. */
export const NORMAL_BUMP_MS = 2 * 60 * 60 * 1000;
/** A DISBOARD Pro quick (accelerated) bump is every 30 minutes. */
export const QUICK_BUMP_MS = 30 * 60 * 1000;

/**
 * Someone tapped "I bumped" (DISBOARD sometimes only answers privately, so Carter can't
 * see the bump): next reminder in 30 minutes, or 2 hours once no quick bumps are known
 * to be left.
 */
export function nextAfterButton(quickLeft: number | null, now: number): { at: number; quick: boolean } {
  return quickLeft === 0 ? { at: now + NORMAL_BUMP_MS, quick: false } : { at: now + QUICK_BUMP_MS, quick: true };
}

export interface BumpInfo {
  /** When a DISBOARD Pro accelerated (quick) bump opens, if the message says. */
  quickAt: number | null;
  /** When a normal bump opens, if the message says. */
  normalAt: number | null;
  /** Quick bumps left, from "(7 of 12 left)", if the message says. */
  quickLeft: number | null;
  quickTotal: number | null;
}

/** DISBOARD's success embed starts "Bump done!". "Please wait" replies are ephemeral, so never seen. */
export function isBumpDone(title: string | null | undefined, description: string | null | undefined): boolean {
  return /bump done/i.test(`${title ?? ''} ${description ?? ''}`);
}

const TIMESTAMP = /<t:(\d{9,12})(?::[tTdDfFR])?>/;

/** The first Discord timestamp after `marker` (case-insensitive), in ms. */
function timestampAfter(text: string, marker: RegExp): number | null {
  const m = marker.exec(text);
  if (!m) return null;
  const t = TIMESTAMP.exec(text.slice(m.index + m[0].length));
  return t ? Number(t[1]) * 1000 : null;
}

/**
 * Reads DISBOARD's "Bump done!" text, e.g.
 * "⚡ Bumped early with DISBOARD Pro! Used 1 accelerated bump (7 of 12 left).
 *  Reminder set for <t:…:F> (<t:…:R>), when a DISBOARD Pro accelerated bump becomes available.
 *  A normal bump is possible <t:…:R>."
 */
export function parseBump(text: string): BumpInfo {
  const left = /\((\d+)\s+of\s+(\d+)\s+left\)/i.exec(text);
  // "Reminder set for <t>" is a quick bump only when DISBOARD says so ("…accelerated bump
  // becomes available"). With every quick bump used it's just the normal 2-hour time.
  const reminderAt = timestampAfter(text, /reminder set for/i);
  const accelerated = /accelerated bump becomes available/i.test(text);
  return {
    quickAt: accelerated ? reminderAt : null,
    normalAt: timestampAfter(text, /normal bump is possible/i) ?? (accelerated ? null : reminderAt),
    quickLeft: left ? Number(left[1]) : null,
    quickTotal: left ? Number(left[2]) : null,
  };
}

export interface NextBump {
  at: number;
  quick: boolean;
  /** No time could be read: reminding after the normal 2 hours. */
  fallback: boolean;
}

/** When to remind: the earliest bump DISBOARD says is coming, else 2 hours after this bump. */
export function nextBump(info: BumpInfo, bumpedAt: number): NextBump {
  const quick = info.quickAt !== null && info.quickAt > bumpedAt && info.quickLeft !== 0 ? info.quickAt : null;
  const normal = info.normalAt !== null && info.normalAt > bumpedAt ? info.normalAt : null;
  if (quick !== null && (normal === null || quick <= normal)) return { at: quick, quick: true, fallback: false };
  if (normal !== null) return { at: normal, quick: false, fallback: false };
  return { at: bumpedAt + NORMAL_BUMP_MS, quick: false, fallback: true };
}
