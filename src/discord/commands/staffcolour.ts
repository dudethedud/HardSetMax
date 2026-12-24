// /staffcolour: members with the staff role make (or change, or delete) their own role:
// a name, a one- or two-colour gradient and an icon, right below the staff role
// (docs/SPEC.md §13). Shown to everyone, but only staff can use it (checked in the
// service); admins can also limit who sees it in Server Settings → Integrations.
import { defineCommand } from './types.js';

export const staffcolourCommand = defineCommand({
  name: 'staffcolour',
  description: 'Staff: make your own role with a gradient colour and an icon',
  level: 'everyone',
  build: (b) =>
    b
      .addSubcommand((s) =>
        s
          .setName('set')
          .setDescription('Make your staff role, or change it')
          .addStringOption((o) => o.setName('name').setDescription('The role name').setRequired(true).setMaxLength(100))
          .addStringOption((o) => o.setName('colour').setDescription('Hex colour, e.g. #ff77aa').setRequired(true).setMaxLength(7))
          .addStringOption((o) => o.setName('colour2').setDescription('Second colour for a gradient, e.g. #a8d8f0').setMaxLength(7))
          .addStringOption((o) => o.setName('emoji').setDescription('Icon: one emoji, like 🌸, or a server emoji').setMaxLength(64))
          .addAttachmentOption((o) => o.setName('image').setDescription('Or upload the icon (PNG, JPG or WebP, 256 KB max)')),
      )
      .addSubcommand((s) => s.setName('remove').setDescription('Delete your staff role')),
  async execute(interaction, ctx) {
    const reply = (text: string) => interaction.editReply({ content: text, allowedMentions: { parse: [] } });
    if (interaction.options.getSubcommand() === 'remove') return void (await reply(await ctx.staffRoles.removeOwn(interaction.member)));
    const image = interaction.options.getAttachment('image');
    await reply(
      await ctx.staffRoles.upsert(interaction.member, {
        name: interaction.options.getString('name', true),
        colour: interaction.options.getString('colour', true),
        colour2: interaction.options.getString('colour2'),
        emoji: interaction.options.getString('emoji'),
        image: image ? { url: image.url, size: image.size } : null,
      }),
    );
  },
});
