// Bump reminders (docs/SPEC.md §14). When someone bumps with DISBOARD, its public
// "Bump done!" reply says when the next quick (DISBOARD Pro, 30 min) and normal (2 h)
// bumps open. Carter reads those times and posts a reminder when the earliest one
// opens. Only the next reminder time is stored, never message text. DISBOARD's
// "please wait" replies are ephemeral, so Carter only ever sees successful bumps.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, type Client, type Message, type Role } from 'discord.js';
import type { Logger } from 'pino';
import { DISBOARD_BOT_ID, DISBOARD_BUMP_COMMAND_ID, isBumpDone, nextAfterButton, nextBump, NORMAL_BUMP_MS, parseBump, QUICK_BUMP_MS } from '../core/bump.js';
import type { Db } from '../db/prisma.js';

/** The bits of a message Carter looks at: whether it's DISBOARD's and its embeds. */
export interface BumpMessage {
  id: string;
  guildId: string | null | undefined;
  authorId: string | undefined;
  embeds: readonly { title?: string | null; description?: string | null; fields?: readonly { name: string; value: string }[] }[];
}

interface State {
  channelId: string | null;
  pingRoleId: string | null;
  nextAt: number | null;
  quick: boolean;
  quickLeft: number | null;
  quickTotal: number | null;
}

const MAX_TIMER_MS = 2 ** 31 - 1;
/** The "✅ I bumped" button on reminders (fixed ID, handled globally so it works after restarts). */
export const BUMP_DONE_BUTTON_ID = 'bump:done';
/** The "how many quick bumps are left?" dropdown shown after a tap (fixed ID, global handler). */
export const BUMP_LEFT_SELECT_ID = 'bump:left';
/** DISBOARD Pro gives 12 quick (accelerated) bumps. */
export const QUICK_BUMPS_TOTAL = 12;

/** Private reply to a tap: text, plus the "how many left?" dropdown when the tap counted. */
export interface TapReply {
  content: string;
  components: ActionRowBuilder<StringSelectMenuBuilder>[];
}

function leftDropdown(): ActionRowBuilder<StringSelectMenuBuilder> {
  const select = new StringSelectMenuBuilder()
    .setCustomId(BUMP_LEFT_SELECT_ID)
    .setPlaceholder('How many quick bumps are left?')
    .addOptions(
      ...Array.from({ length: QUICK_BUMPS_TOTAL + 1 }, (_, i) => QUICK_BUMPS_TOTAL - i).map((n) =>
        new StringSelectMenuOptionBuilder().setLabel(n === 0 ? '0 left (all used)' : `${n} of ${QUICK_BUMPS_TOTAL} left`).setValue(String(n)),
      ),
      new StringSelectMenuOptionBuilder().setLabel('It didn’t say').setValue('unknown'),
    );
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);
}
/** Taps within this long of the last bump (seen or tapped) count as the same bump. */
const TAP_DEDUPE_MS = 5 * 60 * 1000;

export class BumpService {
  #state: State = { channelId: null, pingRoleId: null, nextAt: null, quick: false, quickLeft: null, quickTotal: null };
  #timer: NodeJS.Timeout | null = null;
  /** DISBOARD may send the reply and then edit it: count each message once. */
  #seen = new Set<string>();
  /** When the last bump was seen or tapped, and the last reminder posted (in memory only). */
  #lastBumpAt = 0;
  /** When DISBOARD's public "Bump done!" was last read: its times beat any tap. */
  #lastSeenAt = 0;
  #lastReminder: Message | null = null;
  #lastReminderAt = 0;
  /** Set at startup when the Message Content intent is off: DISBOARD's embeds arrive empty. */
  #cantReadEmbeds = false;

  constructor(
    private readonly client: Client,
    private readonly guildId: string,
    private readonly db: Db,
    private readonly log: Logger,
    private readonly now: () => number = Date.now,
    private readonly later: (fn: () => void, ms: number) => NodeJS.Timeout | null = (fn, ms) => setTimeout(fn, ms).unref(),
  ) {}

  get state(): Readonly<State> {
    return this.#state;
  }

  async load(): Promise<void> {
    const row = await this.db.bumpSettings.findUnique({ where: { guildId: this.guildId } });
    if (row) this.#state = { channelId: row.channelId, pingRoleId: row.pingRoleId, nextAt: row.nextAt?.getTime() ?? null, quick: row.quick, quickLeft: row.quickLeft, quickTotal: row.quickTotal };
    this.#arm();
  }

  stop(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  async setup(channelId: string, role: Role | null): Promise<string> {
    if (role && role.id === role.guild.id) return '❌ Pick a role to ping, not @everyone.';
    await this.#save({ channelId, pingRoleId: role?.id ?? null });
    this.#arm();
    return `✅ Bump reminders go in <#${channelId}>${role ? `, pinging ${role.toString()}` : ' (no ping)'}. The next one is set when someone bumps with DISBOARD.`;
  }

  async off(): Promise<string> {
    await this.#save({ channelId: null, nextAt: null });
    this.stop();
    return '🔕 Bump reminders are off. Turn them on again with `/bump setup`.';
  }

  /** Startup: the Message Content intent is off, so DISBOARD's "Bump done!" can't be read. */
  noteCantReadEmbeds(): void {
    this.#cantReadEmbeds = true;
  }

  status(): string {
    const s = this.#state;
    if (!s.channelId) return '🔕 Bump reminders are off. Set them up with `/bump setup`.';
    const lines = [
      ...(this.#cantReadEmbeds
        ? ['⚠️ **Carter can’t read DISBOARD’s messages:** turn on **Message Content Intent** (Developer Portal → your bot → Bot), then restart Carter. Until then only the “I bumped” button works.', '']
        : []),`**Channel:** <#${s.channelId}>`, `**Ping:** ${s.pingRoleId ? `<@&${s.pingRoleId}>` : 'nobody'}`];
    if (s.nextAt === null) lines.push('**Next reminder:** none yet: it starts at the next bump Carter sees, a tap on "✅ I bumped", or `/bump now`');
    else lines.push(`**Next reminder:** <t:${Math.floor(s.nextAt / 1000)}:R> (${s.quick ? '⚡ quick bump' : 'normal bump'})`);
    if (s.quickLeft !== null) lines.push(`**Quick bumps left:** ${s.quickLeft}${s.quickTotal !== null ? ` of ${s.quickTotal}` : ''}`);
    return lines.join('\n');
  }

  /** Any new or edited message: only DISBOARD's "Bump done!" replies matter. */
  async onMessage(msg: BumpMessage): Promise<boolean> {
    if (msg.guildId !== this.guildId || msg.authorId !== DISBOARD_BOT_ID || this.#seen.has(msg.id)) return false;
    const embed = msg.embeds[0];
    const bumpDone = !!embed && isBumpDone(embed.title, embed.description);
    // To check Carter sees DISBOARD at all (never the text itself).
    this.log.info({ messageId: msg.id, embeds: msg.embeds.length, hasText: !!(embed?.title || embed?.description), bumpDone }, 'bump: DISBOARD message seen');
    if (!embed || !bumpDone) return false;
    this.#seen.add(msg.id);
    if (this.#seen.size > 50) this.#seen = new Set([msg.id]);
    const text = [embed.description ?? '', ...(embed.fields ?? []).map((f) => `${f.name}\n${f.value}`)].join('\n');
    const info = parseBump(text);
    const next = nextBump(info, this.now());
    if (next.fallback) this.log.warn('bump: couldn’t read the next bump time from DISBOARD’s message; reminding in 2 hours');
    await this.#save({ nextAt: next.at, quick: next.quick, quickLeft: info.quickLeft ?? (next.quick ? this.#state.quickLeft : null), quickTotal: info.quickTotal ?? (next.quick ? this.#state.quickTotal : null) });
    this.log.info({ nextAt: new Date(next.at).toISOString(), quick: next.quick, quickLeft: info.quickLeft }, 'bump seen; reminder set');
    this.#lastBumpAt = this.now();
    this.#lastSeenAt = this.#lastBumpAt;
    this.#arm();
    await this.#lastReminder?.edit({ components: [] }).catch(() => undefined);
    return true;
  }

  /**
   * "✅ I bumped" under a reminder: for bumps DISBOARD only answered privately. Next
   * reminder in 30 minutes (2 hours once no quick bumps are known to be left). A public
   * "Bump done!" still wins, since it has DISBOARD's exact times. Returns the private reply.
   */
  async tapBumped(userId: string): Promise<TapReply> {
    const text = await this.#tap(userId);
    // Only a tap that counted asks how many quick bumps are left.
    return { content: text.counted ? `${text.content}\n\nHow many quick bumps are left? It's in DISBOARD's message: *Used 1 accelerated bump (**5 of 12 left**)*.` : text.content, components: text.counted ? [leftDropdown()] : [] };
  }

  async #tap(userId: string): Promise<{ content: string; counted: boolean }> {
    const no = (content: string) => ({ content, counted: false });
    if (!this.#state.channelId) return no('🔕 Bump reminders are off.');
    const now = this.now();
    if (now - this.#lastBumpAt < TAP_DEDUPE_MS && this.#state.nextAt !== null) {
      return no(`✅ Already noted, thanks! Next reminder <t:${Math.floor(this.#state.nextAt / 1000)}:R>.`);
    }
    // DISBOARD's own "Bump done!" since the last reminder already gave the real time.
    if (this.#lastSeenAt > 0 && this.#lastSeenAt >= this.#lastReminderAt && this.#state.nextAt !== null && this.#state.nextAt > now) {
      return no(`✅ DISBOARD already confirmed the last bump. Next one <t:${Math.floor(this.#state.nextAt / 1000)}:R>.`);
    }
    const next = nextAfterButton(this.#state.quickLeft, now);
    await this.#save({ nextAt: next.at, quick: next.quick });
    this.#lastBumpAt = now;
    this.log.info({ userId, nextAt: new Date(next.at).toISOString() }, 'bump: "I bumped" tapped; reminder set');
    this.#arm();
    await this.#lastReminder?.edit({ components: [] }).catch(() => undefined);
    return { content: `✅ Thanks for bumping! Next reminder <t:${Math.floor(next.at / 1000)}:R>${next.quick ? ' (⚡ quick bump)' : ''}.`, counted: true };
  }

  /**
   * How many quick bumps are left, typed in by a person: from the dropdown after a tap
   * (`by: 'member'`) or `/bump quick-left` (`by: 'admin'`). 0 switches the pending reminder
   * to the normal 2 hours. A member's answer doesn't override DISBOARD's own public count
   * for the same bump; an admin's always does. `null` ("it didn't say") changes nothing.
   */
  async setQuickLeft(left: number | null, by: 'member' | 'admin'): Promise<string> {
    if (left === null) return '👍 OK, the reminder stays as it is.';
    if (!Number.isInteger(left) || left < 0 || left > QUICK_BUMPS_TOTAL) return `❌ Pick a number from 0 to ${QUICK_BUMPS_TOTAL}.`;
    if (by === 'member' && this.#lastSeenAt > 0 && this.#lastSeenAt >= this.#lastBumpAt && this.#state.quickLeft !== null) {
      return `✅ DISBOARD already said: ${this.#state.quickLeft} of ${this.#state.quickTotal ?? QUICK_BUMPS_TOTAL} left.`;
    }
    const change: Partial<State> = { quickLeft: left, quickTotal: this.#state.quickTotal ?? QUICK_BUMPS_TOTAL };
    let note = '';
    if (left === 0 && this.#state.quick && this.#state.nextAt !== null) {
      // No quick bumps left: the next one is the normal 2 hours after the last bump.
      const from = this.#lastBumpAt || this.now();
      change.nextAt = Math.max(this.#state.nextAt, from + NORMAL_BUMP_MS);
      change.quick = false;
      note = ` Next reminder <t:${Math.floor(change.nextAt / 1000)}:R> (normal bump).`;
    } else if (left > 0 && !this.#state.quick && this.#lastBumpAt > 0 && this.#lastBumpAt > this.#lastSeenAt && this.#state.nextAt !== null) {
      // Quick bumps came back (one returns every few hours) after a tapped bump: 30 minutes.
      change.nextAt = Math.max(this.now(), this.#lastBumpAt + QUICK_BUMP_MS);
      change.quick = true;
      note = ` Next reminder <t:${Math.floor(change.nextAt / 1000)}:R> (⚡ quick bump).`;
    }
    await this.#save(change);
    if (change.nextAt !== undefined) this.#arm();
    this.log.info({ left, by }, 'bump: quick bumps left set by hand');
    return `✅ Saved: ${left} of ${change.quickTotal} quick bumps left.${note}`;
  }

  /** /bump now: post a reminder straight away (e.g. to get things going). */
  async remindNow(): Promise<string> {
    if (!this.#state.channelId) return '🔕 Bump reminders are off. Set them up with `/bump setup`.';
    await this.#save({ nextAt: this.now() });
    await this.#fire();
    return `🔔 Reminder posted in <#${this.#state.channelId}>.`;
  }

  #arm(): void {
    this.stop();
    const { nextAt, channelId } = this.#state;
    if (nextAt === null || !channelId) return;
    const wait = Math.max(0, nextAt - this.now());
    this.#timer = this.later(() => void this.#fire().catch((err: unknown) => this.log.error({ err }, 'bump reminder failed')), Math.min(wait, MAX_TIMER_MS));
  }

  async #fire(): Promise<void> {
    const s = this.#state;
    if (s.nextAt === null || !s.channelId) return;
    if (s.nextAt > this.now()) return this.#arm(); // a very long wait, re-armed in parts
    // Safety repeat: if no bump is seen or tapped, remind again in 2 hours (never more
    // often), so the server isn't left unbumped when DISBOARD answers privately.
    const repeat = this.#lastReminderAt > 0 && this.#lastBumpAt < this.#lastReminderAt; // nobody bumped since the last one
    await this.#save({ nextAt: this.now() + NORMAL_BUMP_MS, quick: false });
    this.#lastReminderAt = this.now();
    this.#arm();
    const channel = await this.client.channels.fetch(s.channelId).catch(() => null);
    if (!channel?.isSendable()) {
      this.log.warn({ channelId: s.channelId }, 'bump reminder: can’t post in the channel');
      return;
    }
    const left = s.quickLeft !== null ? ` (${s.quickLeft}${s.quickTotal !== null ? ` of ${s.quickTotal}` : ''} quick bumps left)` : '';
    const what = repeat ? '🔔 **Still time to bump!** Nobody has bumped since the last reminder.' : s.quick ? `⚡ **Quick bump ready!**${left}` : '🔔 **Time to bump!**';
    const button = new ButtonBuilder().setCustomId(BUMP_DONE_BUTTON_ID).setLabel('I bumped').setEmoji('✅').setStyle(ButtonStyle.Success);
    // Only the newest reminder keeps its button.
    await this.#lastReminder?.edit({ components: [] }).catch(() => undefined);
    this.#lastReminder = await channel.send({
      content: `${s.pingRoleId ? `<@&${s.pingRoleId}> ` : ''}${what} Use </bump:${DISBOARD_BUMP_COMMAND_ID}> to bump the server.\n-# Only tap **I bumped** if DISBOARD said **bumped this server**. If it said to wait, don’t tap: the bump didn’t happen.`,
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
      allowedMentions: { parse: [], roles: s.pingRoleId ? [s.pingRoleId] : [] },
    });
  }

  async #save(change: Partial<State>): Promise<void> {
    this.#state = { ...this.#state, ...change };
    const data = {
      ...('channelId' in change ? { channelId: change.channelId } : {}),
      ...('pingRoleId' in change ? { pingRoleId: change.pingRoleId } : {}),
      ...('nextAt' in change ? { nextAt: change.nextAt === null || change.nextAt === undefined ? null : new Date(change.nextAt) } : {}),
      ...('quick' in change ? { quick: change.quick } : {}),
      ...('quickLeft' in change ? { quickLeft: change.quickLeft } : {}),
      ...('quickTotal' in change ? { quickTotal: change.quickTotal } : {}),
    };
    await this.db.bumpSettings.upsert({ where: { guildId: this.guildId }, create: { guildId: this.guildId, ...data }, update: data });
  }
}
