// Staff colour roles (docs/SPEC.md §13), pure rules: each staff member makes one
// personal role (name, a one- or two-colour gradient, an icon) that sits right below
// the staff role, and it's deleted when they stop being staff.

/** How long someone can be without the staff role before their own role is deleted (a quick re-role doesn't cost it). */
export const STAFF_GRACE_MS = 10 * 60 * 1000;

/** Discord's limit for a role icon image. */
export const ROLE_ICON_MAX_BYTES = 256 * 1024;

/** `#ff77aa`, `ff77aa` or `#f7a` → 0xff77aa; anything else → null. */
export function parseHexColour(input: string): number | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.trim());
  if (!m) return null;
  const hex = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!;
  return parseInt(hex, 16);
}

/** A role name: trimmed, 1–100 characters. */
export function checkRoleName(input: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = input.replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: 'The name is empty.' };
  if (name.length > 100) return { ok: false, error: 'The name can be at most 100 characters.' };
  return { ok: true, name };
}

export type RoleIcon = { kind: 'unicode'; emoji: string } | { kind: 'custom'; url: string };

/**
 * The `emoji` option: one standard emoji (🌸) or a server emoji (<:name:id>, turned into
 * its image). Animated emojis can't be role icons, so their still image is used.
 */
export function parseIconEmoji(input: string): RoleIcon | null {
  const s = input.trim();
  const custom = /^<a?:\w{2,32}:(\d{17,20})>$/.exec(s);
  if (custom) return { kind: 'custom', url: `https://cdn.discordapp.com/emojis/${custom[1]}.png?size=128` };
  if (s.length <= 32 && /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u{FE0F}|\u{200D}|\u{20E3}|[#*0-9])+$/u.test(s) && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s)) {
    return { kind: 'unicode', emoji: s };
  }
  return null;
}

export type StaffRoleAction = 'keep' | 'start-grace' | 'remove';

/** What to do with someone's personal role: keep it while they're staff; delete it 10 minutes after they stop. */
export function staffRoleDecision(f: { isStaff: boolean; pendingSince: Date | null; now: Date }): StaffRoleAction {
  if (f.isStaff) return 'keep';
  if (f.pendingSince && f.now.getTime() - f.pendingSince.getTime() >= STAFF_GRACE_MS) return 'remove';
  return 'start-grace';
}
