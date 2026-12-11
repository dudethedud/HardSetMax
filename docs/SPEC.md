# Colour menu bot: spec

A Discord bot for one server. Colour menus for reppers (§1–6) and a donation panel (§7).

Members who **rep the server** (wear its server tag or put `.gg/femboii` in their status) can pick a colour role from menus in a channel such as #tag-donor-colours. When someone stops repping, the bot takes their colour off.

Other bots already give reppers a role. This bot never looks at tags or statuses itself: it watches those **unlock roles**.

## 1. Menus
- A menu is one message, laid out like this:
  - a **banner image** (optional), then a box with
  - a heading: emoji (optional) + underlined title, e.g. "🫐 __Pinks/Magentas__"
  - the colour roles, listed as role mentions (shown in their colours; nobody is pinged)
  - "╰ Max Selection: **1**"
  - a **Make a selection** dropdown with one option per colour and **Remove colour**.
- Colours are **existing roles**. The bot never creates, renames or recolours roles.
- A role can be in only one menu. A menu holds at most 24 colours (a dropdown holds 25 options, one is Remove colour).
- Refused as colours: @everyone, bot-managed roles, roles above the bot's highest role, roles with moderator/admin permissions (a menu would hand them to anyone), and unlock roles.
- Menus have a position (order in the channel). Banners are stored in the database (Discord's attachment links expire); PNG, JPG, GIF or WebP up to 8 MB, downloaded only from Discord's CDN and checked by their first bytes.

## 2. Picking
- Only **reppers** (members with at least one unlock role) can pick. Others get a private note: rep the server to unlock colours.
- **One colour across all menus:** picking removes every menu colour the member has and gives the new one, in one Discord request.
- **Remove colour** takes the member's menu colours off.
- Replies are private. The dropdown resets after each pick.

## 3. Losing repper
- When a member loses their **last** unlock role, the bot removes their menu colours immediately (member update event).
- At startup and every hour, the bot checks every member (in case an event was missed, e.g. while offline).
- Removing an unlock role from the config runs the same check.
- If no unlock roles are configured, nobody is stripped.
- Each removal is posted to the log channel, if one is set, as an embed: member, colour removed, reason, and whether the DM got through (no pings).
- The member gets a DM: which colour was removed, that it's because they stopped repping the server (server tag or `.gg/femboii` in status), and where to pick again (the channel the menus are posted in). Closed DMs are skipped quietly. The DM goes through the shared DM queue (§10), so it's never part of a burst; over the hourly DM limit the colour still comes off and the log says the DM was skipped. The check-in opt-out (§9) doesn't stop these DMs (owner's choice). In a sweep, removals are also 3 seconds apart.
- **Mass-removal brake:** if more than 10 reppers would lose their colour within 5 minutes (usually the tag/status bot glitching and re-adding roles), live removals pause: no colours come off and nobody is DMed, and a ⚠️ "Colour removals paused" embed goes to the log channel once. It lifts 15 minutes after the last such loss, and the hourly check (which also waits while the brake is on) then catches up on anyone who really stopped repping. A sweep staff start by removing an unlock role is never held back.
- Taking a role out of a menu, or deleting a menu, does **not** remove it from people wearing it.

## 4. Commands
All under `/colours`, guild-only, hidden from everyone without Administrator (`default_member_permissions`), and re-checked at runtime (Administrator or the owner).

| Command | What it does |
|---|---|
| `/colours menu create title [emoji] [banner]` | New menu, added last |
| `/colours menu edit menu [title] [emoji] [banner] [remove-banner] [position]` | Change a menu; its posted message updates. `emoji:none` removes the emoji |
| `/colours menu delete menu` | Delete a menu and its message |
| `/colours menu add-role menu role` | Add an existing colour role |
| `/colours menu remove-role role` | Take a role out of its menu |
| `/colours menu list` | Menus, their colours and where they're posted |
| `/colours unlock-role add\|remove\|list [role]` | Roles that make someone a repper |
| `/colours post channel [fresh]` | Post or update every menu in order; `fresh` deletes and reposts them |
| `/colours log-channel [channel]` | Where removals and donations are logged; empty turns it off |
| `/donations setup\|goal\|donor-role\|add\|remove\|list\|reset` | The donation panel (§7) |

`/checkins` (§9) and the economy's `/balance`, `/daily`, `/work`, `/give`, `/shop`, `/inventory`, `/coinflip`, `/dice`, `/slots` and `/blackjack` (§11) are the exception: they're for everyone (`/economy` stays admin-only). They're still guild-only and re-checked at runtime.

The `menu` option autocompletes menu titles (for admins only).

## 5. Data
Postgres via Prisma. Tables: `Settings` (log channel), `UnlockRole`, `ColourMenu` (title, emoji, banner bytes, position, posted message), `MenuColour` (role, menu, position); donations (§7); check-ins' `MemberActivity` and `CheckinState` (§9, timestamps only); the economy's `EconomyAccount`, `EconomySettings`, `BlackjackGame`, `InventoryItem` and `ShopRole` (§11); repping's `RepSettings` and `RepMember` (§12). Member colour choices are **not** stored: Discord's roles are the record of who wears what. No message content is stored.

## 6. Running
- Only one copy connects to Discord at a time (`gateway-leader` Postgres advisory lock).
- Intents: Guilds, **Server Members** and **Presence** (both privileged), and Guild Messages (not privileged; no message text without Message Content). The bot needs **Manage Roles** and its role above every colour role.
- Dropdowns use fixed custom IDs (`colours:menu:<id>`) handled by one global handler, so they work after restarts.
- Commands are registered to `GUILD_ID` on startup. Config comes from environment variables validated with zod (`.env.example`).

## 7. Donations (Ko-fi)
The bot never takes payments: donors pay on the server's Ko-fi page, and Ko-fi tells the bot.

- **Panel** (`/donations setup channel kofi-url`): a box with the fund name (default "Giveaway fund"), the total raised this round, or "raised of goal" with a progress bar when a goal is set, the top 5 donors, the 5 most recent donations, and a **💖 Donate** button. It updates after every donation.
- **Look:** soft blue box in the server's style (lowercase, ✧˚₊ sparkles), using the server's own emojis by name: `animBlueHeart` (title, button, thank-you), `topbracket`/`bluebracket` (total), `sparkle1`, `blue_bow` (top donors), `first`–`fifth` (places), `blueAnimButterfly` (recent), `blue_arrow`, `animBlueStar`. If one is renamed or deleted, a standard emoji is shown instead (`{name|fallback}` in `core/emojiText.ts`).
- **Images:** `/donations banner where:top|bottom image:<file>` puts a GIF/image inside the box at the top (big banner) or bottom (thin strip), like the rules post; leaving `image` out removes it. Stored in the database (`DonationBanner`, apart from the settings so clicks don't load them), up to 8 MB each and 10 MB together, re-sent on every panel update.
- **Donate button:** privately gives the member their **donation code** (like `SH-7K2F`, the same one every time) and a link to the Ko-fi page. Pasting the code into the Ko-fi message links the donation to their Discord account.
- **Ko-fi webhook:** Ko-fi POSTs form data (`data` = JSON) to `POST /kofi` on the bot's port. The request must carry the server's **verification token** (`KOFI_VERIFICATION_TOKEN`), checked in constant time; otherwise 401 and nothing is saved. Only `Donation` and `Subscription` notifications count (shop orders and commissions are ignored with 200). Each donation is saved once, keyed by Ko-fi's `message_id`, so a resend is a no-op. If saving fails the bot answers 500 so Ko-fi retries.
- **After a donation:** a thank-you in the panel's channel ("💖 @member donated **$5.00** to the **Giveaway fund**!"), pinging only the donor; the **Donor role** (`/donations donor-role`) for donations linked to a member; the panel updates; an embed goes to the log channel (source, Ko-fi name, donor role result).
- **Donor roles:** the base **Donor role** (`/donations donor-role`) for any donation, plus **tier roles** (`/donations tier action:add role amount`) by **lifetime** total across all rounds. A member wears only their **highest** tier (lower ones come off). Roles are re-checked after every donation, every `/donations remove`, and whenever the Donor role or tiers change. The panel shows a **perks** line listing them. Donor and tier roles must pass the same check as colour roles (no moderator/admin permissions, below the bot, not bot-managed).
- **Privacy:** a donation marked private on Ko-fi shows as "Someone"/"Anonymous", isn't linked to a member, and its Ko-fi name isn't shown. Donor emails and Ko-fi messages are never stored or shown.
- **Rounds:** `/donations reset` starts a new round: the panel's total and top donors start from $0, and older donations stay in the database.
- **Staff fixes:** `/donations add user amount` (e.g. a donation made outside Ko-fi), `/donations remove number`, `/donations list` (this round, with numbers), `/donations goal [name] [amount]` (amount 0 = no goal).
- The endpoint only opens when `KOFI_VERIFICATION_TOKEN` and a port (`WEBHOOK_PORT`, or the host's `SERVER_PORT`) are set. It serves only `POST /kofi` and a `GET /` health check, caps bodies at 64 KB and times out slow requests.

## 8. Christmas invite event (removed)
Removed on 2026-11-29 at the owner's request: its commands (`/invites`, `/leaderboard`, `/invite-link`, `/invite-event`), settings and data tables are gone (docs/DECISIONS.md). Personal invite links members made with `/invite-link` were left working as normal server invites. The old version is in Git history.

## 9. Check-in DMs
A friendly DM to members who've gone quiet, about the server's next event, with an easy opt-out. Rules are pure in `core/checkins.ts`; the service is `services/checkins.ts`; every check-in DM goes through `services/dm.ts`, which checks the opt-out first.

- **What's stored** (`MemberActivity`, one row per member, in Postgres so it survives restarts and redeploys): `lastMessageAt` (when they last talked in the server), `lastCheckinAt` (the last check-in), `checkinOptOut` (default false). **Never message content**: the bot uses the Guild Messages intent without Message Content, so Discord doesn't even send the text. Message times are kept in memory and saved every 5 minutes (and on shutdown), not on every message. The bot keeps **no messages in memory** (discord.js's message cache is off), so receiving every message costs next to no CPU or memory on Wispbyte.
- **Who gets one:** members quiet for **7+ days** who haven't opted out (bots never). With no message on record they count as quiet from the later of when they joined and when tracking started (`CheckinState.trackingStartedAt`, the first start with this feature): the bot can't see older messages, so lurkers can't be told apart and get one too (owner's choice). **At most one every 14 days, and only one until they've talked again.**
- **Only with a real upcoming event:** the next Discord scheduled event that hasn't started. No event, no DMs.
- **Daily run:** once a day, after 12 PM Edmonton (checked hourly; the date is saved so restarts don't run it twice). **At most 20 DMs per run, a random 5–10 minutes apart** (about 2½ hours for 20, so they never arrive as a burst). Anyone who talks again while the run is going is skipped. People with messages on record go first, then whoever went quiet most recently. Any rate limit or Discord error stops the run for the day. Each run logs how many were sent (`check-ins: sent N DMs today`).
- **The DM:** "Hey! It's been a bit, we miss you at Soft Hearts ♡ **[event name]** is on [date/time], come say hi!" and "-# Don't want these? Tap below." The date is a Discord timestamp, shown in each member's own time zone. Button **Stop these DMs** (fixed custom ID `checkins:stop`, works after restarts).
- **Closed DMs:** skipped quietly, no retries: it counts as their check-in until they're active again.
- **Opt-out:** the button sets `checkinOptOut` and answers "Done! No more check-ins ♡ Turn them back on with /checkins on", then removes itself from the DM. `/checkins on|off|status` (everyone, private).
- **Staff log** (the `/colours log-channel`, mentions never ping): after each run that DMed anyone, **💌 Check-ins · about [event]** listing who was DMed, whose DMs were closed, who talked again before their turn, how many are still due and whether it stopped early; **💬 Back after a check-in** when someone talks for the first time since their check-in (batched with the 5-minute saves); **🔕/🔔** when someone turns check-ins off or on, and how (the DM's button or `/checkins`), only when it actually changes. Discord doesn't tell bots whether a DM was read.
- `CHECKIN_DMS=off` stops all check-ins; message times are still noted and opt-outs still work. Colour-removal DMs (§3) are separate and not affected by the check-in opt-out.

## 10. DM limits
Every DM the bot sends (check-ins §9 and colour removals §3) goes through one queue, `services/dm.ts` (`DmQueue`), with the limits in `core/dmLimits.ts`:

- **One at a time, at least 3 seconds apart.**
- **At most 30 in any hour.** Over it, the DM is skipped, never queued for later (a colour still comes off; a check-in run stops for the day).
- **A rate limit on DMs pauses all DMs for an hour**: a global rate limit, a rate limit on opening DM channels, or any rate limit while a DM is going out. Other rate limits (e.g. role changes) don't.
- Check-in DMs check the opt-out first; colour-removal DMs don't.
- Closed DMs (Discord error 50007) are told apart from real errors and never retried.

## 11. Economy
A just-for-fun money game: earn with `/daily` and `/work`, gamble in the casino, and climb a live leaderboard. **Pawcoins are never bought, cashed out or traded for anything real** (not with Ko-fi or donations): that keeps it a game, not gambling, under the law and Discord's rules. Rules are pure in `core/economy.ts`; the service is `services/economy.ts`; the look is `discord/economyUi.ts`; commands are `discord/commands/economy.ts`.

- **Money** is BIGINT (`EconomyAccount.balance`), so balances reach billions and trillions; the most anyone can have is **1 quintillion (1Qi)**. Amounts can be typed as `500`, `10,000`, `5k`, `2.5m`, `1b`, `3t`, `1qa`, `all` or `half`. Shown short (`1.25T`, `840B`, `12.5M`) on the leaderboard and with commas in `/balance`.
- **Earning:** `/daily` gives **10,000**, plus **+1,000 per day in a row** (up to +10,000); claiming more than 48 hours after the last claim starts the streak over. `/work` once an hour; the more shifts worked, the better the job: 🐾 Dog walker (start, 500–1K) → ☕ Barista (10 shifts, 1K–2.5K) → 🎨 Artist (25, 2.5K–6K) → 🎧 DJ (50, 6K–15K) → 💻 Developer (100, 15K–40K) → 🎬 Streamer (200, 40K–100K) → 🏦 Banker (350, 100K–250K) → 👑 CEO (500, 250K–600K) → 🚀 Billionaire (1,000, 1M–2.5M). Work makes millions; billions come from the casino.
- **`/give @user amount`** (not to yourself or bots), **`/balance [@user]`**: balance (short and full), rank, job and shifts to the next one, daily streak.
- **Casino** (only in the casino channel, `/economy casino-channel`; anywhere else the reply is a private note saying where): bets from **100** with no maximum (`all` works). Results are random from Node's crypto module.
  - `/coinflip amount heads|tails`: right call pays 2× (bet included).
  - `/dice amount`: you and Carter each roll a die; higher pays 2×, a tie gives the bet back.
  - `/slots amount`: weighted reels 🍒 30 · 🍋 25 · 🍇 20 · 🔔 12 · 💎 8 · 7️⃣ 5 (out of 100); 7️⃣7️⃣7️⃣ ×25, 💎💎💎 ×10, other triples ×4, any pair ×1.5 (about 95% paid back on average, worked out exactly in the tests).
  - `/blackjack amount`: Hit / Stand / Double buttons (fixed IDs `bj:<action>:<hand>`, so they work after restarts; only the player can press them). Dealer stands on 17; blackjack pays 3:2; a natural on either side ends the hand at once. Hands are saved (`BlackjackGame`); one open hand per member, and one left more than 15 minutes is finished (stood) when they start another.
- **Animations:** each game is a few frames, about 0.9 s apart (the reply is edited, 3–4 times at most): the coin spins, dice tumble, slot reels stop one at a time left to right, the dealer's cards turn over one by one. Server emojis named `coinflip`, `slotspin` and `diceroll` are used when they exist (upload GIF emojis for real motion), with standard emojis otherwise.
- **Everything is a components v2 box** (heading, divider, body, small print, buttons inside), green for wins, red for losses, gold for promotions and jackpots.
- **Money is safe:** a bet is taken in one conditional update (`balance >= bet`), so two quick commands can't spend the same coins; daily and work claims and blackjack actions apply only if nothing changed since they were read; each game is settled in the database **before** its animation plays, so a crash mid-animation loses nothing.
- **Live leaderboard** (`/economy leaderboard-channel`, or `ECONOMY_LEADERBOARD_CHANNEL_ID` in `.env`, used on start when no channel is set yet; the command still overrides it): one box message, `## 🪙 Richest in the server`, the top 10 as `<badge> @user - **1.25T** pawcoins` with the server's `first`…`tenth` emojis. Checked every minute and **edited only when the top 10 changed**; reposted if deleted (checked at least every 15 minutes). No pings.
- **Shop** (`/shop`, shown to everyone; only the member who opened it can use its buttons, anyone else gets a private note): tabs for **items**, **titles** and **roles**; each thing is its own row with a **buy** button beside it (greyed out when you can't afford it or already own it), and the wallet and the last purchase shown at the top. Buttons use fixed IDs that carry who opened the shop (`shop:<owner>:tab:<tab>`, `shop:<owner>:buy:item|title|role:<id>`).
  - **Items** (up to 99 each): ☕ energy drink 25K (skip a /work break once: a button on the break message, only the owner can press it), 🍀 lucky charm 50K (next /work pays 2×), 🔥 streak saver 250K (keeps the daily streak after a missed day, used automatically), 🛡️ insurance 1M (half back on the next lost bet, used automatically).
  - **Titles** (owned once; buying one puts it on): 🌟 rising star 1M, 🎲 high roller 1B, 💎 diamond paws 100B, 👑 casino king 1T, 🌌 legend 1Qa. The worn title shows on `/balance`, and its emoji next to your name on the leaderboard.
  - **Roles:** existing roles staff put on sale with `/economy shop-role role price [description]` (at most 10; removed with `shop-role-remove`, buyers keep them). Same safety checks as colour roles (no moderator/admin permissions, below the bot, not bot-managed), checked when added and when bought. The role is paid for first and refunded if Discord won't give it.
- **`/inventory`** (shown to everyone; only its owner can use the title menu, `inv:title:<owner>`): item counts, and a menu to wear a title (or none).
- **Look:** every panel is a components v2 container in the server's soft style: lowercase headings with ✧˚₊, pastel accents (blue, mint for wins, rose for losses, butter for jackpots and promotions, lilac for the shop and bag), big `# +11K 🪙` amounts, small `-#` print, and buttons and menus inside the panel. `/balance` shows the member's avatar beside the balance.
- **Admin** (`/economy`, Administrator): `casino-channel`, `leaderboard-channel`, `give`, `take` (never below 0), `currency name emoji` (default 🪙 pawcoins), `shop-role`, `shop-role-remove`, `status`, `reset confirm:RESET` (wipes every balance, job, streak, item, title and open hand; shop roles stay on sale and bought roles stay on members).

## 12. Repping (replaces the roletag bot)
Carter gives the **repping role** itself, so the roletag bot isn't needed. Rules are pure in `core/rep.ts`; the service is `services/rep.ts`; the guide is `discord/repUi.ts`.

- **Repping** = wearing **this server's tag** (Discord's `primary_guild` on the user: `identityGuildId` is `GUILD_ID` and it's shown), **or the tag of another server staff added** with `/rep tag-server-add server_id` (e.g. the exclusives server; Carter doesn't need to be in it; up to 10, `RepSettings.tagGuildIds`), **or** having **`.gg/femboii`** in a custom status (any case; `discord.gg/femboii` counts). One role for either (`/rep role`), which is also an unlock role for colours (added automatically).
- **Instant:** checked on every presence update, member update (tag and role changes) and join, plus at startup and in the hourly sweep. No polling.
- **Offline or invisible:** Discord hides their status, so it counts as unknown and their rep is **kept** until they're seen online without the tag or status.
- **Stopping:** the role comes off **10 minutes** after they're first seen not repping (a quick status edit or tag swap costs nothing); repping again within the 10 minutes cancels it. The colour then comes off as in §3. If more than 10 reps end within 5 minutes, removals pause (a glitch, like the colour brake) and one ⚠️ embed goes to the log channel.
- **Welcome guide:** when Carter gives the role, the member gets a components v2 DM ("thank u for repping ✧˚₊", a link to the colour menus' channel, and the perks staff list with `/rep perks a | b | c`), through the shared DM queue (§10), **at most once every 30 days** per member (`RepMember.lastGuideAt`). The check-in opt-out doesn't cover it.
- **Log channel:** "🏷️ started repping ♡" and "stopped repping, so their repping role came off" (no pings).
- **Admin** (`/rep`, Administrator): `role`, `perks`, `tag-server-add`, `tag-server-remove`, `status` (counts of the role, tag-wearers and status-reppers), `test-guide` (shows the guide privately), `sweep`.
- **Needs** the **Presence Intent** (privileged) in the Developer Portal, and **Manage Roles** with the bot's role above the repping role. Statuses are read, never stored.
