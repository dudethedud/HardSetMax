// Repping the server (docs/SPEC.md §12), replacing the roletag bot. Carter gives the
// repping role the moment a member wears this server's tag or puts ".gg/femboii" in
// their custom status, and sends them a welcome guide (colours and perks). When both
// stop, the role comes off 10 minutes later (a quick edit doesn't cost them), and the
// colour comes off with it as before. Offline members keep their rep (Discord hides
// their status). An hourly sweep catches anything missed. Rules: core/rep.ts.
import type { Client, Guild, GuildMember, PartialUser, Presence, User } from 'discord.js';
import { EmbedBuilder } from 'discord.js';
import { brakeOnLoss, isBraked, NO_BRAKE, type BrakeState } from '../core/dmLimits.js';
import { MAX_TAG_SERVERS, REP_GRACE_MS, guideDue, perkLines, repDecision, statusReps, wearsTag } from '../core/rep.js';
import type { Db } from '../db/prisma.js';
import type { RepSettings } from '../generated/prisma/client.js';
import type { Logger } from '../logger.js';
import { repGuideBox } from '../discord/repUi.js';
import type { DmQueue } from './dm.js';
import { fetchAllMembers } from './memberList.js';
import { assignableRoleError } from './roleSafety.js';

export class RepService {
  #settings: RepSettings | null = null;
  /** userId → when they were first seen not repping (the 10-minute grace). */
  #pending = new Map<string, Date>();
  #timers = new Map<string, NodeJS.Timeout>();
  /** Many reps ending at once looks like a Discord glitch: removals pause (like the colour brake). */
  #brake: BrakeState = NO_BRAKE;
  #warnedBrake = false;

  constructor(
    private readonly client: Client,
    private readonly guildId: string,
    private readonly db: Db,
    private readonly log: Logger,
    private readonly dms: DmQueue,
    private readonly now: () => Date = () => new Date(),
    /** Runs `fn` after `ms` (replaceable in tests). */
    private readonly later: (fn: () => void, ms: number) => NodeJS.Timeout | null = (fn, ms) => setTimeout(fn, ms).unref(),
  ) {}

  async load(): Promise<RepSettings> {
    this.#settings = await this.db.repSettings.upsert({ where: { guildId: this.guildId }, create: { guildId: this.guildId }, update: {} });
    return this.#settings;
  }

  get roleId(): string | null {
    return this.#settings?.roleId ?? null;
  }

  async setRole(roleId: string | null): Promise<void> {
    this.#settings = await this.db.repSettings.upsert({ where: { guildId: this.guildId }, create: { guildId: this.guildId, roleId }, update: { roleId } });
  }

  async setPerks(perks: string | null): Promise<void> {
    this.#settings = await this.db.repSettings.upsert({ where: { guildId: this.guildId }, create: { guildId: this.guildId, perks }, update: { perks } });
  }

  /** Another server whose tag also gives the repping role (e.g. the exclusives server). */
  async addTagServer(guildId: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const s = await this.settings();
    if (guildId === this.guildId) return { ok: false, error: "This server's own tag always counts." };
    if (s.tagGuildIds.includes(guildId)) return { ok: false, error: 'That server is already on the list.' };
    if (s.tagGuildIds.length >= MAX_TAG_SERVERS) return { ok: false, error: `At most ${MAX_TAG_SERVERS} other servers. Remove one first.` };
    this.#settings = await this.db.repSettings.update({ where: { guildId: this.guildId }, data: { tagGuildIds: [...s.tagGuildIds, guildId] } });
    return { ok: true };
  }

  async removeTagServer(guildId: string): Promise<boolean> {
    const s = await this.settings();
    if (!s.tagGuildIds.includes(guildId)) return false;
    this.#settings = await this.db.repSettings.update({ where: { guildId: this.guildId }, data: { tagGuildIds: s.tagGuildIds.filter((g) => g !== guildId) } });
    return true;
  }

  async settings(): Promise<RepSettings> {
    return this.#settings ?? this.load();
  }

  /** Whether a member reps right now: their tag, and their status (null when it can't be seen). */
  repping(member: GuildMember, presence?: Presence | null): { tag: boolean; status: boolean | null } {
    const p = presence ?? member.presence;
    return {
      tag: wearsTag(member.user.primaryGuild, [this.guildId, ...(this.#settings?.tagGuildIds ?? [])]),
      status: statusReps(p ? { status: p.status, activities: p.activities.map((a) => ({ type: a.type, state: a.state })) } : null),
    };
  }

  /**
   * Someone's account changed. A server tag change arrives only as this (discord.js
   * doesn't report it as a member or presence change), so check them straight away.
   */
  async onUserUpdate(before: User | PartialUser, after: User): Promise<void> {
    const a = before.primaryGuild ?? null;
    const b = after.primaryGuild ?? null;
    if (a?.identityGuildId === b?.identityGuildId && a?.identityEnabled === b?.identityEnabled) return;
    const guild = this.client.guilds.cache.get(this.guildId);
    const member = guild ? (guild.members.cache.get(after.id) ?? (await guild.members.fetch(after.id).catch(() => null))) : null;
    if (!member) return;
    this.log.info({ userId: after.id, tagServer: b?.identityGuildId ?? null }, 'rep: server tag changed');
    await this.check(member);
  }

  /** Checks one member (on every tag/status/role change, on join, and in the sweep). */
  async check(given: GuildMember, presence?: Presence | null): Promise<void> {
    const roleId = this.roleId;
    if (!roleId || given.guild.id !== this.guildId || given.user.bot) return;
    // When someone comes online and isn't cached yet, discord.js makes a placeholder
    // member with no roles and no join date. Its roles can't be trusted (it would look
    // like they never have the repping role), so fetch the real member once first.
    const member = given.joinedTimestamp === null ? await given.guild.members.fetch({ user: given.id, force: true }).catch(() => null) : given;
    if (!member) return;
    const r = this.repping(member, presence);
    const hasRole = member.roles.cache.has(roleId);
    const action = repDecision({ ...r, hasRole, pendingSince: this.#pending.get(member.id) ?? null, now: this.now() });
    if (action === 'give') return this.#give(member, roleId);
    if (action === 'keep' || action === 'none') return this.#clearPending(member.id);
    if (action === 'start-grace') {
      if (!this.#pending.has(member.id)) {
        this.#pending.set(member.id, this.now());
        // Look again when the grace is over.
        const timer = this.later(() => void this.#recheck(member.guild, member.id).catch((err: unknown) => this.log.error({ err }, 'rep: recheck failed')), this.#graceLeft(member.id));
        if (timer) this.#timers.set(member.id, timer);
      }
      return;
    }
    // Removal, unless lots of reps just ended at once (then something's off; wait for the sweep).
    const brake = brakeOnLoss(this.#brake, this.now().getTime());
    this.#brake = brake.state;
    if (brake.braked) {
      if (!this.#warnedBrake) {
        this.#warnedBrake = true;
        this.log.warn('rep: many reps ended at once, removals paused');
        await this.#logEmbed(new EmbedBuilder().setColor(0xfee75c).setTitle('⚠️ Rep removals paused').setDescription('More than 10 members stopped repping within 5 minutes. That usually means Discord glitched, so nobody lost their repping role. Removals start again 15 minutes after the last one.'));
      }
      return;
    }
    this.#warnedBrake = false;
    this.#clearPending(member.id);
    try {
      await member.roles.remove(roleId, 'Stopped repping the server (no server tag or .gg/femboii status)');
      this.log.info({ userId: member.id }, 'rep: role removed');
      await this.#logEmbed(new EmbedBuilder().setColor(0x99aab5).setDescription(`🏷️ <@${member.id}> stopped repping, so their repping role came off.`));
    } catch (err) {
      this.log.warn({ err, userId: member.id }, "rep: couldn't remove the role");
    }
  }

  /** Milliseconds until their grace is over (plus a second, so the recheck lands after it). */
  #graceLeft(userId: string): number {
    const since = this.#pending.get(userId) ?? this.now();
    return Math.max(1000, since.getTime() + REP_GRACE_MS - this.now().getTime() + 1000);
  }

  #clearPending(userId: string): void {
    this.#pending.delete(userId);
    const t = this.#timers.get(userId);
    if (t) clearTimeout(t);
    this.#timers.delete(userId);
  }

  async #recheck(guild: Guild, userId: string): Promise<void> {
    this.#timers.delete(userId);
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) return this.#clearPending(userId);
    await this.check(member);
  }

  async #give(member: GuildMember, roleId: string): Promise<void> {
    this.#clearPending(member.id);
    const role = member.guild.roles.cache.get(roleId);
    const unsafe = role ? await assignableRoleError(role) : 'The repping role no longer exists.';
    if (unsafe) {
      this.log.error({ roleId, reason: unsafe }, "rep: can't give the repping role");
      return;
    }
    try {
      await member.roles.add(roleId, 'Reps the server (server tag or .gg/femboii status)');
    } catch (err) {
      this.log.warn({ err, userId: member.id }, "rep: couldn't give the role");
      return;
    }
    this.log.info({ userId: member.id }, 'rep: role given');
    await this.#logEmbed(new EmbedBuilder().setColor(0x8fe3c0).setDescription(`🏷️ <@${member.id}> started repping ♡`));
    await this.#guide(member);
  }

  /** The welcome guide DM, at most once every 30 days per member. */
  async #guide(member: GuildMember): Promise<void> {
    const last = await this.db.repMember.findUnique({ where: { userId: member.id } });
    if (!guideDue(last?.lastGuideAt ?? null, this.now())) return;
    await this.db.repMember.upsert({ where: { userId: member.id }, create: { userId: member.id, lastGuideAt: this.now() }, update: { lastGuideAt: this.now() } });
    const dm = await this.dms.send(member.id, await this.guideMessage(member.guild), 'rep-guide', (m) => member.send(m));
    if (dm.status === 'failed') this.log.warn({ err: dm.error, userId: member.id }, "rep: couldn't send the welcome guide");
  }

  /** The welcome guide (also for /rep test-guide). */
  async guideMessage(guild: Guild) {
    const s = await this.settings();
    const colours = await this.db.colourMenu.findFirst({ where: { channelId: { not: null } }, select: { channelId: true }, orderBy: { position: 'asc' } });
    return repGuideBox({ serverName: guild.name, coloursChannelId: colours?.channelId ?? null, perks: perkLines(s.perks) });
  }

  /** Startup and hourly: everyone's rep checked against their tag and status. */
  async sweep(guild: Guild): Promise<{ checked: number }> {
    if (!this.roleId) return { checked: 0 };
    if (isBraked(this.#brake, this.now().getTime())) return { checked: 0 };
    const members = await fetchAllMembers(guild);
    for (const member of members.values()) await this.check(member);
    return { checked: members.size };
  }

  counts(guild: Guild): { withRole: number; tag: number; status: number } {
    const roleId = this.roleId;
    let withRole = 0;
    let tag = 0;
    let status = 0;
    for (const m of guild.members.cache.values()) {
      if (m.user.bot) continue;
      if (roleId && m.roles.cache.has(roleId)) withRole++;
      const r = this.repping(m);
      if (r.tag) tag++;
      if (r.status) status++;
    }
    return { withRole, tag, status };
  }

  async #logEmbed(embed: EmbedBuilder): Promise<void> {
    try {
      const s = await this.db.settings.findUnique({ where: { guildId: this.guildId } });
      if (!s?.logChannelId) return;
      const channel = await this.client.channels.fetch(s.logChannelId).catch(() => null);
      if (channel?.isSendable()) await channel.send({ embeds: [embed.setTimestamp(this.now())], allowedMentions: { parse: [] } });
    } catch (err) {
      this.log.warn({ err }, "rep: couldn't post to the log channel");
    }
  }
}
