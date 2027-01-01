// Server emojis by name (pure). Text uses `{name|fallback}` placeholders: the
// server's emoji with that name (any case), or the fallback when it's been renamed
// or deleted, so a message never shows a broken emoji code.

const TOKEN = /\{([A-Za-z0-9_]{2,32})\|([^{}]*)\}/g;

/** `lookup(name)` returns the emoji's message form (e.g. `<a:blue_heart_anim:123>`), or null. */
export function fillEmojis(template: string, lookup: (name: string) => string | null): string {
  return template.replace(TOKEN, (_, name: string, fallback: string) => lookup(name) ?? fallback);
}

/** The server's place badge emojis (1st to 10th), by name: used by the donation panel's top donors. */
export const PLACE_EMOJI_NAMES = ['lvl_01', 'lvl_02', 'lvl_03', 'lvl_04', 'lvl_05', 'lvl_06', 'lvl_07', 'lvl_08', 'lvl_09', 'lvl_10'] as const;
