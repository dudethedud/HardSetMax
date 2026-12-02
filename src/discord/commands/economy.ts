// Economy commands (docs/SPEC.md §11). For everyone: /balance, /daily, /work, /give,
// and the casino games /coinflip, /dice, /slots, /blackjack (casino channel only,
// animated). For admins: /economy. Every reply is a components v2 box.
import { ChannelType, type ChatInputCommandInteraction, type GuildMember, type SlashCommandStringOption } from 'discord.js';
import { parseAmount } from '../../core/economy.js';
import {
  bagBox,
  blackjackBox,
  blackjackRevealFrames,
  box,
  coinflipFrames,
  dailyBox,
  diceFrames,
  errorBox,
  giveBox,
  money,
  profileBox,
  shopBox,
  slotsFrames,
  workBox,
  type Box,
  type ShopTab,
} from '../economyUi.js';
import { defineCommand, type AppContext } from './types.js';

/** Time between animation frames. Replaceable in tests. */
export const animation = { frameMs: 900, sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) };

/** Shows the frames one after another (the deferred reply is edited each time). */
export async function play(interaction: Pick<ChatInputCommandInteraction, 'editReply'>, frames: Box[]): Promise<void> {
  for (const [i, frame] of frames.entries()) {
    if (i > 0) await animation.sleep(animation.frameMs);
    await interaction.editReply({ ...frame, allowedMentions: { parse: [] } });
  }
}

const show = (interaction: ChatInputCommandInteraction<'cached'>, b: Box) => interaction.editReply({ ...b, allowedMentions: { parse: [] } });

// ---- Everyone ----

export const balanceCommand = defineCommand({
  name: 'balance',
  description: 'Your (or someone’s) money, job and rank',
  level: 'everyone',
  build: (b) => b.addUserOption((o) => o.setName('user').setDescription('Whose balance (default: yours)')),
  ephemeral: () => false,
  async execute(interaction, ctx) {
    const user = interaction.options.getUser('user') ?? interaction.user;
    if (user.bot) return void (await show(interaction, errorBox("Bots don't have money.")));
    await show(interaction, profileBox(user.id, user.displayAvatarURL({ size: 128 }), await ctx.economy.profile(user.id), await ctx.economy.currency()));
  },
});

export const dailyCommand = defineCommand({
  name: 'daily',
  description: 'Claim your free daily money (streaks pay more)',
  level: 'everyone',
  build: (b) => b,
  ephemeral: () => false,
  async execute(interaction, ctx) {
    await show(interaction, dailyBox(await ctx.economy.daily(interaction.user.id), await ctx.economy.currency()));
  },
});

export const workCommand = defineCommand({
  name: 'work',
  description: 'Work a shift (once an hour). Keep working to get promoted to better-paying jobs',
  level: 'everyone',
  build: (b) => b,
  ephemeral: () => false,
  async execute(interaction, ctx) {
    await show(interaction, workBox(await ctx.economy.work(interaction.user.id), await ctx.economy.currency(), interaction.user.id));
  },
});

export const giveCommand = defineCommand({
  name: 'give',
  description: 'Send money to someone',
  level: 'everyone',
  build: (b) =>
    b
      .addUserOption((o) => o.setName('user').setDescription('Who to give to').setRequired(true))
      .addStringOption((o) => o.setName('amount').setDescription('e.g. 500, 5k, 2.5m, 1b, all, half').setRequired(true).setMaxLength(30)),
  ephemeral: () => false,
  async execute(interaction, ctx) {
    const to = interaction.options.getUser('user', true);
    const r = await ctx.economy.give(interaction.user.id, to.id, interaction.options.getString('amount', true), to.bot);
    if (!r.ok) return void (await show(interaction, errorBox(r.error)));
    await show(interaction, giveBox(interaction.user.id, to.id, r.amount, r.balance, await ctx.economy.currency()));
  },
});

// ---- Shop and bag (public; only their owner can use the buttons) ----

/** The shop on a tab, with a note about the last purchase. Used by /shop and its buttons. */
export async function shopView(ctx: AppContext, member: GuildMember, tab: ShopTab, notice?: { ok: boolean; text: string }): Promise<Box> {
  const [bag, roles, c] = await Promise.all([ctx.economy.bag(member.id), ctx.economy.shopRoles(), ctx.economy.currency()]);
  return shopBox(
    tab,
    { balance: bag.balance, items: bag.items, wearing: bag.wearing, roles: roles.map((r) => ({ roleId: r.roleId, price: r.price, blurb: r.blurb, owned: member.roles.cache.has(r.roleId) })) },
    c,
    member.id,
    notice,
  );
}

export async function bagView(ctx: AppContext, userId: string, notice?: { ok: boolean; text: string }): Promise<Box> {
  return bagBox(await ctx.economy.bag(userId), await ctx.economy.currency(), userId, notice);
}

export const shopCommand = defineCommand({
  name: 'shop',
  description: 'Spend your money: items, titles and roles',
  level: 'everyone',
  build: (b) => b,
  ephemeral: () => false,
  async execute(interaction, ctx) {
    await show(interaction, await shopView(ctx, interaction.member, 'items'));
  },
});

export const inventoryCommand = defineCommand({
  name: 'inventory',
  description: 'Your bag: items you own, and which title to wear',
  level: 'everyone',
  build: (b) => b,
  ephemeral: () => false,
  async execute(interaction, ctx) {
    await show(interaction, await bagView(ctx, interaction.user.id));
  },
});

// ---- Casino (casino channel only) ----

/** In the casino channel: public. Anywhere else: a private note saying where to play. */
const casinoOnly = (interaction: ChatInputCommandInteraction<'cached'>, ctx: AppContext) => interaction.channelId !== ctx.economy.casinoChannelId;

async function notInCasino(interaction: ChatInputCommandInteraction<'cached'>, ctx: AppContext): Promise<boolean> {
  if (interaction.channelId === ctx.economy.casinoChannelId) return false;
  const where = ctx.economy.casinoChannelId;
  await show(interaction, errorBox(where ? `🎰 Games are played in <#${where}>.` : "🎰 The casino isn't open yet: staff can pick a channel with `/economy casino-channel`."));
  return true;
}

const amountOption = (o: SlashCommandStringOption) => o.setName('amount').setDescription('Your bet: 500, 5k, 2.5m, 1b, all, half…').setRequired(true).setMaxLength(30);

export const coinflipCommand = defineCommand({
  name: 'coinflip',
  description: 'Call heads or tails: right call doubles your bet',
  level: 'everyone',
  build: (b) =>
    b.addStringOption(amountOption).addStringOption((o) =>
      o
        .setName('side')
        .setDescription('Heads or tails')
        .setRequired(true)
        .addChoices({ name: 'heads', value: 'heads' }, { name: 'tails', value: 'tails' }),
    ),
  ephemeral: casinoOnly,
  async execute(interaction, ctx) {
    if (await notInCasino(interaction, ctx)) return;
    const side = interaction.options.getString('side', true) === 'tails' ? 'tails' : 'heads';
    const r = await ctx.economy.coinflip(interaction.user.id, interaction.options.getString('amount', true), side);
    if (!r.ok) return void (await show(interaction, errorBox(r.error)));
    await play(interaction, coinflipFrames(r, await ctx.economy.currency(), (t) => ctx.economy.emojis(t)));
  },
});

export const diceCommand = defineCommand({
  name: 'dice',
  description: 'Roll against Carter: higher roll doubles your bet, a tie gives it back',
  level: 'everyone',
  build: (b) => b.addStringOption(amountOption),
  ephemeral: casinoOnly,
  async execute(interaction, ctx) {
    if (await notInCasino(interaction, ctx)) return;
    const r = await ctx.economy.dice(interaction.user.id, interaction.options.getString('amount', true));
    if (!r.ok) return void (await show(interaction, errorBox(r.error)));
    await play(interaction, diceFrames(r, await ctx.economy.currency(), (t) => ctx.economy.emojis(t)));
  },
});

export const slotsCommand = defineCommand({
  name: 'slots',
  description: 'Spin the slots: 7️⃣7️⃣7️⃣ pays ×25',
  level: 'everyone',
  build: (b) => b.addStringOption(amountOption),
  ephemeral: casinoOnly,
  async execute(interaction, ctx) {
    if (await notInCasino(interaction, ctx)) return;
    const r = await ctx.economy.slots(interaction.user.id, interaction.options.getString('amount', true));
    if (!r.ok) return void (await show(interaction, errorBox(r.error)));
    await play(interaction, slotsFrames(r, await ctx.economy.currency(), (t) => ctx.economy.emojis(t)));
  },
});

export const blackjackCommand = defineCommand({
  name: 'blackjack',
  description: 'Play blackjack against the dealer (Hit, Stand, Double)',
  level: 'everyone',
  build: (b) => b.addStringOption(amountOption),
  ephemeral: casinoOnly,
  async execute(interaction, ctx) {
    if (await notInCasino(interaction, ctx)) return;
    const r = await ctx.economy.startBlackjack(interaction.user.id, interaction.options.getString('amount', true));
    if (!r.ok) return void (await show(interaction, errorBox(r.error)));
    const c = await ctx.economy.currency();
    await play(interaction, r.view.finished ? blackjackRevealFrames(r.view, c) : [blackjackBox(r.view, c)]);
  },
});

// ---- Admin ----

export const economyCommand = defineCommand({
  name: 'economy',
  description: 'Set up and manage the economy',
  level: 'admin',
  build: (b) =>
    b
      .addSubcommand((s) =>
        s
          .setName('casino-channel')
          .setDescription('The only channel where games work (leave empty to close the casino)')
          .addChannelOption((o) => o.setName('channel').setDescription('The casino channel').addChannelTypes(ChannelType.GuildText)),
      )
      .addSubcommand((s) =>
        s
          .setName('leaderboard-channel')
          .setDescription('Post the live richest-members leaderboard here (leave empty to remove it)')
          .addChannelOption((o) => o.setName('channel').setDescription('Where the leaderboard goes').addChannelTypes(ChannelType.GuildText)),
      )
      .addSubcommand((s) =>
        s
          .setName('give')
          .setDescription('Add money to a member')
          .addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true))
          .addStringOption((o) => o.setName('amount').setDescription('e.g. 5k, 2.5m, 1b').setRequired(true).setMaxLength(30)),
      )
      .addSubcommand((s) =>
        s
          .setName('take')
          .setDescription('Remove money from a member (never below 0)')
          .addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true))
          .addStringOption((o) => o.setName('amount').setDescription('e.g. 5k, 2.5m, 1b, all').setRequired(true).setMaxLength(30)),
      )
      .addSubcommand((s) =>
        s
          .setName('currency')
          .setDescription('Rename the money')
          .addStringOption((o) => o.setName('name').setDescription('e.g. pawcoins').setRequired(true).setMaxLength(20))
          .addStringOption((o) => o.setName('emoji').setDescription('e.g. 🪙 or a server emoji').setRequired(true).setMaxLength(64)),
      )
      .addSubcommand((s) =>
        s
          .setName('shop-role')
          .setDescription('Sell one of your roles in the shop (or change its price)')
          .addRoleOption((o) => o.setName('role').setDescription('An existing role (no mod/admin powers, below the bot)').setRequired(true))
          .addStringOption((o) => o.setName('price').setDescription('e.g. 50m, 10b, 1t').setRequired(true).setMaxLength(30))
          .addStringOption((o) => o.setName('description').setDescription('A short line under it in the shop').setMaxLength(80)),
      )
      .addSubcommand((s) =>
        s
          .setName('shop-role-remove')
          .setDescription('Take a role out of the shop (people who bought it keep it)')
          .addRoleOption((o) => o.setName('role').setDescription('The role').setRequired(true)),
      )
      .addSubcommand((s) => s.setName('status').setDescription('How the economy is set up'))
      .addSubcommand((s) =>
        s
          .setName('reset')
          .setDescription('Wipe EVERY balance, job and streak (can’t be undone)')
          .addStringOption((o) => o.setName('confirm').setDescription('Type RESET to confirm').setRequired(true)),
      ),
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const e = ctx.economy;
    const ok = (title: string, text: string) => show(interaction, box(title, text, { accent: 0x57f287 }));
    if (sub === 'casino-channel') {
      const ch = interaction.options.getChannel('channel', false, [ChannelType.GuildText]);
      await e.setCasino(ch?.id ?? null);
      return void (await ok('🎰 Casino', ch ? `Games now work only in <#${ch.id}>.` : 'The casino is closed: games are off until you pick a channel.'));
    }
    if (sub === 'leaderboard-channel') {
      const ch = interaction.options.getChannel('channel', false, [ChannelType.GuildText]);
      await e.setLeaderboardChannel(ch?.id ?? null);
      return void (await ok('🏆 Leaderboard', ch ? `The live leaderboard is posted in <#${ch.id}> and updates by itself.` : 'The live leaderboard was removed.'));
    }
    if (sub === 'give' || sub === 'take') {
      const user = interaction.options.getUser('user', true);
      if (user.bot) return void (await show(interaction, errorBox("Bots don't have money.")));
      const parsed = parseAmount(interaction.options.getString('amount', true), await e.balanceOf(user.id));
      if (!parsed.ok) return void (await show(interaction, errorBox(parsed.error)));
      const balance = await e.adjust(user.id, sub === 'give' ? parsed.amount : -parsed.amount);
      const c = await e.currency();
      return void (await ok(sub === 'give' ? '➕ Added' : '➖ Removed', `${sub === 'give' ? 'Gave' : 'Took'} ${money(parsed.amount, c)} ${sub === 'give' ? 'to' : 'from'} <@${user.id}>.\nTheir balance: ${money(balance, c)}`));
    }
    if (sub === 'currency') {
      const name = interaction.options.getString('name', true).trim();
      const emoji = interaction.options.getString('emoji', true).trim();
      await e.setCurrency(name, emoji);
      return void (await ok('🪙 Currency', `The money is now called ${emoji} **${name}**.`));
    }
    if (sub === 'shop-role') {
      const role = interaction.options.getRole('role', true);
      const parsed = parseAmount(interaction.options.getString('price', true), 0n);
      if (!parsed.ok) return void (await show(interaction, errorBox(parsed.error)));
      const r = await e.addShopRole(role, parsed.amount, interaction.options.getString('description')?.trim() || null);
      if (!r.ok) return void (await show(interaction, errorBox(r.error)));
      return void (await ok('🎀 Shop role', `<@&${role.id}> is in the shop for ${money(parsed.amount, await e.currency())}.`));
    }
    if (sub === 'shop-role-remove') {
      const role = interaction.options.getRole('role', true);
      return void (await (await e.removeShopRole(role.id) ? ok('🎀 Shop role', `<@&${role.id}> was taken out of the shop. Anyone who bought it keeps it.`) : show(interaction, errorBox(`<@&${role.id}> isn't in the shop.`))));
    }
    if (sub === 'status') return void (await show(interaction, box('⚙️ Economy', await e.setupStatus())));
    if (sub === 'reset') {
      if (interaction.options.getString('confirm', true) !== 'RESET') return void (await show(interaction, errorBox('Nothing was reset. Type `RESET` (in capitals) to confirm.')));
      const n = await e.reset();
      return void (await ok('🧹 Economy reset', `Wiped ${n} account${n === 1 ? '' : 's'}. Everyone starts from 0.`));
    }
  },
});

export const ECONOMY_COMMANDS = [balanceCommand, dailyCommand, workCommand, giveCommand, shopCommand, inventoryCommand, coinflipCommand, diceCommand, slotsCommand, blackjackCommand, economyCommand];
