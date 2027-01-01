// The one global interaction handler. Menu dropdowns use fixed custom IDs
// ("colours:menu:<id>"), so they keep working after restarts.
import { MessageFlags, PermissionFlagsBits, type AutocompleteInteraction, type ButtonInteraction, type ChatInputCommandInteraction, type Interaction, type StringSelectMenuInteraction } from 'discord.js';
import { ACCESS_DENIED, checkAccess, type AccessLevel, type AccessResult } from '../core/access.js';
import { MENU_SELECT_PREFIX } from '../services/colourMenus.js';
import { DONATE_BUTTON_ID } from '../services/donations.js';
import { CHECKIN_STOP_ID } from '../services/dm.js';
import { BUMP_DONE_BUTTON_ID, BUMP_LEFT_SELECT_ID } from '../services/bump.js';
import { EMOJI_BUTTON_PREFIX } from '../services/emojis.js';
import { OPTED_OUT_TEXT } from './commands/checkins.js';
import { COMMANDS_BY_NAME } from './commands/index.js';
import type { AppContext } from './commands/types.js';

function accessOf(interaction: ChatInputCommandInteraction | AutocompleteInteraction | ButtonInteraction, level: AccessLevel, ctx: AppContext): AccessResult {
  return checkAccess(level, {
    guildId: interaction.guildId,
    expectedGuildId: ctx.env.GUILD_ID,
    isOwner: interaction.guild?.ownerId === interaction.user.id,
    isAdministrator: interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false,
    canManageServer: interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ?? false,
  });
}

export async function handleInteraction(interaction: Interaction, ctx: AppContext): Promise<void> {
  if (interaction.isStringSelectMenu() && interaction.customId === BUMP_LEFT_SELECT_ID) return handleBumpLeft(interaction, ctx);
  if (interaction.isStringSelectMenu()) return handleMenuPick(interaction, ctx);
  if (interaction.isButton()) return handleButton(interaction, ctx);
  if (interaction.isAutocomplete()) return handleAutocomplete(interaction, ctx);
  if (!interaction.isChatInputCommand()) return;

  const command = COMMANDS_BY_NAME.get(interaction.commandName);
  if (!command || !interaction.inCachedGuild()) {
    await interaction.reply({ content: 'Unknown command.', flags: MessageFlags.Ephemeral });
    return;
  }
  const check = accessOf(interaction, command.level, ctx);
  if (!check.ok) {
    ctx.log.warn({ userId: interaction.user.id, command: interaction.commandName, reason: check.reason }, 'command denied');
    await interaction.reply({ content: ACCESS_DENIED[check.reason], flags: MessageFlags.Ephemeral });
    return;
  }
  // Answer Discord first, so slow work (banner downloads, posting) never hits the 3-second limit.
  await interaction.deferReply(command.ephemeral?.(interaction, ctx) === false ? {} : { flags: MessageFlags.Ephemeral });
  try {
    await command.execute(interaction, ctx);
  } catch (err) {
    ctx.log.error({ err, command: interaction.commandName }, 'command failed');
    await interaction.editReply('❌ Something went wrong. Details are in the bot logs.').catch(() => undefined);
  }
}

async function handleAutocomplete(interaction: AutocompleteInteraction, ctx: AppContext): Promise<void> {
  const command = COMMANDS_BY_NAME.get(interaction.commandName);
  // Nothing is suggested to people who can't run the command.
  if (!command?.autocomplete || !interaction.inCachedGuild() || !accessOf(interaction, command.level, ctx).ok) {
    await interaction.respond([]).catch(() => undefined);
    return;
  }
  try {
    const choices = await command.autocomplete(interaction, ctx);
    await interaction.respond(choices.slice(0, 25).map((c) => ({ ...c, name: c.name.slice(0, 100) })));
  } catch (err) {
    ctx.log.warn({ err }, 'autocomplete failed');
    await interaction.respond([]).catch(() => undefined);
  }
}

/** The donation panel's Donate button (the member's code and the Ko-fi link, privately), "Stop these DMs" in check-in DMs, and "I bumped" on bump reminders. */
async function handleButton(interaction: ButtonInteraction, ctx: AppContext): Promise<void> {
  if (interaction.customId === CHECKIN_STOP_ID) return handleCheckinStop(interaction, ctx);
  if (interaction.customId.startsWith(EMOJI_BUTTON_PREFIX)) return handleEmojiButton(interaction, ctx);
  if (interaction.customId === BUMP_DONE_BUTTON_ID && interaction.inCachedGuild() && interaction.guildId === ctx.env.GUILD_ID) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      await interaction.editReply({ ...(await ctx.bump.tapBumped(interaction.user.id)), allowedMentions: { parse: [] } });
    } catch (err) {
      ctx.log.error({ err }, 'bump button failed');
      await interaction.editReply('❌ Something went wrong. Please try again.').catch(() => undefined);
    }
    return;
  }
  if (interaction.customId !== DONATE_BUTTON_ID || !interaction.inCachedGuild() || interaction.guildId !== ctx.env.GUILD_ID) {
    await interaction.reply({ content: 'This button no longer works.', flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    await interaction.editReply({ ...(await ctx.donations.donateReply(interaction.user.id)), allowedMentions: { parse: [] } });
  } catch (err) {
    ctx.log.error({ err }, 'donate button failed');
    await interaction.editReply('❌ Something went wrong. Please try again.').catch(() => undefined);
  }
}

/** "Stop these DMs" under a check-in DM (works in DMs, and after restarts). */
/** /emoji's Add all / Cancel: admins only (re-checked here), and only whoever ran the command. */
async function handleEmojiButton(interaction: ButtonInteraction, ctx: AppContext): Promise<void> {
  const check = accessOf(interaction, 'admin', ctx);
  if (!check.ok) {
    await interaction.reply({ content: ACCESS_DENIED[check.reason], flags: MessageFlags.Ephemeral }).catch(() => undefined);
    return;
  }
  await interaction.deferUpdate();
  try {
    const progress = async (text: string) => void (await interaction.editReply({ content: text, components: [] }));
    const text = await ctx.emojis.press(interaction.customId, interaction.user.id, progress);
    await interaction.editReply({ content: text, components: [], allowedMentions: { parse: [] } });
  } catch (err) {
    ctx.log.error({ err }, 'emoji button failed');
    await interaction.editReply({ content: 'Something went wrong. Check the server’s emoji list before trying again.', components: [] }).catch(() => undefined);
  }
}

async function handleCheckinStop(interaction: ButtonInteraction, ctx: AppContext): Promise<void> {
  try {
    await ctx.checkins.setOptOut(interaction.user.id, true, 'button');
    await interaction.reply({ content: OPTED_OUT_TEXT, ...(interaction.inGuild() ? { flags: MessageFlags.Ephemeral } : {}) });
    // Take the button off the DM so it isn't tapped twice.
    if (!interaction.inGuild()) await interaction.message.edit({ components: [] }).catch(() => undefined);
  } catch (err) {
    ctx.log.error({ err }, 'check-in opt-out failed');
    await interaction.reply({ content: '❌ Something went wrong. Try /checkins off in the server.' }).catch(() => undefined);
  }
}

/** The "how many quick bumps are left?" dropdown under a private "I bumped" reply. */
async function handleBumpLeft(interaction: StringSelectMenuInteraction, ctx: AppContext): Promise<void> {
  if (!interaction.inCachedGuild() || interaction.guildId !== ctx.env.GUILD_ID) return;
  try {
    const value = interaction.values[0];
    const text = await ctx.bump.setQuickLeft(value === undefined || value === 'unknown' ? null : Number(value), 'member');
    await interaction.update({ content: text, components: [], allowedMentions: { parse: [] } });
  } catch (err) {
    ctx.log.error({ err }, 'bump quick-left pick failed');
    await interaction.reply({ content: '❌ Something went wrong. Please try again.', flags: MessageFlags.Ephemeral }).catch(() => undefined);
  }
}

/** A member picked from a colour menu. */
async function handleMenuPick(interaction: StringSelectMenuInteraction, ctx: AppContext): Promise<void> {
  const menuId = interaction.customId.startsWith(MENU_SELECT_PREFIX) ? Number(interaction.customId.slice(MENU_SELECT_PREFIX.length)) : NaN;
  if (!Number.isInteger(menuId) || !interaction.inCachedGuild() || interaction.guildId !== ctx.env.GUILD_ID) {
    await interaction.reply({ content: 'This menu no longer works.', flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const reply = await ctx.colours.pick(interaction.member, menuId, interaction.values[0] ?? '');
    await interaction.editReply({ content: reply, allowedMentions: { parse: [] } });
  } catch (err) {
    ctx.log.error({ err, menuId }, 'colour pick failed');
    await interaction.editReply('❌ Something went wrong. Please try again.').catch(() => undefined);
  }
  // Clear the dropdown's selection so the same colour can be picked again later.
  await interaction.message.edit({ components: interaction.message.components }).catch(() => undefined);
}
