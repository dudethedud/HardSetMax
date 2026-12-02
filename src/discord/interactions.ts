// The one global interaction handler. Menu dropdowns use fixed custom IDs
// ("colours:menu:<id>"), so they keep working after restarts.
import { MessageFlags, PermissionFlagsBits, type AutocompleteInteraction, type ButtonInteraction, type ChatInputCommandInteraction, type Interaction, type StringSelectMenuInteraction } from 'discord.js';
import { ACCESS_DENIED, checkAccess, type AccessLevel, type AccessResult } from '../core/access.js';
import { MENU_SELECT_PREFIX } from '../services/colourMenus.js';
import { DONATE_BUTTON_ID } from '../services/donations.js';
import { CHECKIN_STOP_ID } from '../services/dm.js';
import { OPTED_OUT_TEXT } from './commands/checkins.js';
import { animation } from './commands/economy.js';
import { BLACKJACK_PREFIX, blackjackBox, blackjackRevealFrames } from './economyUi.js';
import { COMMANDS_BY_NAME } from './commands/index.js';
import type { AppContext } from './commands/types.js';

function accessOf(interaction: ChatInputCommandInteraction | AutocompleteInteraction, level: AccessLevel, ctx: AppContext): AccessResult {
  return checkAccess(level, {
    guildId: interaction.guildId,
    expectedGuildId: ctx.env.GUILD_ID,
    isOwner: interaction.guild?.ownerId === interaction.user.id,
    isAdministrator: interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false,
    canManageServer: interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ?? false,
  });
}

export async function handleInteraction(interaction: Interaction, ctx: AppContext): Promise<void> {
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

/** The donation panel's Donate button (the member's code and the Ko-fi link, privately), and "Stop these DMs" in check-in DMs. */
async function handleButton(interaction: ButtonInteraction, ctx: AppContext): Promise<void> {
  if (interaction.customId === CHECKIN_STOP_ID) return handleCheckinStop(interaction, ctx);
  if (interaction.customId.startsWith(BLACKJACK_PREFIX)) return handleBlackjack(interaction, ctx);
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

/** Hit / Stand / Double on a blackjack hand (fixed IDs "bj:<action>:<hand>", so they work after restarts). */
async function handleBlackjack(interaction: ButtonInteraction, ctx: AppContext): Promise<void> {
  const [, action, id] = interaction.customId.split(':');
  const gameId = Number(id);
  if ((action !== 'hit' && action !== 'stand' && action !== 'double') || !Number.isInteger(gameId)) {
    await interaction.reply({ content: 'This button no longer works.', flags: MessageFlags.Ephemeral });
    return;
  }
  try {
    const r = await ctx.economy.blackjackAction(gameId, interaction.user.id, action);
    if (!r.ok) {
      await interaction.reply({ content: r.error, flags: MessageFlags.Ephemeral });
      return;
    }
    const c = await ctx.economy.currency();
    // The dealer turns their cards over one at a time when the hand ends.
    const frames = r.view.finished ? blackjackRevealFrames(r.view, c) : [blackjackBox(r.view, c)];
    await interaction.update({ components: frames[0]!.components, allowedMentions: { parse: [] } });
    for (const frame of frames.slice(1)) {
      await animation.sleep(animation.frameMs);
      await interaction.editReply({ components: frame.components, allowedMentions: { parse: [] } });
    }
  } catch (err) {
    ctx.log.error({ err }, 'blackjack button failed');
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
