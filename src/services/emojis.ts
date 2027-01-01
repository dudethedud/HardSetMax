// /emoji add and /emoji copy (docs/SPEC.md §15): admins add several server emojis at
// once. Carter names each one from its file name (or its old name when copied) with
// the server's group prefixes (core/emojiNames.ts), can remove white backgrounds
// (core/whiteBackground.ts), shows the names first, and adds
// nothing until the admin presses "Add all". It only ever adds emojis: it never
// renames or deletes one.
//
// A preview lives in memory for 14 minutes (a button's reply expires at 15). After a
// restart the buttons just say it expired: the admin runs the command again.
import { randomUUID } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, DiscordAPIError, PermissionFlagsBits, type Client, type Guild } from 'discord.js';
import { imageExtension, isDiscordCdnUrl } from '../core/banner.js';
import { EMOJI_MAX_BYTES, emojiSlots, suggestEmojiName } from '../core/emojiNames.js';
import type { Logger } from '../logger.js';
import { clearWhiteBackground } from './emojiImage.js';

export const EMOJI_BUTTON_PREFIX = 'emoji:';
const ADD = 'emoji:add:';
const CANCEL = 'emoji:cancel:';
const PREVIEW_TTL_MS = 14 * 60_000;
const IMAGE_TYPE = /^image\/(png|jpeg|gif|webp)$/;

/** One image to add: an uploaded file or a copied server emoji. */
export interface EmojiSource {
  /** The file name, or the copied emoji's name. */
  label: string;
  url: string;
  /** Bytes, when Discord told us (uploads); null for copied emojis. */
  size: number | null;
  /** MIME type, when Discord told us (uploads); null for copied emojis. */
  contentType: string | null;
  animated: boolean;
}

interface Planned extends EmojiSource {
  name: string;
}

interface Preview {
  userId: string;
  clearWhite: boolean;
  items: Planned[];
  expires: number;
}

export interface EmojiReply {
  content: string;
  components: ActionRowBuilder<ButtonBuilder>[];
}

export class EmojiService {
  #previews = new Map<string, Preview>();

  constructor(
    private readonly client: Client,
    private readonly guildId: string,
    private readonly log: Logger,
    private readonly now: () => number = () => Date.now(),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  /** Names every image and shows them with Add all / Cancel. Adds nothing. */
  async preview(userId: string, sources: EmojiSource[], opts: { clearWhite?: boolean } = {}): Promise<EmojiReply> {
    const clearWhite = opts.clearWhite ?? false;
    const guild = await this.client.guilds.fetch(this.guildId);
    const problem = this.#cantAdd(guild);
    if (problem) return { content: problem, components: [] };
    if (sources.length === 0) return { content: 'Nothing to add: attach images, or paste server emojis like <:name:id>.', components: [] };

    const existing = await guild.emojis.fetch();
    const taken = existing.map((e) => e.name ?? '');
    const free = { still: emojiSlots(guild.premiumTier), animated: emojiSlots(guild.premiumTier) };
    for (const e of existing.values()) {
      if (e.animated) free.animated--;
      else free.still--;
    }

    const items: Planned[] = [];
    const skipped: string[] = [];
    for (const s of sources) {
      if (!isDiscordCdnUrl(s.url)) skipped.push(`${s.label}: not uploaded to Discord`);
      else if (s.contentType !== null && !IMAGE_TYPE.test(s.contentType)) skipped.push(`${s.label}: not a PNG, JPG, GIF or WebP`);
      else if (s.size !== null && s.size > EMOJI_MAX_BYTES) skipped.push(`${s.label}: ${Math.round(s.size / 1024)} KB, over Discord's 256 KB`);
      else if ((s.animated ? free.animated : free.still) <= 0) skipped.push(`${s.label}: no free ${s.animated ? 'animated' : 'still'} emoji slots`);
      else {
        if (s.animated) free.animated--;
        else free.still--;
        const name = suggestEmojiName(s.label, taken);
        taken.push(name);
        items.push({ ...s, name });
      }
    }

    this.#sweep();
    if (items.length === 0) return { content: `Nothing to add.\n${skipped.map((s) => `- ${s}`).join('\n')}`, components: [] };
    const token = randomUUID();
    this.#previews.set(token, { userId, clearWhite, items, expires: this.now() + PREVIEW_TTL_MS });
    const lines = items.map((i) => `- \`${i.name}\` ← ${i.label}${i.animated ? ' (animated)' : ''}`);
    const content = [
      `**${items.length} emoji${items.length === 1 ? '' : 's'} to add.** Nothing is added until you press **Add all**.`,
      ...(clearWhite ? ['🧽 White backgrounds will be removed (still PNG and JPG images; GIFs stay as they are).'] : []),
      ...lines,
      ...(skipped.length ? ['', '**Skipped:**', ...skipped.map((s) => `- ${s}`)] : []),
      '',
      '-# Names come from the file names. You can rename any emoji later in Server Settings → Emoji.',
    ].join('\n');
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(ADD + token).setLabel('Add all').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(CANCEL + token).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    );
    return { content: content.slice(0, 2000), components: [row] };
  }

  /** The Add all / Cancel buttons. `progress` is called after each emoji. */
  async press(customId: string, userId: string, progress: (text: string) => Promise<void>): Promise<string> {
    const add = customId.startsWith(ADD);
    const token = customId.slice(add ? ADD.length : CANCEL.length);
    const preview = this.#previews.get(token);
    if (!preview || preview.expires < this.now()) {
      this.#previews.delete(token);
      return 'This preview has expired. Run the command again.';
    }
    if (preview.userId !== userId) return 'Only the admin who ran the command can use these buttons.';
    this.#previews.delete(token);
    if (!add) return 'Cancelled. Nothing was added.';

    const guild = await this.client.guilds.fetch(this.guildId);
    const problem = this.#cantAdd(guild);
    if (problem) return problem;
    const added: string[] = [];
    const failed: string[] = [];
    const notes: string[] = [];
    for (const [i, item] of preview.items.entries()) {
      await progress(`Adding ${i + 1} of ${preview.items.length}: \`${item.name}\`…`).catch(() => undefined);
      const result = await this.#addOne(guild, item, userId, preview.clearWhite);
      (result.ok ? added : failed).push(result.text);
      if (result.ok && result.note) notes.push(`\`${item.name}\`: ${result.note}`);
      if (!result.ok && result.stop) {
        failed.push(...preview.items.slice(i + 1).map((rest) => `\`${rest.name}\`: not tried (${result.stop})`));
        break;
      }
    }
    this.log.info({ added: added.length, failed: failed.length, userId }, 'emojis added');
    return [
      `**Added ${added.length} of ${preview.items.length}.**`,
      ...(added.length ? [added.join(' ')] : []),
      ...(failed.length ? ['', '**Not added:**', ...failed.map((f) => `- ${f}`)] : []),
      ...(notes.length ? ['', '**Background:**', ...notes.map((n) => `- ${n}`)] : []),
    ]
      .join('\n')
      .slice(0, 2000);
  }

  async #addOne(guild: Guild, item: Planned, userId: string, clearWhite: boolean): Promise<{ ok: true; text: string; note: string | null } | { ok: false; text: string; stop?: string }> {
    const downloaded = await this.#download(item.url);
    if (!downloaded) return { ok: false, text: `\`${item.name}\`: couldn't download it, or it's over 256 KB` };
    if (!imageExtension(downloaded)) return { ok: false, text: `\`${item.name}\`: not a PNG, JPG, GIF or WebP image` };
    const { data, note } = clearWhite ? clearWhiteBackground(downloaded) : { data: downloaded, note: null };
    // Someone may have added an emoji with this name since the preview.
    const current = await guild.emojis.fetch();
    const clash = current.some((e) => e.name?.toLowerCase() === item.name.toLowerCase());
    const name = clash ? suggestEmojiName(item.name, current.map((e) => e.name ?? '')) : item.name;
    try {
      const emoji = await guild.emojis.create({ attachment: data, name, reason: `/emoji by ${userId}` });
      return { ok: true, text: emoji.toString(), note };
    } catch (err) {
      const code = err instanceof DiscordAPIError ? err.code : null;
      this.log.warn({ err, name }, 'emoji add failed');
      if (code === 30008 || code === 30018) return { ok: false, text: `\`${name}\`: the server has no free emoji slots of this type` };
      if (code === 50013) return { ok: false, text: `\`${name}\`: Carter lacks the Create Expressions permission`, stop: 'missing permission' };
      if (code === 50035 || code === 50045 || code === 50138) return { ok: false, text: `\`${name}\`: Discord refused the image (too big or not a valid image)` };
      return { ok: false, text: `\`${name}\`: Discord refused it` };
    }
  }

  #cantAdd(guild: Guild): string | null {
    const me = guild.members.me;
    const can = me?.permissions.has(PermissionFlagsBits.CreateGuildExpressions) || me?.permissions.has(PermissionFlagsBits.ManageGuildExpressions);
    return can ? null : 'Carter needs the **Create Expressions** permission to add emojis (Server Settings → Roles → Carter’s role).';
  }

  #sweep(): void {
    for (const [token, p] of this.#previews) if (p.expires < this.now()) this.#previews.delete(token);
  }

  /** Downloads from Discord's CDN with a time and size limit; null on any failure. */
  async #download(url: string): Promise<Buffer | null> {
    if (!isDiscordCdnUrl(url)) return null;
    try {
      const res = await this.fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
      if (!res.ok || !res.body) return null;
      const chunks: Uint8Array[] = [];
      let total = 0;
      for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
        total += chunk.length;
        if (total > EMOJI_MAX_BYTES) return null;
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } catch {
      return null;
    }
  }
}
