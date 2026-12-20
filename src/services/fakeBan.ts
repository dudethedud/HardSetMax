// The fake `.ban`: admins type `.ban @user [reason]` (or reply to someone with `.ban`),
// Carter deletes the command and posts a real-looking ban. Nobody is banned, no roles
// change, nobody is DMed. Message text is only read here to spot the command, never stored.
import { PermissionFlagsBits, type Message } from 'discord.js';
import { checkAccess } from '../core/access.js';
import { TROLL_QUIPS, TROLL_REASONS, caseNumber, parseFakeBan, pick } from '../core/fakeBan.js';
import type { Db } from '../db/prisma.js';
import { fakeBanPanel } from '../discord/fakeBanUi.js';
import type { Logger } from '../logger.js';
import type { Banner } from './colourMenus.js';

/** At most this many banner GIFs (each up to 8 MB). */
export const MAX_FAKE_BAN_BANNERS = 10;

export class FakeBanService {
  constructor(
    private readonly db: Db,
    private readonly guildId: string,
    private readonly log: Logger,
    private readonly random: () => number = Math.random,
  ) {}

  async addBanner(banner: Banner): Promise<string> {
    const count = await this.db.fakeBanBanner.count();
    if (count >= MAX_FAKE_BAN_BANNERS) return `❌ There are already ${MAX_FAKE_BAN_BANNERS} banners. Clear them with \`/fakeban banner-clear\` first.`;
    await this.db.fakeBanBanner.create({ data: { name: banner.name, data: new Uint8Array(banner.data) } });
    return `✅ Banner added (${count + 1} now). Each \`.ban\` picks one at random.`;
  }

  async bannerCount(): Promise<number> {
    return this.db.fakeBanBanner.count();
  }

  async clearBanners(): Promise<number> {
    return (await this.db.fakeBanBanner.deleteMany()).count;
  }

  /** One banner at random (only its ID list is loaded first, so the GIFs aren't all read). */
  async randomBanner(): Promise<Banner | null> {
    const ids = await this.db.fakeBanBanner.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
    if (!ids.length) return null;
    const row = await this.db.fakeBanBanner.findUnique({ where: { id: pick(ids, this.random).id }, select: { name: true, data: true } });
    return row ? { name: row.name, data: Buffer.from(row.data) } : null;
  }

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
    const target = await message.client.users.fetch(targetId).catch(() => null);
    if (!target) return false;
    // Hide the evidence (needs Manage Messages; fine if it can't).
    await message.delete().catch(() => undefined);
    const ban = {
      targetId: target.id,
      targetName: target.displayName,
      avatarUrl: target.displayAvatarURL({ size: 256 }),
      moderatorId: message.author.id,
      reason: cmd.reason ?? pick(TROLL_REASONS, this.random),
      caseNo: caseNumber(this.random),
      quip: pick(TROLL_QUIPS, this.random),
    };
    const banner = await this.randomBanner().catch((err: unknown) => (this.log.warn({ err }, 'fake ban: could not load a banner'), null));
    const send = (collapsible: boolean) =>
      message.channel.send({
        ...fakeBanPanel(ban, { collapsible, bannerName: banner?.name ?? null }),
        files: banner ? [{ attachment: banner.data, name: banner.name }] : [],
        allowedMentions: { parse: [] },
      });
    try {
      await send(true);
    } catch (err) {
      // The "More information" dropdown is a preview component; if Discord refuses it, send the ban without it.
      this.log.warn({ err }, 'fake ban: Discord refused the dropdown, sending without it');
      await send(false);
    }
    this.log.info({ by: message.author.id, target: target.id }, 'fake ban posted (nobody was banned)');
    return true;
  }
}
