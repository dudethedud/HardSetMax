// Staff colour roles (docs/SPEC.md §13). Anyone with the staff role can make one
// personal role with /staffcolour: a name, a one- or two-colour gradient and an icon.
// Carter creates it with no permissions, right below the staff role, and gives it to
// them; using the command again edits the same role. When they lose the staff role
// it's deleted 10 minutes later (a quick re-role doesn't cost it), and at once if they
// leave. Many staff losing the role at once trips the mass-removal brake. An hourly
// sweep catches anything missed. Rules: core/staffRoles.ts.
//
// This is the one place Carter creates, edits and deletes roles (owner-approved,
// docs/DECISIONS.md): only these personal roles, and never with any permissions.
import type { Client, Guild, GuildMember, Role, RoleCreateOptions } from 'discord.js';
import { EmbedBuilder, GuildFeature } from 'discord.js';
import { imageExtension, isDiscordCdnUrl } from '../core/banner.js';
import { brakeOnLoss, isBraked, NO_BRAKE, type BrakeState } from '../core/dmLimits.js';
import { ROLE_ICON_MAX_BYTES, STAFF_GRACE_MS, checkRoleName, parseHexColour, parseIconEmoji, staffRoleDecision } from '../core/staffRoles.js';
import type { Db } from '../db/prisma.js';
import type { Logger } from '../logger.js';
import { fetchAllMembers } from './memberList.js';

/** What a staff member asked for in /staffcolour. */
export interface StaffColourRequest {
  name: string;
  colour: string;
  colour2: string | null;
  /** A standard emoji or a server emoji, for the icon. */
  emoji: string | null;
  /** An uploaded icon image (Discord attachment). */
  image: { url: string; size: number } | null;
}

/** Between two edits of the same role (Discord rate-limits role edits). */
export const STAFF_COLOUR_COOLDOWN_MS = 30_000;

const NO_PERMISSIONS = 0n;

export class StaffRoleService {
  #staffRoleId: string | null = null;
  /** userId → their personal role (mirrors the StaffColourRole table, so member updates need no query). */
  #roles = new Map<string, string>();
  #pending = new Map<string, Date>();
  #timers = new Map<string, NodeJS.Timeout>();
  #lastEdit = new Map<string, number>();
  #brake: BrakeState = NO_BRAKE;
  #warnedBrake = false;

  constructor(
    private readonly client: Client,
    private readonly guildId: string,
    private readonly db: Db,
    private readonly log: Logger,
    private readonly now: () => Date = () => new Date(),
    private readonly later: (fn: () => void, ms: number) => NodeJS.Timeout | null = (fn, ms) => setTimeout(fn, ms).unref(),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async load(): Promise<void> {
    const s = await this.db.staffRoleSettings.findUnique({ where: { guildId: this.guildId } });
    this.#staffRoleId = s?.staffRoleId ?? null;
    this.#roles = new Map((await this.db.staffColourRole.findMany()).map((r) => [r.userId, r.roleId]));
  }

  get staffRoleId(): string | null {
    return this.#staffRoleId;
  }

  /** Personal roles made so far: userId → roleId. */
  get roles(): ReadonlyMap<string, string> {
    return this.#roles;
  }

  /** Admins: which role counts as staff. Personal roles go right below it, so it must be below Carter's top role. */
  async setStaffRole(role: Role): Promise<string> {
    if (role.id === role.guild.id) return '❌ @everyone can’t be the staff role.';
    if (role.managed) return '❌ That role belongs to a bot or integration.';
    const me = role.guild.members.me ?? (await role.guild.members.fetchMe());
    if (role.position >= me.roles.highest.position) return `❌ Carter’s role must be **above** <@&${role.id}> so it can put staff roles right below it. Drag it higher in Server Settings → Roles.`;
    await this.db.staffRoleSettings.upsert({ where: { guildId: this.guildId }, create: { guildId: this.guildId, staffRoleId: role.id }, update: { staffRoleId: role.id } });
    this.#staffRoleId = role.id;
    return `✅ <@&${role.id}> is the staff role. Members with it can make their own role with \`/staffcolour set\`.`;
  }

  /** /staffcolour set: makes their role, or edits it if they already have one. */
  async upsert(member: GuildMember, req: StaffColourRequest): Promise<string> {
    const staffRole = this.#staffRoleId ? member.guild.roles.cache.get(this.#staffRoleId) : undefined;
    if (!staffRole) return '❌ Staff colours aren’t set up yet. An admin needs to run `/staffroles staff-role`.';
    if (!member.roles.cache.has(staffRole.id)) return `❌ Only members with <@&${staffRole.id}> can make a staff role.`;
    const last = this.#lastEdit.get(member.id);
    const nowMs = this.now().getTime();
    if (last && nowMs - last < STAFF_COLOUR_COOLDOWN_MS) return `⏳ Give it ${Math.ceil((STAFF_COLOUR_COOLDOWN_MS - (nowMs - last)) / 1000)} seconds before changing it again.`;

    const name = checkRoleName(req.name);
    if (!name.ok) return `❌ ${name.error}`;
    const primary = parseHexColour(req.colour);
    if (primary === null) return '❌ `colour` must be a hex colour like `#ff77aa`.';
    const secondary = req.colour2 ? parseHexColour(req.colour2) : null;
    if (req.colour2 && secondary === null) return '❌ `colour2` must be a hex colour like `#a8d8f0`.';
    if (req.emoji && req.image) return '❌ Pick an `emoji` **or** an `image` for the icon, not both.';

    const guild = member.guild;
    const notes: string[] = [];
    const gradient = secondary !== null && guild.features.includes(GuildFeature.EnhancedRoleColors);
    if (secondary !== null && !gradient) notes.push('This server can’t use gradient role colours yet (it needs more boosts), so it’s just the first colour.');
    const wantsIcon = !!(req.emoji || req.image);
    const iconsAllowed = guild.features.includes(GuildFeature.RoleIcons);
    if (wantsIcon && !iconsAllowed) notes.push('This server can’t use role icons yet (it needs boost level 2), so there’s no icon.');

    let icon: { icon: Buffer | null; unicodeEmoji: string | null } | undefined;
    if (wantsIcon && iconsAllowed) {
      const got = await this.#icon(req);
      if (!got.ok) return `❌ ${got.error}`;
      icon = got.value;
    }
    const data: RoleCreateOptions = {
      name: name.name,
      // An explicit null clears an earlier gradient (left out, Discord would keep it).
      colors: gradient ? { primaryColor: primary, secondaryColor: secondary } : ({ primaryColor: primary, secondaryColor: null } as unknown as { primaryColor: number }),
      permissions: NO_PERMISSIONS,
      hoist: false,
      mentionable: false,
      ...(icon ?? {}),
    };

    this.#lastEdit.set(member.id, nowMs);
    const existing = this.#roles.get(member.id);
    let role = existing ? (guild.roles.cache.get(existing) ?? (await guild.roles.fetch(existing).catch(() => null))) : null;
    try {
      if (role) {
        role = await role.edit({ ...data, reason: `Staff colour role for ${member.user.tag}` });
      } else {
        role = await guild.roles.create({ ...data, reason: `Staff colour role for ${member.user.tag}` });
        await this.db.staffColourRole.upsert({ where: { userId: member.id }, create: { userId: member.id, roleId: role.id }, update: { roleId: role.id } });
        this.#roles.set(member.id, role.id);
      }
      await this.#placeBelow(role, staffRole);
      if (!member.roles.cache.has(role.id)) await member.roles.add(role, 'Their staff colour role');
    } catch (err) {
      this.log.warn({ err, userId: member.id }, "staff roles: couldn't make or edit the role");
      return '❌ Discord refused that. Check Carter has **Manage Roles** and its role is above the staff role, then try again.';
    }
    this.log.info({ userId: member.id, roleId: role.id, created: !existing }, 'staff roles: role saved');
    await this.#logEmbed(new EmbedBuilder().setColor(primary).setDescription(`🎨 <@${member.id}> ${existing ? 'changed' : 'made'} their staff role <@&${role.id}>.`));
    return [`✅ ${existing ? 'Updated' : 'Made'} your role <@&${role.id}>, right below <@&${staffRole.id}>.`, ...notes.map((n) => `-# ${n}`)].join('\n');
  }

  /** /staffcolour remove: deletes their own role. */
  async removeOwn(member: GuildMember): Promise<string> {
    if (!this.#roles.has(member.id)) return 'You don’t have a staff role to remove.';
    await this.#delete(member.guild, member.id, 'They removed their staff colour role');
    return '✅ Your staff role is deleted.';
  }

  /** On member updates and in the sweep: their role stays while they're staff, and goes 10 minutes after they stop. */
  async check(member: GuildMember): Promise<void> {
    if (member.guild.id !== this.guildId || !this.#staffRoleId) return;
    const roleId = this.#roles.get(member.id);
    if (!roleId) return;
    const isStaff = member.roles.cache.has(this.#staffRoleId);
    const action = staffRoleDecision({ isStaff, pendingSince: this.#pending.get(member.id) ?? null, now: this.now() });
    if (action === 'keep') {
      this.#clearPending(member.id);
      // Something else took their own role off them: put it back.
      if (!member.roles.cache.has(roleId) && member.guild.roles.cache.has(roleId)) {
        await member.roles.add(roleId, 'Their staff colour role').catch((err: unknown) => this.log.warn({ err, userId: member.id }, "staff roles: couldn't give the role back"));
      }
      return;
    }
    if (action === 'start-grace') {
      if (!this.#pending.has(member.id)) {
        this.#pending.set(member.id, this.now());
        const left = Math.max(1000, STAFF_GRACE_MS + 1000);
        const timer = this.later(() => void this.#recheck(member.guild, member.id).catch((err: unknown) => this.log.error({ err }, 'staff roles: recheck failed')), left);
        if (timer) this.#timers.set(member.id, timer);
      }
      return;
    }
    const brake = brakeOnLoss(this.#brake, this.now().getTime());
    this.#brake = brake.state;
    if (brake.braked) {
      if (!this.#warnedBrake) {
        this.#warnedBrake = true;
        this.log.warn('staff roles: many staff lost the role at once, deletions paused');
        await this.#logEmbed(new EmbedBuilder().setColor(0xfee75c).setTitle('⚠️ Staff role deletions paused').setDescription('More than 10 members lost the staff role within 5 minutes. That usually means something glitched, so no staff roles were deleted. Deletions start again 15 minutes after the last one.'));
      }
      return;
    }
    this.#warnedBrake = false;
    await this.#delete(member.guild, member.id, 'No longer staff');
  }

  /** They left the server: their role goes at once. */
  async onMemberLeave(guild: Guild, userId: string): Promise<void> {
    if (guild.id !== this.guildId || !this.#roles.has(userId)) return;
    await this.#delete(guild, userId, 'Left the server');
  }

  /** Someone deleted a personal role by hand: forget it. */
  async onRoleDelete(role: Role): Promise<void> {
    for (const [userId, roleId] of this.#roles) {
      if (roleId !== role.id) continue;
      this.#roles.delete(userId);
      this.#clearPending(userId);
      await this.db.staffColourRole.deleteMany({ where: { userId } });
      this.log.info({ userId, roleId }, 'staff roles: role was deleted by hand');
    }
  }

  /** Startup and hourly: everyone with a personal role checked. */
  async sweep(guild: Guild): Promise<{ checked: number }> {
    if (!this.#staffRoleId || !this.#roles.size) return { checked: 0 };
    if (isBraked(this.#brake, this.now().getTime())) return { checked: 0 };
    const members = await fetchAllMembers(guild);
    let checked = 0;
    for (const userId of [...this.#roles.keys()]) {
      const member = members.get(userId);
      if (!member) await this.#delete(guild, userId, 'Left the server');
      else await this.check(member);
      checked++;
    }
    return { checked };
  }

  /** Right below the staff role (staff roles made later go above older ones). */
  async #placeBelow(role: Role, staffRole: Role): Promise<void> {
    const target = role.position < staffRole.position ? staffRole.position - 1 : staffRole.position;
    if (role.position !== target) await role.setPosition(target, { reason: 'Staff colour roles sit right below the staff role' });
  }

  async #icon(req: StaffColourRequest): Promise<{ ok: true; value: { icon: Buffer | null; unicodeEmoji: string | null } } | { ok: false; error: string }> {
    if (req.emoji) {
      const icon = parseIconEmoji(req.emoji);
      if (!icon) return { ok: false, error: '`emoji` must be one emoji, like 🌸, or a server emoji.' };
      if (icon.kind === 'unicode') return { ok: true, value: { icon: null, unicodeEmoji: icon.emoji } };
      const data = await this.#download(icon.url, ROLE_ICON_MAX_BYTES * 4);
      return data ? { ok: true, value: { icon: data, unicodeEmoji: null } } : { ok: false, error: 'Couldn’t load that emoji. Try another one.' };
    }
    const image = req.image!;
    if (!isDiscordCdnUrl(image.url)) return { ok: false, error: 'The icon must be uploaded to Discord.' };
    if (image.size > ROLE_ICON_MAX_BYTES) return { ok: false, error: 'Role icons must be 256 KB or smaller.' };
    const data = await this.#download(image.url, ROLE_ICON_MAX_BYTES);
    if (!data) return { ok: false, error: 'Couldn’t download the icon. Upload it again.' };
    const ext = imageExtension(data);
    if (!ext || ext === 'gif') return { ok: false, error: 'The icon must be a PNG, JPG or WebP (role icons can’t move).' };
    return { ok: true, value: { icon: data, unicodeEmoji: null } };
  }

  /** Downloads from Discord's CDN with a time and size limit; null on any failure. */
  async #download(url: string, maxBytes: number): Promise<Buffer | null> {
    if (!isDiscordCdnUrl(url)) return null;
    try {
      const res = await this.fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
      if (!res.ok || !res.body) return null;
      const chunks: Uint8Array[] = [];
      let total = 0;
      for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
        total += chunk.length;
        if (total > maxBytes) return null;
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } catch {
      return null;
    }
  }

  async #delete(guild: Guild, userId: string, reason: string): Promise<void> {
    const roleId = this.#roles.get(userId);
    this.#clearPending(userId);
    if (!roleId) return;
    try {
      await guild.roles.delete(roleId, reason);
    } catch (err) {
      // Already gone is fine; anything else, try again at the next sweep.
      const code = (err as { code?: number }).code;
      if (code !== 10011) {
        this.log.warn({ err, userId, roleId }, "staff roles: couldn't delete the role");
        return;
      }
    }
    this.#roles.delete(userId);
    await this.db.staffColourRole.deleteMany({ where: { userId } });
    this.log.info({ userId, roleId, reason }, 'staff roles: role deleted');
    await this.#logEmbed(new EmbedBuilder().setColor(0x99aab5).setDescription(`🗑️ Deleted <@${userId}>’s staff role (${reason.toLowerCase()}).`));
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
    if (!member) return this.onMemberLeave(guild, userId);
    await this.check(member);
  }

  async #logEmbed(embed: EmbedBuilder): Promise<void> {
    try {
      const s = await this.db.settings.findUnique({ where: { guildId: this.guildId } });
      if (!s?.logChannelId) return;
      const channel = await this.client.channels.fetch(s.logChannelId).catch(() => null);
      if (channel?.isSendable()) await channel.send({ embeds: [embed.setTimestamp(this.now())], allowedMentions: { parse: [] } });
    } catch (err) {
      this.log.warn({ err }, "staff roles: couldn't post to the log channel");
    }
  }
}
