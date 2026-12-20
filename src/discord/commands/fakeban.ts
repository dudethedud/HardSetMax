// /fakeban: admins manage the fake .ban prank's banner GIFs (docs/SPEC.md §13).
import { downloadBanner } from '../../services/banner.js';
import { MAX_FAKE_BAN_BANNERS } from '../../services/fakeBan.js';
import { defineCommand } from './types.js';

export const fakebanCommand = defineCommand({
  name: 'fakeban',
  description: 'The fake .ban prank: its banner GIFs (one is picked at random for each ban)',
  level: 'admin',
  build: (b) =>
    b
      .addSubcommand((s) =>
        s
          .setName('banner-add')
          .setDescription(`Add a banner GIF or image (up to ${MAX_FAKE_BAN_BANNERS}, 8 MB each)`)
          .addAttachmentOption((o) => o.setName('image').setDescription('A GIF, PNG, JPG or WebP').setRequired(true)),
      )
      .addSubcommand((s) => s.setName('banners').setDescription('How many banners there are'))
      .addSubcommand((s) => s.setName('banner-clear').setDescription('Remove all the banners')),
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const reply = (text: string) => interaction.editReply({ content: text, allowedMentions: { parse: [] } });
    if (sub === 'banner-add') {
      const file = interaction.options.getAttachment('image', true);
      const got = await downloadBanner(file.url, file.size);
      return void (await reply(got.ok ? await ctx.fakeBan.addBanner(got.banner) : `❌ ${got.error}`));
    }
    if (sub === 'banners') {
      const count = await ctx.fakeBan.bannerCount();
      return void (await reply(count ? `🖼️ ${count} banner(s); each \`.ban\` picks one at random.` : 'No banners yet. Add one with `/fakeban banner-add`.'));
    }
    const removed = await ctx.fakeBan.clearBanners();
    return void (await reply(`✅ Removed ${removed} banner(s).`));
  },
});
