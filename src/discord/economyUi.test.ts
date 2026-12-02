import { describe, expect, it } from 'vitest';
import { MessageFlags } from 'discord.js';
import { blackjackBox, blackjackRevealFrames, boardMessage, coinflipFrames, diceFrames, slotsFrames, type Box } from './economyUi.js';

const c = { name: 'pawcoins', emoji: '🪙' };
const fill = (t: string) => t.replace(/\{(\w+)\|([^}]*)\}/g, (_, _n: string, f: string) => f);
/** All the text in a box, one display per line ('---' for the divider). */
const text = (b: Box) => b.components.flatMap((x) => (x.toJSON() as { components: { content?: string }[] }).components.map((y) => y.content ?? '---')).join('\n');

describe('economy boxes', () => {
  it('everything is a components v2 box', () => {
    const [frame] = coinflipFrames({ bet: 1000n, side: 'heads', result: 'heads', win: true, paid: 2000n, balance: 3000n }, c, fill);
    expect(frame!.flags).toBe(MessageFlags.IsComponentsV2);
  });

  it('coinflip animates, then lands', () => {
    const frames = coinflipFrames({ bet: 2_500_000n, side: 'heads', result: 'tails', win: false, paid: 0n, balance: 0n }, c, fill);
    expect(frames).toHaveLength(3);
    expect(text(frames[0]!)).toContain('flipping…');
    expect(text(frames[2]!)).toContain('🌑 **Tails!**');
    expect(text(frames[2]!)).toContain('💸 You lost **2.5M** 🪙 pawcoins.');
  });

  it('dice tumble, then show the real roll', () => {
    const frames = diceFrames({ bet: 1000n, you: 6, bot: 2, outcome: 'win', paid: 2000n, balance: 5000n }, c, fill, () => 0);
    expect(frames).toHaveLength(3);
    expect(text(frames[2]!)).toContain('⚅ **6**');
    expect(text(frames[2]!)).toContain('🎉 You won **1K** 🪙 pawcoins!');
  });

  it('slots reels stop one at a time', () => {
    const frames = slotsFrames({ bet: 1000n, reels: ['7️⃣', '7️⃣', '7️⃣'], label: 'JACKPOT 7️⃣7️⃣7️⃣ ×25', paid: 25_000n, balance: 25_000n }, c, fill);
    expect(frames.map((f) => text(f).match(/║ (.*) ║/)![1])).toEqual(['🔄  🔄  🔄', '7️⃣  🔄  🔄', '7️⃣  7️⃣  🔄', '7️⃣  7️⃣  7️⃣']);
    expect(text(frames[3]!)).toContain('JACKPOT');
  });

  it('blackjack: hidden hole card and buttons while playing; reveal frames at the end', () => {
    const playing = { id: 7, userId: '1', bet: 1000n, player: ['10♠', '6♥'], dealer: ['9♦'], finished: false, outcome: null, paid: 0n, balance: 0n, canDouble: true };
    const b = blackjackBox(playing, c);
    expect(text(b)).toContain('`9♦` `🂠`');
    const json = JSON.stringify(b.components[0]!.toJSON());
    expect(json).toContain('bj:hit:7');
    expect(json).toContain('bj:stand:7');
    expect(json).toContain('bj:double:7');

    const done = { ...playing, player: ['10♠', '9♥'], dealer: ['10♦', '6♣', 'K♠'], finished: true, outcome: 'dealer-bust', paid: 2000n, balance: 2000n, canDouble: false, dealerSteps: [['10♦', '6♣'], ['10♦', '6♣', 'K♠']] };
    const frames = blackjackRevealFrames(done, c);
    expect(frames).toHaveLength(2);
    expect(text(frames[0]!)).toContain('`10♦` `6♣` · **16**');
    expect(text(frames[1]!)).toContain('Dealer bust');
    expect(JSON.stringify(frames[1]!.components[0]!.toJSON())).not.toContain('bj:hit');
  });

  it('the live leaderboard box', () => {
    const b = boardMessage([{ userId: '1', balance: 1_250_000_000_000n }], c, '555', fill);
    expect(text(b)).toBe('### 🪙 Richest in the server\n---\n🥇 <@1> - **1.25T** pawcoins\n-# updates by itself · /daily · /work · gamble in <#555>');
    expect(text(boardMessage([], c, null, fill))).toContain('Nobody has any pawcoins yet');
  });
});
