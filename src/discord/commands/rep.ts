// /rep: admins set up repping (docs/SPEC.md §12), which replaces the roletag bot.
import { perkLines } from '../../core/rep.js';
import { defineCommand } from './types.js';

export const repCommand = defineCommand({
  name: 'rep',
  description: 'Repping the server: the role for the server tag or .gg/femboii status, and the welcome guide',
  level: 'admin',
  build: (b) =>
    b
      .addSubcommand((s) =>
        s
          .setName('role')
          .setDescription('The repping role Carter gives and takes (also unlocks colours)')
          .addRoleOption((o) => o.setName('role').setDescription('An existing role, below the bot, without mod/admin powers').setRequired(true)),
      )
      .addSubcommand((s) =>
        s
          .setName('perks')
          .setDescription('The perks listed in the welcome guide (separate them with |)')
          .addStringOption((o) => o.setName('perks').setDescription('e.g. custom colours | image perms | 2x daily').setRequired(true).setMaxLength(1000)),
      )
      .addSubcommand((s) =>
        s
          .setName('tag-server-add')
          .setDescription("Another server whose tag also gives the repping role (e.g. your exclusives server)")
          .addStringOption((o) => o.setName('server_id').setDescription('That server’s ID (right-click its icon → Copy Server ID)').setRequired(true).setMinLength(17).setMaxLength(20)),
      )
      .addSubcommand((s) =>
        s
          .setName('tag-server-remove')
          .setDescription('Stop counting another server’s tag')
          .addStringOption((o) => o.setName('server_id').setDescription('That server’s ID').setRequired(true).setMinLength(17).setMaxLength(20)),
      )
      .addSubcommand((s) => s.setName('status').setDescription('How repping is set up, and who reps right now'))
      .addSubcommand((s) => s.setName('test-guide').setDescription('Show the welcome guide (only you see it)'))
      .addSubcommand((s) => s.setName('sweep').setDescription('Check everyone now (normally automatic every hour)')),
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const reply = (text: string) => interaction.editReply({ content: text, allowedMentions: { parse: [] } });
    if (sub === 'role') {
      const role = interaction.options.getRole('role', true);
      // It also unlocks the colour menus.
      const added = await ctx.colours.addUnlockRole(role);
      if (added.startsWith('❌')) return void (await reply(added));
      await ctx.rep.setRole(role.id);
      await reply(`✅ <@&${role.id}> is the repping role. Carter gives it for the server tag or \`.gg/femboii\` in a status, and it unlocks colours.\nChecking everyone now… after that it's instant.`);
      const { checked } = await ctx.rep.sweep(interaction.guild);
      return void (await reply(`✅ <@&${role.id}> is the repping role. Carter gives it for the server tag or \`.gg/femboii\` in a status, and it unlocks colours.\nChecked ${checked} members; from now on it's instant. You can remove the roletag bot.`));
    }
    if (sub === 'perks') {
      const perks = interaction.options.getString('perks', true);
      await ctx.rep.setPerks(perks);
      return void (await reply(`✅ The welcome guide lists ${perkLines(perks).length} perk(s). See it with \`/rep test-guide\`.`));
    }
    if (sub === 'tag-server-add' || sub === 'tag-server-remove') {
      const id = interaction.options.getString('server_id', true).trim();
      if (!/^\d{17,20}$/.test(id)) return void (await reply('❌ That isn’t a server ID. Turn on Developer Mode (User Settings → Advanced), right-click the server icon → **Copy Server ID**.'));
      if (sub === 'tag-server-remove') return void (await reply((await ctx.rep.removeTagServer(id)) ? `✅ Tags from server \`${id}\` no longer count. Anyone who only had that tag loses the repping role after 10 minutes.` : '❌ That server isn’t on the list.'));
      const r = await ctx.rep.addTagServer(id);
      if (!r.ok) return void (await reply(`❌ ${r.error}`));
      await reply(`✅ Wearing the tag of server \`${id}\` now gives the repping role too. Checking everyone…`);
      const { checked } = await ctx.rep.sweep(interaction.guild);
      return void (await reply(`✅ Wearing the tag of server \`${id}\` now gives the repping role too. Checked ${checked} members.`));
    }
    if (sub === 'test-guide') return void (await interaction.editReply({ ...(await ctx.rep.guideMessage(interaction.guild)), allowedMentions: { parse: [] } }));
    if (sub === 'sweep') {
      const { checked } = await ctx.rep.sweep(interaction.guild);
      return void (await reply(checked ? `✅ Checked ${checked} members.` : '❌ Set the repping role first with `/rep role`, or removals are paused (see the log channel).'));
    }
    const s = await ctx.rep.settings();
    const n = ctx.rep.counts(interaction.guild);
    await reply(
      [
        `**Repping role:** ${s.roleId ? `<@&${s.roleId}>` : 'not set (use `/rep role`)'}`,
        `**Perks:** ${perkLines(s.perks).length || 'none set (use `/rep perks`)'}`,
        `**Tags that count:** this server${s.tagGuildIds.length ? ` + ${s.tagGuildIds.map((g) => `\`${g}\``).join(', ')}` : ' (add others with `/rep tag-server-add`)'}`,
        `**Right now:** ${n.withRole} have the role · ${n.tag} wear the server tag · ${n.status} have \`.gg/femboii\` in their status (online members only)`,
      ].join('\n'),
    );
  },
});
