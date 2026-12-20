// The fake `.ban` (a prank for admins): it looks like a real ban but does nothing.
// Pure rules here: reading the command and picking the trolly bits.

export interface FakeBanCommand {
  /** User ID from a mention or a raw ID; null when none was given (a reply's author may be used). */
  targetId: string | null;
  /** What the admin typed after the target, if anything. */
  reason: string | null;
}

/** `.ban @user reason`, `.ban 123… reason`, or `.ban` (as a reply). Anything else: null. */
export function parseFakeBan(content: string): FakeBanCommand | null {
  const m = /^\.ban(?:\s+([\s\S]*))?$/i.exec(content.trim());
  if (!m) return null;
  const rest = (m[1] ?? '').trim();
  const target = /^(?:<@!?(\d{17,20})>|(\d{17,20}))(?:\s+|$)/.exec(rest);
  const reason = (target ? rest.slice(target[0].length) : rest).trim();
  return { targetId: target ? (target[1] ?? target[2]!) : null, reason: reason ? reason.slice(0, 300) : null };
}

/** Reasons Carter makes up when the admin doesn't give one. */
export const TROLL_REASONS = [
  'skill issue',
  'failed the vibe check',
  'was too powerful to be left alive',
  'touch grass speedrun any%',
  'being suspiciously silly',
  'aura debt',
  'said "ratio" unironically',
  'too fluffy for this server',
] as const;

/** Little extra lines under the ban. */
export const TROLL_QUIPS = [
  'they will not be missed',
  'pack ur bags bestie',
  'the council has spoken',
  'gone. reduced to atoms',
  'press f to pay respects',
  'it was nice knowing u (it wasn\'t)',
] as const;

export const APPEAL_REPLIES = [
  '📨 appeal received… and **denied** 💀',
  '📨 appeal sent straight to the shredder 🗑️',
  '📨 the mods read it and laughed. denied',
  '📨 appeal denied. reason: no',
] as const;

export function pick<T>(list: readonly T[], random: () => number = Math.random): T {
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
}

/** A believable case number. */
export function caseNumber(random: () => number = Math.random): number {
  return 1000 + Math.floor(random() * 9000);
}
