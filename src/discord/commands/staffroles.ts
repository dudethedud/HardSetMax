// /staffroles: admins set up staff colour roles (docs/SPEC.md §13).
import { defineCommand } from './types.js';

export const staffrolesCommand = defineCommand({
  name: 'staffroles',
  description: 'Staff colour roles: which role counts as staff, and who has one',
  level: 'admin',
  build: (b) =>
    b
      .addSubcommand((s) =>
        s
          .setName('staff-role')
          .setDescription('The role whose members can make their own role (theirs go right below it)')
          .addRoleOption((o) => o.setName('role').setDescription('The staff role (must be below Carter’s role)').setRequired(true)),
      )
      .addSubcommand((s) => s.setName('list').setDescription('Who has a staff role'))
      .addSubcommand((s) => s.setName('sweep').setDescription('Delete roles of anyone no longer staff now (normally automatic)')),
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const reply = (text: string) => interaction.editReply({ content: text, allowedMentions: { parse: [] } });
    if (sub === 'staff-role') return void (await reply(await ctx.staffRoles.setStaffRole(interaction.options.getRole('role', true))));
    if (sub === 'list') {
      const staff = ctx.staffRoles.staffRoleId;
      const rows = [...ctx.staffRoles.roles].map(([userId, roleId]) => `• <@${userId}> → <@&${roleId}>`);
      return void (await reply([`**Staff role:** ${staff ? `<@&${staff}>` : 'not set (use `/staffroles staff-role`)'}`, rows.length ? rows.join('\n') : 'Nobody has made a staff role yet.'].join('\n')));
    }
    const { checked } = await ctx.staffRoles.sweep(interaction.guild);
    return void (await reply(`✅ Checked ${checked} staff role(s).`));
  },
});
