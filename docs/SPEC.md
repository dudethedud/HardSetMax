# Colour menu bot: spec

A Discord bot for one server. Colour menus for reppers (§1–6) and a donation panel (§7).

Members who **rep the server** (wear its server tag or put `.gg/femboii` in their status) can pick a colour role from menus in a channel such as #tag-donor-colours. When someone stops repping, the bot takes their colour off.

Other bots already give reppers a role. This bot never looks at tags or statuses itself: it watches those **unlock roles**.

## 1. Menus
- A menu is one message, laid out like this:
  - a **banner image** (optional), then a box with
  - a heading: emoji (optional) + underlined title, e.g. "🫐 __Pinks/Magentas__"
  - the colour roles, listed as role mentions (shown in their colours; nobody is pinged)
  - "╰ Max Selection: **1**" (and "╰ Free for everyone ♡" on a free menu)
  - a **Make a selection** dropdown with one option per colour and **Remove colour**.
- Colours are **existing roles**. The bot never creates, renames or recolours them (the only roles it makes are staff colour roles, §13).
- A role can be in only one menu. A menu holds at most 24 colours (a dropdown holds 25 options, one is Remove colour).
- Refused as colours: @everyone, bot-managed roles, roles above the bot's highest role, roles with moderator/admin permissions (a menu would hand them to anyone), and unlock roles.
- **Decoration** (`decor:` on `/colours menu create` or `edit`, `none` to remove): a line of emojis shown at the top and bottom of the menu box, e.g. Christmas emojis. Server emojis only show if Carter can use them.
- **Free menus** (`/colours menu create … free:true`, or `edit … free:true/false`), e.g. Christmas colours: anyone can pick from them, no unlock role needed, and their colours are never taken off.
- Menus have a position (order in the channel). Banners are stored in the database (Discord's attachment links expire); PNG, JPG, GIF or WebP up to 8 MB, downloaded only from Discord's CDN and checked by their first bytes.

## 2. Picking
- Only **reppers** (members with at least one unlock role) can pick from the normal menus. Others get a private note: rep the server to unlock colours. Anyone can pick from a free menu.
- **One colour per slot:** the normal menus share one slot (picking swaps the member's colour from any of them); **each free menu is its own slot**. So a member can wear one repper colour and one Christmas colour at once, and picking a Christmas colour only swaps their Christmas colour. Discord shows whichever of their colour roles is higher in the role list. Each pick is one Discord request.
- **Remove colour** takes off the member's colour from that slot.
- Replies are private. The dropdown resets after each pick.

## 3. Losing repper
- When a member loses their **last** unlock role, the bot removes their colours from the normal menus immediately (member update event). Free-menu colours stay.
- At startup and every hour, the bot checks every member (in case an event was missed, e.g. while offline).
- Removing an unlock role from the config runs the same check.
- If no unlock roles are configured, nobody is stripped.
- **Still repping keeps the colour:** if Carter can see the member repping right now, or they're offline, (server tag, or `.gg/femboii` in their status, §12) while the repping role is set, their colour stays even though an unlock role is missing: something else removed the repping role, and Carter gives it back (§12). Offline members also keep their colour, since their status can't be seen (Bleed's vanity role drops the role when a status vanishes offline); when they come online without the tag or status, it comes off right away (Carter runs the colour check after the repping check on every status change).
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
| `/colours post channel [menu] [fresh]` | Post or update every menu in order; `fresh` deletes and reposts them. With `menu`, only that menu (the others stay where they are). A menu already posted in another channel moves (its old message is deleted), and the reply says so |
| `/colours log-channel [channel]` | Where removals and donations are logged; empty turns it off |
| `/donations setup\|goal\|donor-role\|add\|remove\|list\|reset` | The donation panel (§7) |

`/checkins` (§9) is the exception: it's for everyone. It's still guild-only and re-checked at runtime.

The `menu` option autocompletes menu titles (for admins only).

## 5. Data
Postgres via Prisma. Tables: `Settings` (log channel), `UnlockRole`, `ColourMenu` (title, emoji, banner bytes, position, posted message), `MenuColour` (role, menu, position); donations (§7); check-ins' `MemberActivity` and `CheckinState` (§9, timestamps only); repping's `RepSettings` and `RepMember` (§12); staff colour roles' `StaffRoleSettings` and `StaffColourRole` (§13, only which role is whose); bump reminders' `BumpSettings` (§14, the channel, ping role and next bump time). Member colour choices are **not** stored: Discord's roles are the record of who wears what. No message content is stored.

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

## 11. Economy (removed)
Removed on 2026-12-11 at the owner's request (Carter stays a utility bot): its commands (`/balance`, `/daily`, `/work`, `/give`, `/shop`, `/inventory`, `/coinflip`, `/dice`, `/slots`, `/blackjack`, `/economy`), the live leaderboard, the `ECONOMY_LEADERBOARD_CHANNEL_ID` setting and its data tables are gone (docs/DECISIONS.md). Roles members bought in the shop stayed on them; the leaderboard message is deleted by hand. The old version is in Git history.

## 12. Repping (replaces the roletag bot)
Carter gives the **repping role** itself, so the roletag bot isn't needed. Rules are pure in `core/rep.ts`; the service is `services/rep.ts`; the guide is `discord/repUi.ts` (panel style in `discord/panel.ts`).

- **Repping** = wearing **this server's tag** (Discord's `primary_guild` on the user: `identityGuildId` is `GUILD_ID` and it's shown), **or the tag of another server staff added** with `/rep tag-server-add server_id` (e.g. the exclusives server; Carter doesn't need to be in it; up to 10, `RepSettings.tagGuildIds`), **or** having **`.gg/femboii`** in a custom status (any case; `discord.gg/femboii` counts). One role for either (`/rep role`), which is also an unlock role for colours (added automatically).
- **Instant:** checked on every presence update (status), user update (a **server tag change** only arrives this way: discord.js reports it as a user change, not a member change), member update (role changes) and join, plus at startup and in the hourly sweep. No polling.
- **Offline or invisible:** Discord hides their status, so it counts as unknown and their rep is **kept** until they're seen online without the tag or status.
- **Stopping:** the role comes off **10 minutes** after they're first seen not repping (a quick status edit or tag swap costs nothing); repping again within the 10 minutes cancels it. The colour then comes off as in §3. If more than 10 reps end within 5 minutes, removals pause (a glitch, like the colour brake) and one ⚠️ embed goes to the log channel.
- **Welcome guide:** when Carter gives the role, the member gets a components v2 DM ("thank u for repping ✧˚₊", a link to the colour menus' channel, and the perks staff list with `/rep perks a | b | c`), through the shared DM queue (§10), **at most once every 30 days** per member (`RepMember.lastGuideAt`). The check-in opt-out doesn't cover it.
- **Log channel:** "🏷️ started repping ♡" and "stopped repping, so their repping role came off" (no pings).
- **Admin** (`/rep`, Administrator): `role`, `perks`, `tag-server-add`, `tag-server-remove`, `status` (counts of the role, tag-wearers and status-reppers), `test-guide` (shows the guide privately), `sweep`.
- **Needs** the **Presence Intent** (privileged) in the Developer Portal, and **Manage Roles** with the bot's role above the repping role. Statuses are read, never stored.

## 13. Staff colour roles
- **Setup (admins):** `/staffroles staff-role role:@Staff` picks the staff role. It must be below Carter's top role, so Carter can put roles right below it. `/staffroles list` shows who has one; `/staffroles sweep` checks everyone now.
- **`/staffcolour set` (members with the staff role):** `name`, `colour` (hex, like `#ff77aa`), optional `colour2` for a two-colour gradient, and an optional icon: `emoji` (one standard emoji, or a server emoji, whose still image is used) **or** `image` (PNG, JPG or WebP, 256 KB max; role icons can't move). The command is visible to everyone (admins can limit it in Server Settings → Integrations), but only staff can use it.
  - The first time, Carter **creates** their role with **no permissions** (not hoisted, not mentionable), places it **right below the staff role** and gives it to them. Using it again **edits the same role** (one per person), at most once every 30 seconds. Leaving out the icon keeps the current one.
  - Gradients need the server's enhanced role colours, and icons need boost level 2. Without them Carter uses the first colour / no icon and says so.
- **`/staffcolour remove`:** deletes their own role.
- **Cleanup:** when someone loses the staff role, their role is **deleted 10 minutes later** (a quick re-role doesn't cost it); when they leave, at once. More than 10 such deletions within 5 minutes trips the mass-removal brake (paused 15 minutes, logged once). If something else takes their own role off them while they're staff, Carter puts it back. A personal role deleted by hand is forgotten. Startup and the hourly sweep catch anything missed. Every role made, changed or deleted is posted to the log channel.
- **Stored:** only which role belongs to whom (`StaffColourRole`) and the staff role (`StaffRoleSettings`). The roles themselves live in Discord.

## 14. Bump reminders (DISBOARD)
- **Setup (admins):** `/bump setup channel:#bump role:@Bumpers` (role optional, not @everyone). `/bump status` shows the next reminder and quick bumps left; `/bump now` posts a reminder straight away; `/bump quick-left count` sets how many quick bumps are left; `/bump off` stops them.
- **Spotting a bump:** DISBOARD's public "Bump done!" reply to `/bump`. Its "please wait" replies are ephemeral, so Carter only sees successful bumps. Also read when DISBOARD edits its reply in (raw gateway event, since messages aren't cached).
- **Quick or normal:** "Reminder set for …" is a quick bump only when DISBOARD adds "…accelerated bump becomes available". With all quick bumps used ("All 12 accelerated bumps are used. One returns in 6 hours", sent privately), the public message has only the reminder time, and that's a normal bump.
- **When to remind:** the reply says when the next DISBOARD Pro quick bump opens ("Reminder set for …", 30 minutes) and when a normal bump opens ("A normal bump is possible …", 2 hours), plus quick bumps left ("7 of 12 left"). Carter reminds at the earliest of those, skipping quick bumps when 0 are left. If no time can be read, it reminds 2 hours after the bump (and logs a warning).
- **DISBOARD sometimes only answers privately** ("bumped this server", only the bumper sees it), and bots can't see that. For those:
  - The reminder says to tap only if DISBOARD said "bumped this server". A tap never moves the reminder earlier than a time DISBOARD's public "Bump done!" already gave since the last reminder.
  - **"✅ I bumped" button** on each reminder (fixed ID, global handler). A tap sets the next reminder 30 minutes later, or 2 hours once DISBOARD has said no quick bumps are left. Taps within 5 minutes of the last bump count once. A public "Bump done!" still wins, since it has DISBOARD's exact times. Only the newest reminder keeps its button.
  - **"How many quick bumps are left?"** After a tap that counts, the private reply has a dropdown (12 down to 0, or "It didn't say"; fixed ID, global handler), read off DISBOARD's private "(5 of 12 left)". 0 turns the pending reminder into the normal 2 hours; a number after 0 (quick bumps come back over time) turns it back to 30 minutes. A member's answer doesn't override DISBOARD's public count for the same bump. Admins can set it any time with `/bump quick-left count`.
  - **Safety repeat:** after each reminder the next one is armed 2 hours later; if nobody bumped (seen or tapped) by then, it says "Still time to bump!". So at most one reminder every 2 hours while nobody bumps.
- **The reminder:** "⚡ Quick bump ready! (7 of 12 quick bumps left)" or "🔔 Time to bump!", with a clickable `/bump`, pinging only the chosen role. Each bump replaces the pending reminder. The next time is stored, so restarts keep it; one missed while offline is sent on start.
- **Privacy:** needs the Message Content intent (Discord hides embeds without it). Only DISBOARD's messages are read; no message text is stored, only the next bump time and quick bumps left. Without the intent Carter still starts, logs a warning, `/bump status` says to turn it on, and only the button works. Each DISBOARD message Carter receives is logged (embed count, whether it had text, whether it was a bump), never its text.

## 15. Adding emojis (/emoji)
- **Admins only.** `/emoji add image1 … image10` uploads up to 10 images at once; `/emoji copy emojis:` copies up to 20 server emojis pasted from other servers (`<:name:id>`). Carter needs **Create Expressions**.
- **Names are automatic.** Carter can't see what's in a picture, so it names each emoji from the file name (copied ones from their old name): cleaned to Discord's rules (2–32 letters, numbers, underscores; camelCase split), given the server's group prefix when a keyword matches (heart → `heart_`, boykisser → `bk_`, fem → `fem_`, blue → `blue_`, dragon/wolf/fox/furry → `furry_`, christmas/snow/santa → `xmas_`, anime, meme), and made unique (`_2`, `_3`). Names that already have a group prefix are kept. Rules: `core/emojiNames.ts`.
- **Preview first:** the reply lists every name and what was skipped (over 256 KB, not PNG/JPG/GIF/WebP, not uploaded to Discord, no free slots). Nothing is added until the admin who ran it presses **Add all**; **Cancel** adds nothing. A preview lasts 14 minutes and is used once; after a restart the buttons say it expired.
- **Adding:** one at a time (discord.js waits out rate limits), showing progress, then a list of what was added and why anything wasn't. A name taken in the meantime gets a `_2`.
- **`remove-white:True`** (both subcommands) removes white backgrounds before adding (`core/whiteBackground.ts`, `services/emojiImage.ts`). Only white connected to the picture's edge goes, so white inside an outline (a white cat's body) stays. Gaps in an outline count as closed; the gap size is chosen per picture (the smallest that stops a leak; a bigger size that removes 10% less within 3 px means the smaller one leaked), and leftover white in tight corners outside the drawing is removed too. Edge pixels get their white taken out (colour to alpha), so there's no pale rim. PNG and JPG are saved as PNG; GIFs are rebuilt frame by frame (disposal honoured, gap chosen on the first frame so frames don't flicker, one colour palette per frame) and saved as a GIF. WebP, pictures over 2048 px (GIFs over 512 px or 40 M pixels in all), and results over 256 KB are added unchanged, and the reply says so. Libraries: pngjs, jpeg-js, omggif (pure JavaScript, bundled). Limits: a frame where the white drawing itself touches the edge (a close-up) loses that white, and a very sketchy outline can still leak a little; the admin can delete the emoji and add it without the option.
- **Only adds.** Carter never renames or deletes an emoji. Nothing is stored in the database.
