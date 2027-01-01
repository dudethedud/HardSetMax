import { describe, expect, it } from 'vitest';
import { EMOJI_NAME, cleanEmojiName, emojiSlots, groupEmojiName, parseEmojiMentions, suggestEmojiName } from './emojiNames.js';

describe('emoji names', () => {
  it('cleans file names into Discord’s rules', () => {
    expect(cleanEmojiName('Mint Heart (1).png')).toBe('mint_heart_1');
    expect(cleanEmojiName('boykisser-wave.gif')).toBe('boykisser_wave');
    expect(cleanEmojiName('femCheer.webp')).toBe('fem_cheer');
    expect(cleanEmojiName('__ok__.png')).toBe('ok');
  });

  it('adds the group prefix from keywords and drops the repeated word', () => {
    expect(groupEmojiName('mint_heart')).toBe('heart_mint');
    expect(groupEmojiName('boykisser_wave')).toBe('bk_wave');
    expect(groupEmojiName('boykisser')).toBe('bk_boykisser');
    expect(groupEmojiName('fem_cheer')).toBe('fem_cheer');
    expect(groupEmojiName('snowman')).toBe('xmas_snowman');
    expect(groupEmojiName('christmas_tree')).toBe('xmas_tree');
    expect(groupEmojiName('blue_star')).toBe('blue_star');
    expect(groupEmojiName('happy_dragon')).toBe('furry_happy_dragon');
    expect(groupEmojiName('thumbsup')).toBe('thumbsup');
  });

  it('keeps names valid and unique', () => {
    expect(suggestEmojiName('Mint Heart.png', ['HEART_mint'])).toBe('heart_mint_2');
    expect(suggestEmojiName('Mint Heart.png', ['heart_mint', 'heart_mint_2'])).toBe('heart_mint_3');
    expect(suggestEmojiName('!.png', [])).toBe('emoji');
    const long = suggestEmojiName('a'.repeat(40) + '.png', ['a'.repeat(32)]);
    expect(long).toMatch(EMOJI_NAME);
    expect(long.endsWith('_2')).toBe(true);
  });

  it('reads pasted server emojis once each', () => {
    expect(parseEmojiMentions('<:cry:11111111111111111> hi <a:wave:22222222222222222> <:cry:11111111111111111> :smile:')).toEqual([
      { animated: false, name: 'cry', id: '11111111111111111' },
      { animated: true, name: 'wave', id: '22222222222222222' },
    ]);
  });

  it('knows the slots per boost level', () => {
    expect([0, 1, 2, 3].map(emojiSlots)).toEqual([50, 100, 150, 250]);
  });
});
