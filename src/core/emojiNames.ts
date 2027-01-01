// Names for emojis added with /emoji (docs/SPEC.md §15). Carter can't see what's in a
// picture, so it names each emoji from its file name (or, when copied, its old name):
// cleaned into Discord's rules (2–32 letters, numbers, underscores) and given the
// server's group prefix when a keyword says which group it belongs to.

/** Group prefixes the server's emojis use (organized 2027-01-01). */
export const EMOJI_PREFIXES = ['lvl_', 'num_', 'heart_', 'blue_', 'react_', 'meme_', 'anime_', 'bk_', 'fem_', 'furry_', 'xmas_', 'deco_'] as const;

/** First match wins. `drop` words are removed once the prefix says the same thing. */
const GROUP_RULES: { prefix: string; words: RegExp; drop?: RegExp }[] = [
  { prefix: 'xmas_', words: /christmas|xmas|santa|reindeer|snow|gift|present|candy_?cane|gingerbread|mistletoe|festive/, drop: /\b(christmas|xmas)\b/ },
  { prefix: 'bk_', words: /boy_?kisser|kisser/, drop: /\b(boy_?kisser|kisser)\b/ },
  { prefix: 'fem_', words: /^fem|femboy|_fem/, drop: /\b(femboy|fem)\b/ },
  { prefix: 'blue_', words: /\bblue\b/, drop: /\bblue\b/ },
  { prefix: 'heart_', words: /heart/, drop: /\bhearts?\b/ },
  { prefix: 'furry_', words: /furry|fursona|dragon|wolf|fox|protogen/, drop: /\bfurry\b/ },
  { prefix: 'anime_', words: /anime/, drop: /\banime\b/ },
  { prefix: 'meme_', words: /meme/, drop: /\bmeme\b/ },
];

export const EMOJI_NAME = /^[A-Za-z0-9_]{2,32}$/;

/** `Mint Heart (1).png` → `mint_heart_1`; camelCase is split too. */
export function cleanEmojiName(raw: string): string {
  const base = raw.replace(/\.[A-Za-z0-9]{2,5}$/, '');
  return base
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Adds the group prefix a keyword points to (kept if the name already has one). */
export function groupEmojiName(clean: string): string {
  if (EMOJI_PREFIXES.some((p) => clean.startsWith(p))) return clean;
  for (const rule of GROUP_RULES) {
    if (!rule.words.test(clean)) continue;
    const spaced = clean.replace(/_/g, ' ');
    const rest = (rule.drop ? spaced.replace(rule.drop, ' ') : spaced).trim().replace(/\s+/g, '_');
    return rule.prefix + (rest || clean);
  }
  return clean;
}

/** The final name: cleaned, grouped, cut to 32, and made unique against `taken` (case-insensitive). */
export function suggestEmojiName(raw: string, taken: Iterable<string>): string {
  let name = groupEmojiName(cleanEmojiName(raw));
  if (name.length < 2) name = 'emoji';
  name = name.slice(0, 32).replace(/_+$/, '');
  const used = new Set([...taken].map((t) => t.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const suffix = `_${n}`;
    const candidate = name.slice(0, 32 - suffix.length).replace(/_+$/, '') + suffix;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** Server emojis pasted into a message: `<:name:id>` or `<a:name:id>`, in order, no repeats. */
export function parseEmojiMentions(text: string): { name: string; id: string; animated: boolean }[] {
  const seen = new Set<string>();
  const out: { name: string; id: string; animated: boolean }[] = [];
  for (const m of text.matchAll(/<(a?):([A-Za-z0-9_]{2,32}):(\d{17,20})>/g)) {
    if (seen.has(m[3]!)) continue;
    seen.add(m[3]!);
    out.push({ animated: m[1] === 'a', name: m[2]!, id: m[3]! });
  }
  return out;
}

/** Emoji slots per type (static and animated counted separately) by boost level. */
export function emojiSlots(premiumTier: number): number {
  return [50, 100, 150, 250][premiumTier] ?? 50;
}

/** Discord's upload limit for an emoji image. */
export const EMOJI_MAX_BYTES = 256 * 1024;
