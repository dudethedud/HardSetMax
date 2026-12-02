// What the economy looks like (docs/SPEC.md §11): every reply is a components v2 box.
// Games come as a list of frames the command shows one after another (the
// animation); the last frame is the result. Server emojis are used by name when
// they exist: `coinflip`, `slotspin`, `diceroll` (upload GIF emojis with those
// names for real motion), and `first`…`tenth` for leaderboard places.
import { ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SeparatorSpacingSize } from 'discord.js';
import { DICE_FACES, formatFull, formatShort, handValue, richestLines, type Job, type Side } from '../core/economy.js';

export interface Currency {
  name: string;
  emoji: string;
}
export type Box = { components: ContainerBuilder[]; flags: MessageFlags.IsComponentsV2 };
type Fill = (text: string) => string;

export const BLACKJACK_PREFIX = 'bj:';

const BLUE = 0x8ec5ff;
const WIN = 0x57f287;
const LOSE = 0xed4245;
const GOLD = 0xfee75c;
const GREY = 0x99aab5;

/** A box: a heading, a line, the body, and optional small print. */
export function box(title: string, body: string, opts: { footer?: string; accent?: number; buttons?: ButtonBuilder[] } = {}): Box {
  const c = new ContainerBuilder().setAccentColor(opts.accent ?? BLUE);
  c.addTextDisplayComponents((t) => t.setContent(`### ${title}`));
  c.addSeparatorComponents((s) => s.setDivider(true).setSpacing(SeparatorSpacingSize.Small));
  c.addTextDisplayComponents((t) => t.setContent(body));
  if (opts.footer) c.addTextDisplayComponents((t) => t.setContent(`-# ${opts.footer}`));
  if (opts.buttons?.length) c.addActionRowComponents((row) => row.setComponents(opts.buttons!));
  return { components: [c], flags: MessageFlags.IsComponentsV2 };
}

/** "**12.5M** 🪙 pawcoins". */
export const money = (n: bigint, c: Currency) => `**${formatShort(n)}** ${c.emoji} ${c.name}`;
const balanceLine = (n: bigint, c: Currency) => `${c.emoji} Balance: ${money(n, c)}`;
const relative = (d: Date) => `<t:${Math.floor(d.getTime() / 1000)}:R>`;

// ---- Balance, daily, work, give ----

export function profileBox(userId: string, p: { balance: bigint; rank: number | null; job: Job; next: Job | null; shifts: number; streak: number }, c: Currency): Box {
  const lines = [
    `<@${userId}>`,
    '',
    `${c.emoji} **${formatShort(p.balance)}** ${c.name}${p.balance >= 1000n ? ` · ${formatFull(p.balance)}` : ''}`,
    `🏆 Rank: ${p.rank ? `**#${p.rank}**` : 'not ranked yet'}`,
    `${p.job.emoji} Job: **${p.job.name}** · ${p.shifts} shift${p.shifts === 1 ? '' : 's'}${p.next ? ` · ${p.next.after - p.shifts} more to ${p.next.emoji} ${p.next.name}` : ' · top of the ladder!'}`,
    `🔥 Daily streak: **${p.streak}**`,
  ];
  return box('💰 Balance', lines.join('\n'), { footer: '/daily · /work · gamble in the casino with /coinflip /dice /slots /blackjack' });
}

export function dailyBox(r: { ok: true; reward: bigint; streak: number; balance: bigint } | { ok: false; nextAt: Date }, c: Currency): Box {
  if (!r.ok) return box('📅 Daily', `You already claimed today. Come back ${relative(r.nextAt)}.`, { accent: GREY });
  return box('📅 Daily', `You got ${money(r.reward, c)}!\n🔥 Streak: **${r.streak}** day${r.streak === 1 ? '' : 's'}\n\n${balanceLine(r.balance, c)}`, {
    accent: WIN,
    footer: 'Claim every day to grow your streak (up to +10K a day). Miss a day and it starts over.',
  });
}

export function workBox(
  r: { ok: true; job: Job; pay: bigint; shifts: number; promotedTo: Job | null; next: Job | null; balance: bigint } | { ok: false; nextAt: Date },
  c: Currency,
): Box {
  if (!r.ok) return box('💼 Work', `You're on break. Your next shift is ${relative(r.nextAt)}.`, { accent: GREY });
  const lines = [`${r.job.emoji} You worked as a **${r.job.name}** and earned ${money(r.pay, c)}.`];
  if (r.promotedTo) lines.push('', `🎉 **Promoted!** You're now a ${r.promotedTo.emoji} **${r.promotedTo.name}**, paying ${formatShort(r.promotedTo.min)}–${formatShort(r.promotedTo.max)} a shift.`);
  else if (r.next) lines.push(`-# ${r.next.after - r.shifts} more shift${r.next.after - r.shifts === 1 ? '' : 's'} until ${r.next.emoji} ${r.next.name}`);
  lines.push('', balanceLine(r.balance, c));
  return box('💼 Work', lines.join('\n'), { accent: r.promotedTo ? GOLD : WIN, footer: 'One shift an hour. The more you work, the better the job.' });
}

export function giveBox(fromId: string, toId: string, amount: bigint, balance: bigint, c: Currency): Box {
  return box('💸 Sent', `<@${fromId}> gave <@${toId}> ${money(amount, c)}.\n\n${balanceLine(balance, c)}`, { accent: WIN });
}

export const errorBox = (text: string): Box => box('❌ Hmm', text, { accent: GREY });

// ---- Games: frames, then the result ----

const outcomeAccent = (paid: bigint, bet: bigint) => (paid > bet ? WIN : paid === bet ? GREY : LOSE);
const resultLine = (paid: bigint, bet: bigint, c: Currency) =>
  paid > bet ? `🎉 You won ${money(paid - bet, c)}!` : paid === bet ? `🤝 Your bet came back.` : `💸 You lost ${money(bet, c)}.`;

export function coinflipFrames(r: { bet: bigint; side: Side; result: Side; win: boolean; paid: bigint; balance: bigint }, c: Currency, fill: Fill): Box[] {
  const spin = fill('{coinflip|🪙}');
  const call = `You bet ${money(r.bet, c)} on **${r.side}**.`;
  const face = r.result === 'heads' ? '🌕 **Heads!**' : '🌑 **Tails!**';
  return [
    box('🪙 Coinflip', `${call}\n\n${spin} *flipping…*`),
    box('🪙 Coinflip', `${call}\n\n${spin} *flipping… flipping…*`),
    box('🪙 Coinflip', `${call}\n\n${face}\n${resultLine(r.paid, r.bet, c)}\n\n${balanceLine(r.balance, c)}`, { accent: outcomeAccent(r.paid, r.bet) }),
  ];
}

export function diceFrames(r: { bet: bigint; you: number; bot: number; outcome: 'win' | 'lose' | 'tie'; paid: bigint; balance: bigint }, c: Currency, fill: Fill, random: () => number = Math.random): Box[] {
  const rolling = fill('{diceroll|🎲}');
  const face = () => DICE_FACES[Math.floor(random() * 6)]!;
  const head = `You bet ${money(r.bet, c)}. Highest roll wins.`;
  const row = (a: string, b: string) => `**You** ${a}  vs  ${b} **Carter**`;
  return [
    box('🎲 Dice', `${head}\n\n${rolling} ${row(face(), face())}`),
    box('🎲 Dice', `${head}\n\n${rolling} ${row(face(), face())}`),
    box('🎲 Dice', `${head}\n\n${row(`${DICE_FACES[r.you - 1]} **${r.you}**`, `**${r.bot}** ${DICE_FACES[r.bot - 1]}`)}\n${resultLine(r.paid, r.bet, c)}\n\n${balanceLine(r.balance, c)}`, {
      accent: outcomeAccent(r.paid, r.bet),
    }),
  ];
}

export function slotsFrames(r: { bet: bigint; reels: string[]; label: string; paid: bigint; balance: bigint }, c: Currency, fill: Fill): Box[] {
  const spin = fill('{slotspin|🔄}');
  const machine = (a: string, b: string, cc: string) => `╔═══════════╗\n║ ${a}  ${b}  ${cc} ║\n╚═══════════╝`;
  const head = `You bet ${money(r.bet, c)}.`;
  const [a, b, cc] = r.reels as [string, string, string];
  const jackpot = r.paid >= r.bet * 10n;
  return [
    box('🎰 Slots', `${head}\n${machine(spin, spin, spin)}`),
    box('🎰 Slots', `${head}\n${machine(a, spin, spin)}`),
    box('🎰 Slots', `${head}\n${machine(a, b, spin)}`),
    box('🎰 Slots', `${head}\n${machine(a, b, cc)}\n**${r.label}**\n${resultLine(r.paid, r.bet, c)}\n\n${balanceLine(r.balance, c)}`, {
      accent: jackpot ? GOLD : outcomeAccent(r.paid, r.bet),
      footer: '7️⃣7️⃣7️⃣ ×25 · 💎💎💎 ×10 · other triples ×4 · any pair ×1.5',
    }),
  ];
}

// ---- Blackjack ----

const cards = (hand: readonly string[]) => hand.map((x) => `\`${x}\``).join(' ');
const OUTCOME: Record<string, string> = {
  blackjack: '🃏 **Blackjack!** Pays 3:2.',
  win: '🎉 **You win!**',
  'dealer-bust': '💥 **Dealer bust! You win!**',
  push: '🤝 **Push.** Your bet came back.',
  lose: '💸 **Dealer wins.**',
  bust: '💥 **Bust!** Over 21.',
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
  balance: bigint;
  canDouble: boolean;
}

export function blackjackBox(g: BlackjackLike, c: Currency, dealerShown?: string[]): Box {
  const dealer = dealerShown ?? g.dealer;
  const you = handValue(g.player).total;
  const dealerLine = g.finished || dealerShown ? `${cards(dealer)} · **${handValue(dealer).total}**` : `${cards(dealer)} \`🂠\``;
  const body = [`<@${g.userId}> bet ${money(g.bet, c)}`, '', `**Dealer:** ${dealerLine}`, `**You:** ${cards(g.player)} · **${you}**`];
  const done = g.finished && !dealerShown;
  if (done && g.outcome) body.push('', OUTCOME[g.outcome] ?? '', g.paid > g.bet ? `+${money(g.paid - g.bet, c)}` : g.paid === g.bet ? '' : `−${money(g.bet, c)}`, '', balanceLine(g.balance, c));
  const id = (a: string) => `${BLACKJACK_PREFIX}${a}:${g.id}`;
  const buttons = g.finished
    ? []
    : [
        new ButtonBuilder().setCustomId(id('hit')).setLabel('Hit').setEmoji('🃏').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(id('stand')).setLabel('Stand').setEmoji('✋').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(id('double')).setLabel('Double').setEmoji('💰').setStyle(ButtonStyle.Success).setDisabled(!g.canDouble),
      ];
  return box('🃏 Blackjack', body.filter((l, i, all) => !(l === '' && all[i - 1] === '')).join('\n'), {
    accent: done ? outcomeAccent(g.paid, g.bet) : BLUE,
    buttons,
    footer: g.finished ? 'Play again with /blackjack' : 'Dealer stands on 17 · blackjack pays 3:2',
  });
}

/** The end of a hand: the dealer's cards turn over one at a time, then the result. */
export function blackjackRevealFrames(g: BlackjackLike & { dealerSteps: string[][] }, c: Currency): Box[] {
  if (!g.finished) return [blackjackBox(g, c)];
  const steps = g.dealerSteps.length > 1 ? g.dealerSteps.slice(0, -1) : [];
  return [...steps.map((d) => blackjackBox(g, c, d)), blackjackBox(g, c)];
}

// ---- Live leaderboard ----

export function boardMessage(rows: { userId: string; balance: bigint }[], c: Currency, casinoChannelId: string | null, fill: Fill): Box {
  const lines = richestLines(rows, c.name);
  const body = lines.length ? fill(lines.join('\n')) : `Nobody has any ${c.name} yet. Start with /daily and /work ♡`;
  const where = casinoChannelId ? `gamble in <#${casinoChannelId}>` : 'gamble with /coinflip /dice /slots /blackjack';
  return box(`${c.emoji} Richest in the server`, body, { footer: `updates by itself · /daily · /work · ${where}` });
}
