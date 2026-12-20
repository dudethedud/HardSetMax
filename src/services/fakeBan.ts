// The fake `.ban`: admins type `.ban @user [reason]` (or reply to someone with `.ban`),
// Carter deletes the command and posts a real-looking ban. Nobody is banned, no roles
// change, nobody is DMed. Message text is only read here to spot the command, never stored.
import { PermissionFlagsBits, type Message } from 'discord.js';
import { checkAccess } from '../core/access.js';
import { BANNER_GIFS, parseFakeBan, pick, rollFakeBan } from '../core/fakeBan.js';
import { fakeBanPanel } from '../discord/fakeBanUi.js';
import type { Logger } from '../logger.js';

export class FakeBanService {
  constructor(
    private readonly guildId: string,
    private readonly log: Logger,
    private readonly random: () => number = Math.random,
  ) {}

  async handle(message: Message): Promise<boolean> {
    if (message.author.bot || message.webhookId || !message.inGuild()) return false;
    const cmd = parseFakeBan(message.content);
    if (!cmd) return false;
    const access = checkAccess('admin', {
      guildId: message.guildId,
      expectedGuildId: this.guildId,
      isOwner: message.guild.ownerId === message.author.id,
      isAdministrator: message.member?.permissions.has(PermissionFlagsBits.Administrator) ?? false,
    });
    if (!access.ok) return false; // members just see nothing happen
    const targetId = cmd.targetId ?? message.mentions.repliedUser?.id ?? null;
    if (!targetId) return false;
    // Hide the evidence (needs Manage Messages; fine if it can't) while looking up who's "banned".
    void message.delete().catch(() => undefined);
    const target = message.client.users.cache.get(targetId) ?? (await message.client.users.fetch(targetId).catch(() => null));
    if (!target) return false;
    const ban = {
      targetId: target.id,
      avatarUrl: target.displayAvatarURL({ size: 256 }),
      moderatorId: message.author.id,
      roll: rollFakeBan(target.displayName, cmd.reason, this.random),
    };
    const bannerUrl = pick(BANNER_GIFS, this.random);
    try {
      await message.channel.send({ ...fakeBanPanel(ban, { bannerUrl }), allowedMentions: { parse: [] } });
    } catch (err) {
      // The "More information" dropdown is a preview component; if Discord refuses it, send the ban without it.
      this.log.warn({ err }, 'fake ban: Discord refused the dropdown, sending without it');
      await message.channel.send({ ...fakeBanPanel(ban, { collapsible: false, bannerUrl }), allowedMentions: { parse: [] } });
    }
    this.log.info({ by: message.author.id, target: target.id }, 'fake ban posted (nobody was banned)');
    return true;
  }
}
