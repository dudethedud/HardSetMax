import { describe, expect, it } from 'vitest';
import { MessageFlags } from 'discord.js';
import { JOBS, TITLES } from '../core/economy.js';
import {
  COLOURS,
  bagBox,
  blackjackBox,
  blackjackRevealFrames,
  boardMessage,
  coinflipFrames,
  dailyBox,
  diceFrames,
  profileBox,
  shopBox,
  slotsFrames,
  workBox,
  type Box,
} from './economyUi.js';

const c = { name: 'pawcoins', emoji: '🪙' };
const fill = (t: string) => t.replace(/\{(\w+)\|([^}]*)\}/g, (_, _n: string, f: string) => f);
type Node = { type?: number; content?: string; components?: Node[]; accent_color?: number; custom_id?: string; disabled?: boolean; label?: string; accessory?: Node; media?: { url: string } };
const json = (b: Box) => b.components[0]!.toJSON() as unknown as Node;
/** All the text in a panel, in order ('---' for dividers). */
function text(b: Box): string {
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n.type === 14) out.push('---');
    if (n.content !== undefined) out.push(n.content);
    n.components?.forEach(walk);
  };
  walk(json(b));
  return out.join('\n');
}
/** Every button / select custom ID in a panel. */
function ids(b: Box): { id: string; disabled: boolean; label?: string }[] {
  const out: { id: string; disabled: boolean; label?: string }[] = [];
  const walk = (n: Node) => {
    if (n.custom_id) out.push({ id: n.custom_id, disabled: !!n.disabled, label: n.label });
    if (n.accessory) walk(n.accessory);
    n.components?.forEach(walk);
  };
  walk(json(b));
  return out;
}

describe('economy panels', () => {
  it('are components v2, in the soft style (lowercase heading with sparkles, pastel accent)', () => {
    const frames = coinflipFrames({ bet: 1000n, side: 'heads', result: 'heads', win: true, paid: 2000n, balance: 3000n }, c, fill);
    expect(frames[0]!.flags).toBe(MessageFlags.IsComponentsV2);
    expect(text(frames[0]!).split('\n')[0]).toBe('## 🪙 coinflip ✧˚₊');
    expect(json(frames[2]!).accent_color).toBe(COLOURS.mint);
  });

  it('wallet: avatar beside the big balance, title, rank, streak and job progress', () => {
    const b = profileBox('1', 'https://cdn.example/avatar.png', { balance: 1_250_000_000_000n, rank: 1, job: JOBS[4]!, next: JOBS[5]!, shifts: 120, streak: 5, title: TITLES[3]! }, c);
    const t = text(b);
    expect(t).toContain('<@1>\n*👑 casino king*\n# 1.25T 🪙\n-# 1,250,000,000,000 pawcoins');
    expect(t).toContain('🏆 rank **#1**  ・  🔥 streak **5** days');
    expect(t).toContain('-# 80 more shifts → 🎬 streamer');
    expect(JSON.stringify(json(b))).toContain('https://cdn.example/avatar.png');
  });

  it('daily and work: the big +amount; items that helped; the energy drink button on a break', () => {
    expect(text(dailyBox({ ok: true, reward: 11_000n, streak: 2, balance: 21_000n, saved: true }, c))).toContain('# +11K 🪙\n🔥 streak **2** days\n🔥 your **streak saver** kept your streak alive!');
    const shift = workBox({ ok: true, job: JOBS[0]!, pay: 1_400n, shifts: 3, promotedTo: null, next: JOBS[1]!, balance: 5_000n, charm: true, energy: true }, c);
    expect(text(shift)).toContain('# +1.4K 🪙\n🍀 your **lucky charm** doubled it!\n☕ the **energy drink** skipped your break');
    const onBreak = workBox({ ok: false, nextAt: new Date(0), energyLeft: 2 }, c, '42');
    expect(ids(onBreak)).toEqual([{ id: 'eco:energy:42', disabled: false, label: 'drink an energy drink (2)' }]);
    expect(ids(workBox({ ok: false, nextAt: new Date(0), energyLeft: 0 }, c, '42'))).toEqual([]);
  });

  it('coinflip spins, then lands; insurance shows when it pays back', () => {
    const frames = coinflipFrames({ bet: 2_500_000n, side: 'heads', result: 'tails', win: false, paid: 0n, insured: 1_250_000n, balance: 1_250_000n }, c, fill);
    expect(frames).toHaveLength(3);
    expect(text(frames[0]!)).toContain('# 🪙\n*flipping…*');
    expect(text(frames[2]!)).toContain('# 🌑 tails!\n💸 you lost **2.5M** 🪙 pawcoins\n🛡️ your **insurance** paid back **1.25M** 🪙 pawcoins');
    expect(json(frames[2]!).accent_color).toBe(COLOURS.rose);
  });

  it('dice tumble, then show the real roll', () => {
    const frames = diceFrames({ bet: 1000n, you: 6, bot: 2, outcome: 'win', paid: 2000n, balance: 5000n }, c, fill, () => 0);
    expect(frames).toHaveLength(3);
    expect(text(frames[2]!)).toContain('# ⚅  ⚔️  ⚁');
    expect(text(frames[2]!)).toContain('you rolled **6**, carter rolled **2**\n🎉 you won **1K** 🪙 pawcoins!');
  });

  it('slot reels stop one at a time; a jackpot glows butter-yellow', () => {
    const frames = slotsFrames({ bet: 1000n, reels: ['7️⃣', '7️⃣', '7️⃣'], label: 'JACKPOT 7️⃣7️⃣7️⃣ ×25', paid: 25_000n, balance: 25_000n }, c, fill);
    expect(frames.map((f) => /# (.*┃.*)/.exec(text(f))![1])).toEqual(['🔄 ┃ 🔄 ┃ 🔄', '7️⃣ ┃ 🔄 ┃ 🔄', '7️⃣ ┃ 7️⃣ ┃ 🔄', '7️⃣ ┃ 7️⃣ ┃ 7️⃣']);
    expect(json(frames[3]!).accent_color).toBe(COLOURS.butter);
  });

  it('blackjack: hidden hole card and buttons while playing; the dealer reveals card by card', () => {
    const playing = { id: 7, userId: '1', bet: 1000n, player: ['10♠', '6♥'], dealer: ['9♦'], finished: false, outcome: null, paid: 0n, balance: 0n, canDouble: true };
    const b = blackjackBox(playing, c);
    expect(text(b)).toContain('**dealer**\n`9♦` `🂠`\n\n**you**\n`10♠` `6♥`  ·  **16**');
    expect(ids(b).map((x) => x.id)).toEqual(['bj:hit:7', 'bj:stand:7', 'bj:double:7']);
    const done = { ...playing, player: ['10♠', '9♥'], dealer: ['10♦', '6♣', 'K♠'], finished: true, outcome: 'dealer-bust', paid: 2000n, balance: 2000n, canDouble: false, dealerSteps: [['10♦', '6♣'], ['10♦', '6♣', 'K♠']] };
    const frames = blackjackRevealFrames(done, c);
    expect(frames).toHaveLength(2);
    expect(text(frames[0]!)).toContain('`10♦` `6♣`  ·  **16**');
    expect(text(frames[1]!)).toContain('### 💥 dealer bust, you win!');
    expect(ids(frames[1]!)).toEqual([]);
  });

  it('shop: whose it is, tabs, one row per thing with a buy button beside it; unaffordable and owned are greyed out', () => {
    const d = { balance: 60_000n, items: new Map([['charm', 2], ['title:star', 1]]), wearing: TITLES[0]!, roles: [{ roleId: '55', price: 50_000_000_000n, blurb: 'shiny', owned: false }] };
    const items = shopBox('items', d, c, '42', { ok: true, text: 'bought 🍀 **lucky charm**!' });
    expect(text(items)).toContain("## 🛍️ the shop ✧˚₊\n-# <@42>'s wallet: 🪙 **60K** pawcoins\n✅ bought 🍀 **lucky charm**!");
    expect(text(items)).toContain('**🍀 lucky charm**  ・  🪙 `50K`\n-# your next /work pays 2× · you have 2');
    const b = ids(items);
    expect(b.slice(0, 3)).toEqual([
      { id: 'shop:42:tab:items', disabled: true, label: 'items' },
      { id: 'shop:42:tab:titles', disabled: false, label: 'titles' },
      { id: 'shop:42:tab:roles', disabled: false, label: 'roles' },
    ]);
    expect(b.find((x) => x.id === 'shop:42:buy:item:charm')).toEqual({ id: 'shop:42:buy:item:charm', disabled: false, label: 'buy' });
    expect(b.find((x) => x.id === 'shop:42:buy:item:insurance')!.disabled).toBe(true); // 1M > 60K
    const titles = shopBox('titles', d, c, '42');
    expect(text(titles)).toContain('**🌟 rising star**  ・  🪙 `1M`\n-# wearing ✓');
    expect(ids(titles).find((x) => x.id === 'shop:42:buy:title:star')).toEqual({ id: 'shop:42:buy:title:star', disabled: true, label: 'owned' });
    expect(text(shopBox('roles', d, c, '42'))).toContain('<@&55>  ・  🪙 `50B`\n-# shiny');
    expect(text(shopBox('roles', { ...d, roles: [] }, c, '42'))).toContain('no roles for sale yet ♡');
  });

  it('bag: item counts and a menu to wear a title', () => {
    const b = bagBox({ balance: 5n, items: new Map([['energy', 3], ['title:king', 1]]), titles: [TITLES[3]!], wearing: null }, c, '42');
    expect(text(b)).toContain('☕ **energy drink** × 3');
    expect(ids(b).map((x) => x.id)).toEqual(['inv:title:42']);
    expect(text(bagBox({ balance: 0n, items: new Map(), titles: [], wearing: null }, c, '42'))).toContain('nothing yet ♡');
  });

  it('the live leaderboard', () => {
    const b = boardMessage([{ userId: '1', balance: 1_250_000_000_000n, title: 'king' }], c, '555', fill);
    expect(text(b)).toBe('## 🪙 richest in the server ✧˚₊\n---\n🥇 <@1> 👑 - **1.25T** pawcoins\n---\n-# updates by itself · /daily · /work · /shop · gamble in <#555>');
    expect(text(boardMessage([], c, null, fill))).toContain('nobody has any pawcoins yet ♡');
  });
});
