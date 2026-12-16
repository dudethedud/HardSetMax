// Repping the server (pure, docs/SPEC.md §12): wearing this server's tag (or another
// server's tag staff added, like the exclusives server), or having
// ".gg/femboii" in your custom status. Carter gives one repping role for either, and
// takes it off 10 minutes after both stop. Discord hides statuses of offline and
// invisible members, so for them the status is "unknown" and their rep is kept.

/** Text a custom status must contain (any case). "discord.gg/femboii" contains it too. */
export const REP_PHRASE = '.gg/femboii';
/** How long after someone stops repping the role comes off (a quick edit doesn't cost them). */
export const REP_GRACE_MS = 10 * 60_000;
/** The welcome guide DM goes to each member at most this often. */
export const GUIDE_EVERY_MS = 30 * 24 * 3600_000;
/** Discord's activity type for a custom status. */
const CUSTOM_STATUS = 4;

export interface PrimaryGuild {
  identityGuildId: string | null;
  identityEnabled: boolean | null;
}

/** Most extra servers whose tags also count (besides this one). */
export const MAX_TAG_SERVERS = 10;

/** Wearing (and showing) the tag of one of these servers: this server, plus any extra ones staff added. */
export function wearsTag(primaryGuild: PrimaryGuild | null | undefined, guildIds: string | readonly string[]): boolean {
  const ids = typeof guildIds === 'string' ? [guildIds] : guildIds;
  return !!primaryGuild && !!primaryGuild.identityGuildId && ids.includes(primaryGuild.identityGuildId) && primaryGuild.identityEnabled !== false;
}

/**
 * Whether their custom status reps the server: true / false, or null when it can't be
 * seen (offline, invisible, or no presence known).
 */
export function statusReps(presence: { status: string; activities: readonly { type: number; state: string | null }[] } | null | undefined, phrase = REP_PHRASE): boolean | null {
  if (!presence || presence.status === 'offline' || presence.status === 'invisible') return null;
  const want = phrase.toLowerCase();
  return presence.activities.some((a) => a.type === CUSTOM_STATUS && !!a.state && a.state.toLowerCase().includes(want));
}

export type RepAction = 'give' | 'keep' | 'start-grace' | 'remove' | 'none';

/**
 * What to do now. `pendingSince` is when they were last seen not repping (the grace
 * period started), or null.
 */
export function repDecision(f: { tag: boolean; status: boolean | null; hasRole: boolean; pendingSince: Date | null; now: Date }): RepAction {
  const reps = f.tag || f.status === true;
  if (reps) return f.hasRole ? 'keep' : 'give';
  if (!f.hasRole) return 'none';
  // Status unknown (offline/invisible): keep their rep until they're seen online without it.
  if (f.status === null) return 'keep';
  if (f.pendingSince && f.now.getTime() - f.pendingSince.getTime() >= REP_GRACE_MS) return 'remove';
  return 'start-grace';
}

/**
 * Whether a member's colour should stay even though their repping role is missing:
 * they wear the tag or `.gg/femboii`, or they're offline and Carter can't tell yet
 * (other bots, like Bleed's vanity role, drop the role when a status vanishes offline).
 */
export function mayStillRep(r: { tag: boolean; status: boolean | null }): boolean {
  return r.tag || r.status !== false;
}

/** Whether they should get the welcome guide (not more than once every 30 days). */
export function guideDue(lastGuideAt: Date | null, now: Date): boolean {
  return !lastGuideAt || now.getTime() - lastGuideAt.getTime() >= GUIDE_EVERY_MS;
}

/** Perks as staff typed them ("custom colours | 2x daily | …") → one perk per line. */
export function perkLines(perks: string | null | undefined): string[] {
  return (perks ?? '')
    .split(/\s*[|\n]\s*/)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 15);
}
