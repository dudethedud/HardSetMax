// /emoji: admins add several server emojis at once (docs/SPEC.md §15). Carter names
// them from the file names, shows the list, and adds them only after "Add all".
import { parseEmojiMentions } from '../../core/emojiNames.js';
import type { EmojiSource } from '../../services/emojis.js';
import { defineCommand } from './types.js';

export const EMOJI_UPLOADS = 10;
export const EMOJI_COPIES = 20;

export const emojiCommand = defineCommand({
  name: 'emoji',
  description: 'Add several server emojis at once, named for you',
  level: 'admin',
  build: (b) =>
    b
      .addSubcommand((s) => {
        s.setName('add').setDescription(`Upload up to ${EMOJI_UPLOADS} images; Carter names them from the file names`);
        for (let i = 1; i <= EMOJI_UPLOADS; i++) {
          s.addAttachmentOption((o) => o.setName(`image${i}`).setDescription(i === 1 ? 'An image (PNG, JPG, GIF or WebP, up to 256 KB)' : 'Another image').setRequired(i === 1));
        }
        return s.addBooleanOption((o) => o.setName('remove-white').setDescription('Remove white backgrounds (still PNG and JPG images)'));
      })
      .addSubcommand((s) =>
        s
          .setName('copy')
          .setDescription(`Copy up to ${EMOJI_COPIES} emojis from other servers: paste them in`)
          .addStringOption((o) => o.setName('emojis').setDescription('Paste the emojis here (you need Nitro to paste other servers’ emojis)').setRequired(true))
          .addBooleanOption((o) => o.setName('remove-white').setDescription('Remove white backgrounds (still emojis only)')),
      ),
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    let sources: EmojiSource[];
    let note = '';
    if (sub === 'add') {
      sources = [];
      for (let i = 1; i <= EMOJI_UPLOADS; i++) {
        const a = interaction.options.getAttachment(`image${i}`);
        if (a) sources.push({ label: a.name, url: a.url, size: a.size, contentType: a.contentType, animated: a.contentType === 'image/gif' });
      }
    } else {
      const found = parseEmojiMentions(interaction.options.getString('emojis', true));
      if (found.length > EMOJI_COPIES) note = `\n-# Only the first ${EMOJI_COPIES} are used; run it again for the rest.`;
      sources = found.slice(0, EMOJI_COPIES).map((e) => ({
        label: e.name,
        url: `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}`,
        size: null,
        contentType: null,
        animated: e.animated,
      }));
    }
    const reply = await ctx.emojis.preview(interaction.user.id, sources, { clearWhite: interaction.options.getBoolean('remove-white') ?? false });
    await interaction.editReply({ content: (reply.content + note).slice(0, 2000), components: reply.components, allowedMentions: { parse: [] } });
  },
});
