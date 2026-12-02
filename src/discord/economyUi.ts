// What the economy looks like (docs/SPEC.md §11): every reply is a components v2
// panel in the server's soft style (lowercase headings with ✧˚₊, pastel accents,
// big amounts, small print), with buttons and menus inside the panel. Games come as
// frames the command shows one after another (the animation). Server emojis are
// used by name when they exist: `coinflip`, `slotspin`, `diceroll` (upload GIF
// emojis for real motion), and `first`…`tenth` for leaderboard places.
import { ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SectionBuilder, SeparatorSpacingSize, StringSelectMenuBuilder } from 'discord.js';
import {
  DICE_FACES,
  SHOP_ITEMS,
  TITLES,
  formatFull,
  formatShort,
  handValue,
  richestLines,
  titleKey,
  type Job,
  type Side,
  type Title,
} from '../core/economy.js';

export interface Currency {
  name: string;
  emoji: string;
}
export type Box = { components: ContainerBuilder[]; flags: MessageFlags.IsComponentsV2 };
type Fill = (text: string) => string;

export const BLACKJACK_PREFIX = 'bj:';
export const SHOP_PREFIX = 'shop:';
/** The bag's title menu: "inv:title:<owner>". */
export const BAG_TITLE_PREFIX = 'inv:title:';
export const ENERGY_PREFIX = 'eco:energy:';
export type ShopTab = 'items' | 'titles' | 'roles';

/** Soft pastels: the server's blue, mint for wins, rose for losses, butter for jackpots and promotions, lilac for the shop. */
export const COLOURS = { blue: 0xa8d8f0, mint: 0x8fe3c0, rose: 0xf4a7b9, butter: 0xf9d77e, lilac: 0xc9b8f5, cloud: 0xc7ccd6 } as const;
const SPARKLE = '✧˚₊';

// ---- Building blocks ----

export type Part =
  | { text: string }
  | { section: string; button?: ButtonBuilder; thumbnail?: string }
  | { divider: true; big?: boolean }
  | { buttons: ButtonBuilder[] }
  | { select: StringSelectMenuBuilder };

/** A panel: an accent colour and its parts, top to bottom. */
export function panel(accent: number, parts: Part[]): Box {
  const c = new ContainerBuilder().setAccentColor(accent);
  for (const p of parts) {
    if ('text' in p) c.addTextDisplayComponents((t) => t.setContent(p.text));
    else if ('section' in p) {
      const s = new SectionBuilder().addTextDisplayComponents((t) => t.setContent(p.section));
      if (p.button) s.setButtonAccessory(p.button);
      else if (p.thumbnail) s.setThumbnailAccessory((th) => th.setURL(p.thumbnail!));
      c.addSectionComponents(s);
    } else if ('divider' in p) c.addSeparatorComponents((s) => s.setDivider(true).setSpacing(p.big ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small));
    else if ('buttons' in p) {
      if (p.buttons.length) c.addActionRowComponents((row) => row.setComponents(p.buttons));
    } else c.addActionRowComponents((row) => row.setComponents(p.select));
  }
  return { components: [c], flags: MessageFlags.IsComponentsV2 };
}

const heading = (emoji: string, title: string) => `## ${emoji} ${title} ${SPARKLE}`;
const small = (text: string) => `-# ${text}`;

/** A simple panel: heading, divider, body, optional small print and buttons. */
export function box(title: string, body: string, opts: { footer?: string; accent?: number; buttons?: ButtonBuilder[] } = {}): Box {
  return panel(opts.accent ?? COLOURS.blue, [{ text: `### ${title}` }, { divider: true }, { text: body }, ...(opts.footer ? [{ text: small(opts.footer) }] : []), { buttons: opts.buttons ?? [] }]);
}

/** "**12.5M** 🪙 pawcoins". */
export const money = (n: bigint, c: Currency) => `**${formatShort(n)}** ${c.emoji} ${c.name}`;
const big = (n: bigint, c: Currency, sign = '') => `# ${sign}${formatShort(n)} ${c.emoji}`;
const wallet = (n: bigint, c: Currency) => small(`wallet: ${c.emoji} **${formatShort(n)}** ${c.name}`);
const relative = (d: Date) => `<t:${Math.floor(d.getTime() / 1000)}:R>`;

export const errorBox = (text: string): Box => panel(COLOURS.cloud, [{ text: `### ⚠️ hmm\n${text}` }]);

// ---- Wallet, daily, work, give ----

export function profileBox(
  userId: string,
  avatarUrl: string | null,
  p: { balance: bigint; rank: number | null; job: Job; next: Job | null; shifts: number; streak: number; title: Title | null },
  c: Currency,
): Box {
  const who = [`<@${userId}>`, p.title ? `*${p.title.emoji} ${p.title.name}*` : small('no title yet · /shop'), big(p.balance, c), small(`${formatFull(p.balance)} ${c.name}`)].join('\n');
  const stats = [
    `🏆 rank ${p.rank ? `**#${p.rank}**` : '**—**'}  ・  🔥 streak **${p.streak}** day${p.streak === 1 ? '' : 's'}`,
    `${p.job.emoji} **${p.job.name.toLowerCase()}** · ${p.shifts} shift${p.shifts === 1 ? '' : 's'}`,
    small(p.next ? `${p.next.after - p.shifts} more shift${p.next.after - p.shifts === 1 ? '' : 's'} → ${p.next.emoji} ${p.next.name.toLowerCase()}` : 'top of the job ladder ♡'),
  ].join('\n');
  return panel(COLOURS.blue, [
    { text: heading('💰', 'wallet') },
    avatarUrl ? { section: who, thumbnail: avatarUrl } : { text: who },
    { divider: true },
    { text: stats },
    { text: small('/daily · /work · /shop · gamble with /coinflip /dice /slots /blackjack') },
  ]);
}

export function dailyBox(r: { ok: true; reward: bigint; streak: number; balance: bigint; saved?: boolean } | { ok: false; nextAt: Date }, c: Currency): Box {
  if (!r.ok) return panel(COLOURS.cloud, [{ text: heading('📅', 'daily') }, { text: `already claimed today ♡\ncome back ${relative(r.nextAt)}` }]);
  return panel(COLOURS.mint, [
    { text: heading('📅', 'daily') },
    { text: big(r.reward, c, '+') },
    { text: `🔥 streak **${r.streak}** day${r.streak === 1 ? '' : 's'}${r.saved ? '\n🔥 your **streak saver** kept your streak alive!' : ''}` },
    { divider: true },
    { text: `${wallet(r.balance, c)}\n${small('claim every day: your streak adds up to +10K a day')}` },
  ]);
}

export function workBox(
  r:
    | { ok: true; job: Job; pay: bigint; shifts: number; promotedTo: Job | null; next: Job | null; balance: bigint; charm?: boolean; energy?: boolean }
    | { ok: false; nextAt: Date; energyLeft?: number },
  c: Currency,
  userId?: string,
): Box {
  if (!r.ok) {
    const drink = r.energyLeft && userId ? [new ButtonBuilder().setCustomId(`${ENERGY_PREFIX}${userId}`).setLabel(`drink an energy drink (${r.energyLeft})`).setEmoji('☕').setStyle(ButtonStyle.Secondary)] : [];
    return panel(COLOURS.cloud, [{ text: heading('💼', 'work') }, { text: `on break ☁️\nyour next shift is ${relative(r.nextAt)}` }, { buttons: drink }]);
  }
  const extras = [r.charm ? '🍀 your **lucky charm** doubled it!' : '', r.energy ? '☕ the **energy drink** skipped your break' : ''].filter(Boolean);
  const promo = r.promotedTo ? `🎉 **promoted!** you're now a ${r.promotedTo.emoji} **${r.promotedTo.name.toLowerCase()}** (${formatShort(r.promotedTo.min)}–${formatShort(r.promotedTo.max)} a shift)` : '';
  const toNext = r.next && !r.promotedTo ? ` · ${r.next.after - r.shifts} more shift${r.next.after - r.shifts === 1 ? '' : 's'} → ${r.next.emoji} ${r.next.name.toLowerCase()}` : '';
  return panel(r.promotedTo ? COLOURS.butter : COLOURS.mint, [
    { text: heading('💼', 'work') },
    { text: `${r.job.emoji} you worked a shift as a **${r.job.name.toLowerCase()}**` },
    { text: big(r.pay, c, '+') },
    ...(extras.length || promo ? [{ text: [...extras, promo].filter(Boolean).join('\n') }] : []),
    { divider: true },
    { text: `${wallet(r.balance, c)}\n${small(`one shift an hour${toNext}`)}` },
  ]);
}

export function giveBox(fromId: string, toId: string, amount: bigint, balance: bigint, c: Currency): Box {
  return panel(COLOURS.mint, [{ text: heading('💸', 'sent') }, { text: `<@${fromId}> → <@${toId}>` }, { text: big(amount, c) }, { divider: true }, { text: wallet(balance, c) }]);
}

// ---- Games: frames, then the result ----

const accentFor = (paid: bigint, bet: bigint) => (paid > bet ? COLOURS.mint : paid === bet ? COLOURS.cloud : COLOURS.rose);
const resultText = (paid: bigint, bet: bigint, c: Currency) =>
  paid > bet ? `🎉 you won ${money(paid - bet, c)}!` : paid === bet ? '🤝 your bet came back' : paid > 0n ? `🙂 you got back ${money(paid, c)}` : `💸 you lost ${money(bet, c)}`;
const insuredText = (insured: bigint | undefined, c: Currency) => (insured ? `\n🛡️ your **insurance** paid back ${money(insured, c)}` : '');
const betLine = (bet: bigint, c: Currency, extra = '') => small(`bet ${c.emoji} **${formatShort(bet)}**${extra}`);

export function coinflipFrames(r: { bet: bigint; side: Side; result: Side; win: boolean; paid: bigint; balance: bigint; insured?: bigint }, c: Currency, fill: Fill): Box[] {
  const spin = fill('{coinflip|🪙}');
  const top = (accent: number, parts: Part[]) => panel(accent, [{ text: heading('🪙', 'coinflip') }, { text: betLine(r.bet, c, ` on **${r.side}**`) }, { divider: true }, ...parts]);
  const face = r.result === 'heads' ? '🌕 heads!' : '🌑 tails!';
  return [
    top(COLOURS.blue, [{ text: `# ${spin}\n*flipping…*` }]),
    top(COLOURS.blue, [{ text: `# ${spin} ${spin}\n*still flipping…*` }]),
    top(accentFor(r.paid, r.bet), [{ text: `# ${face}\n${resultText(r.paid, r.bet, c)}${insuredText(r.insured, c)}` }, { divider: true }, { text: wallet(r.balance, c) }]),
  ];
}

export function diceFrames(
  r: { bet: bigint; you: number; bot: number; outcome: 'win' | 'lose' | 'tie'; paid: bigint; balance: bigint; insured?: bigint },
  c: Currency,
  fill: Fill,
  random: () => number = Math.random,
): Box[] {
  const rolling = fill('{diceroll|🎲}');
  const face = () => DICE_FACES[Math.floor(random() * 6)]!;
  const top = (accent: number, parts: Part[]) => panel(accent, [{ text: heading('🎲', 'dice') }, { text: betLine(r.bet, c, ' · highest roll wins') }, { divider: true }, ...parts]);
  const row = (a: string, b: string) => `# ${a}  ⚔️  ${b}\n${small('you · carter')}`;
  return [
    top(COLOURS.blue, [{ text: `${row(face(), face())}\n${rolling} *rolling…*` }]),
    top(COLOURS.blue, [{ text: `${row(face(), face())}\n${rolling} *rolling…*` }]),
    top(accentFor(r.paid, r.bet), [
      { text: `${row(DICE_FACES[r.you - 1]!, DICE_FACES[r.bot - 1]!)}\nyou rolled **${r.you}**, carter rolled **${r.bot}**\n${resultText(r.paid, r.bet, c)}${insuredText(r.insured, c)}` },
      { divider: true },
      { text: wallet(r.balance, c) },
    ]),
  ];
}

export function slotsFrames(r: { bet: bigint; reels: string[]; label: string; paid: bigint; balance: bigint; insured?: bigint }, c: Currency, fill: Fill): Box[] {
  const spin = fill('{slotspin|🔄}');
  const [a, b, cc] = r.reels as [string, string, string];
  const reels = (x: string, y: string, z: string) => `# ${x} ┃ ${y} ┃ ${z}`;
  const top = (accent: number, parts: Part[]) => panel(accent, [{ text: heading('🎰', 'slots') }, { text: betLine(r.bet, c) }, { divider: true }, ...parts]);
  const jackpot = r.paid >= r.bet * 10n;
  return [
    top(COLOURS.blue, [{ text: reels(spin, spin, spin) }]),
    top(COLOURS.blue, [{ text: reels(a, spin, spin) }]),
    top(COLOURS.blue, [{ text: reels(a, b, spin) }]),
    top(jackpot ? COLOURS.butter : accentFor(r.paid, r.bet), [
      { text: `${reels(a, b, cc)}\n**${r.label}**\n${resultText(r.paid, r.bet, c)}${insuredText(r.insured, c)}` },
      { divider: true },
      { text: `${wallet(r.balance, c)}\n${small('7️⃣7️⃣7️⃣ ×25 · 💎💎💎 ×10 · triples ×4 · pairs ×1.5')}` },
    ]),
  ];
}

// ---- Blackjack ----

const cards = (hand: readonly string[]) => hand.map((x) => `\`${x}\``).join(' ');
const OUTCOME: Record<string, string> = {
  blackjack: '🃏 blackjack! pays 3:2',
  win: '🎉 you win!',
  'dealer-bust': '💥 dealer bust, you win!',
  push: '🤝 push: your bet came back',
  lose: '💸 dealer wins',
  bust: '💥 bust! over 21',
};

export interface BlackjackLike {
  id: number;
  userId: string;
  bet: bigint;
  player: string[];
  dealer: string[];
  finished: boolean;
  outcome: string | null;
  paid: bigint;
  insured?: bigint;
  balance: bigint;
  canDouble: boolean;
}

export function blackjackBox(g: BlackjackLike, c: Currency, dealerShown?: string[]): Box {
  const dealer = dealerShown ?? g.dealer;
  const done = g.finished && !dealerShown;
  const dealerLine = g.finished || dealerShown ? `${cards(dealer)}  ·  **${handValue(dealer).total}**` : `${cards(dealer)} \`🂠\``;
  const table = `**dealer**\n${dealerLine}\n\n**you**\n${cards(g.player)}  ·  **${handValue(g.player).total}**`;
  const id = (a: string) => `${BLACKJACK_PREFIX}${a}:${g.id}`;
  const buttons = g.finished
    ? []
    : [
        new ButtonBuilder().setCustomId(id('hit')).setLabel('hit').setEmoji('🃏').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(id('stand')).setLabel('stand').setEmoji('✋').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(id('double')).setLabel('double').setEmoji('💰').setStyle(ButtonStyle.Success).setDisabled(!g.canDouble),
      ];
  const result: Part[] =
    done && g.outcome
      ? [{ divider: true }, { text: `### ${OUTCOME[g.outcome] ?? ''}\n${resultText(g.paid, g.bet, c)}${insuredText(g.insured, c)}` }, { text: wallet(g.balance, c) }]
      : [];
  return panel(done ? accentFor(g.paid, g.bet) : COLOURS.blue, [
    { text: heading('🃏', 'blackjack') },
    { text: small(`<@${g.userId}> · bet ${c.emoji} **${formatShort(g.bet)}**`) },
    { divider: true },
    { text: table },
    ...result,
    { buttons },
    { text: small(g.finished ? 'play again with /blackjack' : 'dealer stands on 17 · blackjack pays 3:2') },
  ]);
}

/** The end of a hand: the dealer's cards turn over one at a time, then the result. */
export function blackjackRevealFrames(g: BlackjackLike & { dealerSteps: string[][] }, c: Currency): Box[] {
  if (!g.finished) return [blackjackBox(g, c)];
  const steps = g.dealerSteps.length > 1 ? g.dealerSteps.slice(0, -1) : [];
  return [...steps.map((d) => blackjackBox(g, c, d)), blackjackBox(g, c)];
}

// ---- Shop and bag ----

export interface ShopData {
  balance: bigint;
  items: Map<string, number>;
  wearing: Title | null;
  roles: { roleId: string; price: bigint; blurb: string | null; owned: boolean }[];
}

const price = (n: bigint, c: Currency) => `${c.emoji} \`${formatShort(n)}\``;

/** The shop is public, so its buttons carry who opened it ("shop:<owner>:tab:<tab>", "shop:<owner>:buy:<kind>:<id>"). */
export function shopBox(tab: ShopTab, d: ShopData, c: Currency, ownerId: string, notice?: { ok: boolean; text: string }): Box {
  const tabButton = (t: ShopTab, label: string, emoji: string) =>
    new ButtonBuilder()
      .setCustomId(`${SHOP_PREFIX}${ownerId}:tab:${t}`)
      .setLabel(label)
      .setEmoji(emoji)
      .setStyle(t === tab ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(t === tab);
  const buy = (id: string, cost: bigint, owned = false) =>
    new ButtonBuilder()
      .setCustomId(`${SHOP_PREFIX}${ownerId}:buy:${id}`)
      .setLabel(owned ? 'owned' : 'buy')
      .setStyle(owned ? ButtonStyle.Secondary : ButtonStyle.Success)
      .setDisabled(owned || d.balance < cost);

  let rows: Part[];
  if (tab === 'items') {
    rows = SHOP_ITEMS.map((i) => ({
      section: `**${i.emoji} ${i.name}**  ・  ${price(i.price, c)}\n${small(`${i.blurb}${d.items.get(i.id) ? ` · you have ${d.items.get(i.id)}` : ''}`)}`,
      button: buy(`item:${i.id}`, i.price),
    }));
  } else if (tab === 'titles') {
    rows = TITLES.map((t) => {
      const owned = d.items.has(titleKey(t.id));
      const status = d.wearing?.id === t.id ? 'wearing ✓' : owned ? 'owned · wear it from /inventory' : 'shows on /balance and the leaderboard';
      return { section: `**${t.emoji} ${t.name}**  ・  ${price(t.price, c)}\n${small(status)}`, button: buy(`title:${t.id}`, t.price, owned) };
    });
  } else {
    rows = d.roles.length
      ? d.roles.map((r) => ({ section: `<@&${r.roleId}>  ・  ${price(r.price, c)}${r.blurb ? `\n${small(r.blurb)}` : ''}`, button: buy(`role:${r.roleId}`, r.price, r.owned) }))
      : [{ text: `no roles for sale yet ♡\n${small('staff can add some with /economy shop-role')}` }];
  }

  const top = [heading('🛍️', 'the shop'), small(`<@${ownerId}>'s wallet: ${c.emoji} **${formatShort(d.balance)}** ${c.name}`)];
  if (notice) top.push(notice.ok ? `✅ ${notice.text}` : `⚠️ ${notice.text}`);
  return panel(notice && !notice.ok ? COLOURS.cloud : COLOURS.lilac, [
    { text: top.join('\n') },
    { buttons: [tabButton('items', 'items', '🍀'), tabButton('titles', 'titles', '🏷️'), tabButton('roles', 'roles', '🎀')] },
    { divider: true },
    ...rows,
    { divider: true },
    { text: small('items are used automatically when they help · titles show on /balance and the leaderboard · just for fun, never real money ♡') },
  ]);
}

export function bagBox(d: { balance: bigint; items: Map<string, number>; titles: Title[]; wearing: Title | null }, c: Currency, ownerId: string, notice?: { ok: boolean; text: string }): Box {
  const owned = SHOP_ITEMS.filter((i) => d.items.get(i.id));
  const items = owned.length ? owned.map((i) => `${i.emoji} **${i.name}** × ${d.items.get(i.id)}\n${small(i.blurb)}`).join('\n') : `nothing yet ♡\n${small('pick things up in /shop')}`;
  const parts: Part[] = [
    { text: [heading('🎒', 'bag'), small(`<@${ownerId}>'s wallet: ${c.emoji} **${formatShort(d.balance)}** ${c.name}`), ...(notice ? [notice.ok ? `✅ ${notice.text}` : `⚠️ ${notice.text}`] : [])].join('\n') },
    { divider: true },
    { text: items },
    { divider: true },
  ];
  if (d.titles.length) {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`${BAG_TITLE_PREFIX}${ownerId}`)
      .setPlaceholder(d.wearing ? `wearing: ${d.wearing.name}` : 'wear a title…')
      .addOptions(
        ...d.titles.map((t) => ({ label: t.name, value: t.id, emoji: t.emoji, default: d.wearing?.id === t.id })),
        { label: 'no title', value: 'none', emoji: '🚫' },
      );
    parts.push({ text: `**titles**\n${small(d.wearing ? `wearing ${d.wearing.emoji} ${d.wearing.name}` : 'pick one to show on /balance and the leaderboard')}` }, { select: menu });
  } else parts.push({ text: `**titles**\n${small('none yet · titles are in the /shop')}` });
  return panel(COLOURS.lilac, parts);
}

// ---- Live leaderboard ----

export function boardMessage(rows: { userId: string; balance: bigint; title?: string | null }[], c: Currency, casinoChannelId: string | null, fill: Fill): Box {
  const lines = richestLines(rows, c.name);
  const body = lines.length ? fill(lines.join('\n')) : `nobody has any ${c.name} yet ♡\nstart with /daily and /work`;
  const where = casinoChannelId ? `gamble in <#${casinoChannelId}>` : 'gamble with /coinflip /dice /slots /blackjack';
  return panel(COLOURS.blue, [{ text: heading(c.emoji, 'richest in the server') }, { divider: true }, { text: body }, { divider: true }, { text: small(`updates by itself · /daily · /work · /shop · ${where}`) }]);
}
