// /bump: admins set up DISBOARD bump reminders (docs/SPEC.md §14).
import { ChannelType } from 'discord.js';
import { defineCommand } from './types.js';

export const bumpCommand = defineCommand({
  name: 'bump',
  description: 'DISBOARD bump reminders: where they go and who they ping',
  level: 'admin',
  build: (b) =>
    b
      .addSubcommand((s) =>
        s
          .setName('setup')
          .setDescription('Where to post bump reminders, and who to ping')
          .addChannelOption((o) => o.setName('channel').setDescription('e.g. #bump').addChannelTypes(ChannelType.GuildText).setRequired(true))
          .addRoleOption((o) => o.setName('role').setDescription('Role to ping (leave out for no ping)')),
      )
      .addSubcommand((s) =>
        s
          .setName('quick-left')
          .setDescription('Set how many DISBOARD Pro quick bumps are left (0 = all used)')
          .addIntegerOption((o) => o.setName('count').setDescription('Quick bumps left, from DISBOARD’s message').setMinValue(0).setMaxValue(12).setRequired(true)),
      )
      .addSubcommand((s) => s.setName('now').setDescription('Post a bump reminder right now'))
      .addSubcommand((s) => s.setName('status').setDescription('The next reminder and quick bumps left'))
      .addSubcommand((s) => s.setName('off').setDescription('Stop bump reminders')),
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const reply = (text: string) => interaction.editReply({ content: text, allowedMentions: { parse: [] } });
    if (sub === 'setup') {
      const channel = interaction.options.getChannel('channel', true);
      return void (await reply(await ctx.bump.setup(channel.id, interaction.options.getRole('role'))));
    }
    if (sub === 'off') return void (await reply(await ctx.bump.off()));
    if (sub === 'quick-left') return void (await reply(await ctx.bump.setQuickLeft(interaction.options.getInteger('count', true), 'admin')));
    if (sub === 'now') return void (await reply(await ctx.bump.remindNow()));
    return void (await reply(ctx.bump.status()));
  },
});
