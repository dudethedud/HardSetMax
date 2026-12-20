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

/** Ban titles; {name} is the "banned" member's name. Mostly real-looking: the troll is in the details. */
export const TITLES = [
  '🔨 {name} has been banned',
  '🔨 {name} has been banned',
  '🚨 {name} has been banned 🚨',
  '🔨 {name} got BANNED 😹',
  '⚰️ {name} has been banned',
  '🔨 {name} was banned (deserved)',
  '💀 {name} has been banned',
] as const;

/** Reasons Carter makes up when the admin doesn't give one. */
export const TROLL_REASONS = [
  'skill issue 🫵😹',
  'failed the vibe check 🥀',
  'was too powerful to be left alive',
  'touch grass speedrun any% 🌱',
  'aura debt 💔',
  'said "ratio" unironically 🤡',
  'too fluffy for this server',
  'down bad in general chat 😭',
  'negative rizz 📉',
  'caught lacking 📸',
  'mid takes only 🤓',
  'crashed out in vc 😭🙏',
  'ate the last slice 🍕',
  'typed "first" under every post 🤓',
  'owes the server money 💸',
  'sent a voice message 🎙️💀',
  'uses light mode 🔦😭',
  'replied "k" 🥀',
  'got ratioed by a bot 🤖',
  'posted cringe (we screenshotted it 📸)',
  'main character syndrome 🎬',
  'ghosted the group chat 👻',
  'argued with the mods and lost 😹',
  'existing too loudly 📢',
  'hasn\'t drunk water today 💧',
  'their pfp is mid 🖼️',
  'laughed at their own joke 😂👆',
  'still uses 😂 unironically',
  'sus behaviour 📮',
  'NPC energy 🤖',
  'fell off 📉',
  'brainrot overdose 🧠💥',
  'caught simping 💘',
  'eats cereal with water 🥣💀',
  'pineapple on pizza defender 🍍',
  'said "no offense" and then offended 🫠',
  'left someone on read for 3 business days 📆',
  'thought they were the main character 🤡',
] as const;

/** The line under the title. */
export const TROLL_QUIPS = [
  'they will not be missed 🥀',
  'pack ur bags bestie 🧳',
  'the council has spoken 🏛️',
  'gone. reduced to atoms ⚛️',
  'press f to pay respects 😔',
  'it was nice knowing u (it wasn\'t) 🫵😹',
  'cry about it 😭',
  'bye bye 👋😹',
  'L + ratio + banned 🥀',
  'nobody\'s coming to save u 🤡',
  'they had it coming 💅',
  'server iq just went up 📈',
  'rip bozo 🪦',
  'hold this L 🫵',
  'another one bites the dust 🎶',
  'deleted. uninstalled. gone 🗑️',
  'go touch grass, u have time now 🌱',
  'the mods are laughing rn 😂👆',
] as const;

export const DURATIONS = [
  'forever (and a day)',
  'until u touch grass 🌱',
  '∞ + 1 days',
  'until mom says so 📞',
  '9999 years 😹',
  'until the heat death of the universe 🌌',
  'permanent (no take backs) 🙅',
  'until u get rizz (so forever) 📉',
  '2 business eternities 📆',
  'until u apologise to the council 🏛️',
  'till the sun explodes ☀️💥',
  'lifetime subscription 💳',
] as const;

/** "More information" lines: 5 different ones per ban. */
export const INFO_LINES = [
  '**ip address:** 127.0.0.1 (logged) 🖥️',
  '**ban evasion detection:** enabled 🛰️',
  '**last seen:** touching grass (allegedly) 🌱',
  '**witnesses:** literally everyone 👀',
  '**appeal window:** closed 3 seconds ago 🚪',
  '**brain cells detected:** 0 🧠❌',
  '**rizz level:** negative 📉',
  '**crashout probability:** 100% 😭',
  '**screen time:** 26 hours a day 📱',
  '**vibe check:** failed ❌',
  '**aura:** in debt 💔',
  '**mom notified:** yes 📞',
  '**search history:** we saw it 👁️👄👁️',
  '**cringe compilation:** uploaded 📼',
  '**lore:** unskippable 🎬',
  '**side quests completed:** 0 🗺️',
  '**skill issue:** confirmed ✅',
  '**copium reserves:** depleted 🫠',
  '**ego:** bruised 🥀',
  '**also banned from:** the group chat and the family cookout 🍖',
  '**grass touched this year:** 0 🌱',
  '**nitro:** wasted 💸',
  '**humble pie:** served 🥧',
  '**ratio:** -1 🤡',
] as const;

export const FOOTERS = [
  'appeal success rate: 0% · this action cannot be undone',
  'cry about it 🫵😹',
  'L + ratio + banned 🥀',
  'it\'s giving unemployed 💔',
  'skill issue detected 😹',
  'don\'t let the door hit u on the way out 🚪',
  'screenshot this, it\'s history 📸',
  'nobody asked but u got banned anyway 🤷',
  'sit down 🪑',
  'better luck next life ✨',
  'u will be studied 🔬 (as a warning)',
  'this action cannot be undone (we checked) 😹',
] as const;

export const APPEAL_REPLIES = [
  '📨 appeal received… and **denied** 💀',
  '📨 appeal sent straight to the shredder 🗑️',
  '📨 the mods read it and laughed. denied 😂👆',
  '📨 appeal denied. reason: no',
  '📨 appeal read by 0 mods 🤡',
  '📨 we laughed. denied 🫵😹',
  '📨 skill issue appeal rejected 🥀',
  '📨 appeal denied. try again in 9999 years ⏳',
  '📨 the council has voted: still banned 🏛️',
  '📨 appeal? in this economy? 💸',
  '📨 denied. cry about it 😭',
  '📨 ur appeal has been forwarded to the trash 🗑️😹',
  '📨 error 404: mercy not found 🤖',
  '📨 appeal denied with prejudice 🔨',
] as const;

export function pick<T>(list: readonly T[], random: () => number = Math.random): T {
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
}

/** A believable case number. */
export function caseNumber(random: () => number = Math.random): number {
  return 1000 + Math.floor(random() * 9000);
}

/** `count` different items, in random order. */
export function pickSome<T>(list: readonly T[], count: number, random: () => number = Math.random): T[] {
  const pool = [...list];
  const out: T[] = [];
  while (out.length < count && pool.length) out.push(pool.splice(Math.min(pool.length - 1, Math.floor(random() * pool.length)), 1)[0]!);
  return out;
}

/** Everything random about one fake ban (the reason only when the admin gave none). */
export interface FakeBanRoll {
  title: string;
  quip: string;
  reason: string;
  duration: string;
  auraLost: number;
  caseNo: number;
  info: string[];
  footer: string;
}

export function rollFakeBan(name: string, reason: string | null, random: () => number = Math.random): FakeBanRoll {
  return {
    title: pick(TITLES, random).replace('{name}', () => name),
    quip: pick(TROLL_QUIPS, random),
    reason: reason ?? pick(TROLL_REASONS, random),
    duration: pick(DURATIONS, random),
    auraLost: 1000 + Math.floor(random() * 99000),
    caseNo: caseNumber(random),
    info: pickSome(INFO_LINES, 5, random),
    footer: pick(FOOTERS, random),
  };
}

/**
 * The banner GIFs (direct yourimageshare.com links; Discord couldn't load them from catbox.moe):
 * one is picked at random for each ban and shown straight from there, so nothing is uploaded.
 */
export const BANNER_GIFS = [
  'https://i.yourimageshare.com/D6uDxocr5O.gif',
  'https://i.yourimageshare.com/015DDe8DzZ.gif',
  'https://i.yourimageshare.com/QhXR1o7pfq.gif',
  'https://i.yourimageshare.com/j2HmdcDynh.gif',
  'https://i.yourimageshare.com/9ce7kdUh6x.gif',
  'https://i.yourimageshare.com/nxfGfnLihs.gif',
  'https://i.yourimageshare.com/W9BxNbgORR.gif',
  'https://i.yourimageshare.com/ktbk6FupjD.gif',
  'https://i.yourimageshare.com/jTIikfC9PU.gif',
  'https://i.yourimageshare.com/pmIRP85dEY.gif',
] as const;
