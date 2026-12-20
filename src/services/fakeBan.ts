// The fake `.ban`: admins type `.ban @user [reason]` (or reply to someone with `.ban`),
// Carter deletes the command and posts a real-looking ban. Nobody is banned, no roles
// change, nobody is DMed. Message text is only read here to spot the command, never stored.
import { PermissionFlagsBits, type Message } from 'discord.js';
import type { Logger } from 'pino';
import { checkAccess } from '../core/access.js';
import { TROLL_QUIPS, TROLL_REASONS, caseNumber, parseFakeBan, pick } from '../core/fakeBan.js';
import { fakeBanPanel } from '../discord/fakeBanUi.js';

export async function handleFakeBan(message: Message, guildId: string, log: Logger, random: () => number = Math.random): Promise<boolean> {
  if (message.author.bot || message.webhookId || !message.inGuild()) return false;
  const cmd = parseFakeBan(message.content);
  if (!cmd) return false;
  const member = message.member;
  const access = checkAccess('admin', {
    guildId: message.guildId,
    expectedGuildId: guildId,
    isOwner: message.guild.ownerId === message.author.id,
    isAdministrator: member?.permissions.has(PermissionFlagsBits.Administrator) ?? false,
  });
  if (!access.ok) return false; // members just see nothing happen
  const targetId = cmd.targetId ?? message.mentions.repliedUser?.id ?? null;
  if (!targetId) return false;
  const target = await message.client.users.fetch(targetId).catch(() => null);
  if (!target) return false;
  // Hide the evidence (needs Manage Messages; fine if it can't).
  await message.delete().catch(() => undefined);
  const ban = {
    targetId: target.id,
    targetName: target.displayName,
    avatarUrl: target.displayAvatarURL({ size: 256 }),
    moderatorId: message.author.id,
    reason: cmd.reason ?? pick(TROLL_REASONS, random),
    caseNo: caseNumber(random),
    quip: pick(TROLL_QUIPS, random),
  };
  try {
    await message.channel.send({ ...fakeBanPanel(ban), allowedMentions: { parse: [] } });
  } catch (err) {
    // The "More information" dropdown is a preview component; if Discord refuses it, send the ban without it.
    log.warn({ err }, 'fake ban: Discord refused the dropdown, sending without it');
    await message.channel.send({ ...fakeBanPanel(ban, { collapsible: false }), allowedMentions: { parse: [] } });
  }
  log.info({ by: message.author.id, target: target.id }, 'fake ban posted (nobody was banned)');
  return true;
}
