# Colour menu bot

Colour role menus for server reppers. Members who wear the server tag or have `.gg/femboii` in their status (other bots give them a role for it) pick **one** colour from menus in #tag-donor-colours. When they stop repping, the bot takes the colour off.

- Menus look like: banner image → emoji + underlined heading → the colour roles → "╰ Max Selection: **1**" → a **Make a selection** dropdown.
- One colour across all menus: picking a new one swaps it. "Remove colour" takes it off.
- Non-reppers get a private note telling them how to unlock colours.
- Colours come off as soon as someone loses their last repper role, and the bot double-checks everyone at startup and every hour.

## Admin commands
| Command | What it does |
|---|---|
| `/colours unlock-role add role` | A role that counts as repping (add each one your other bots give) |
| `/colours menu create title [emoji] [banner]` | Make a menu, e.g. Pinks/Magentas |
| `/colours menu add-role menu role` | Put an existing colour role in a menu |
| `/colours menu edit` · `delete` · `remove-role` · `list` | Change menus |
| `/colours post channel [fresh]` | Post or update all menus, in order |
| `/colours log-channel [channel]` | Log colours the bot takes off |

**Donations:** a 💖 Donate panel backed by Ko-fi: public thank-yous, a total (and optional goal), top donors, and a Donor role. Admin commands: `/donations setup|goal|donor-role|add|remove|list|reset`.

**Repping (replaces roletag):** Carter gives the repping role the moment someone wears the server tag or puts `.gg/femboii` in their status, DMs them a cute welcome guide (where to pick a colour, and their perks), and takes it off 10 minutes after they stop (offline members keep it). Set up with `/rep role @Repping` and `/rep perks custom colours | image perms | …` (other servers' tags, like an exclusives server, can count too: `/rep tag-server-add`); turn on the **Presence Intent** in the Developer Portal. Rules: [`docs/SPEC.md` §12](docs/SPEC.md).

**Economy (just for fun):** earn pawcoins with `/daily` and `/work` (jobs pay more as you're promoted), send them with `/give`, check `/balance`, spend them in the `/shop` (items, titles and roles staff put on sale) and see your `/inventory`, and gamble in the casino channel with animated `/coinflip`, `/dice`, `/slots` and `/blackjack`. A live leaderboard shows the 10 richest members. Set up with `/economy casino-channel` and `/economy leaderboard-channel` (or put `ECONOMY_LEADERBOARD_CHANNEL_ID=` in `.env`); optionally upload GIF emojis named `coinflip`, `slotspin` and `diceroll` for real animation. Pawcoins can never be bought or cashed out. Rules: [`docs/SPEC.md` §11](docs/SPEC.md).

**Check-in DMs:** once a day, members who've been quiet for a week get a friendly DM about the server's next scheduled event (at most 20 a day, 5–10 minutes apart, once per 14 days, and only one until they talk again). They can stop them with the DM's button or `/checkins off`. Needs a scheduled event in the server to send anything; `CHECKIN_DMS=off` turns it off. Rules: [`docs/SPEC.md` §9](docs/SPEC.md).

Setup and running: [`docs/OPERATIONS.md`](docs/OPERATIONS.md). The host runs the **`deploy` branch**, which GitHub builds from `main` on every merge (no install or build on the host). Full rules: [`docs/SPEC.md`](docs/SPEC.md).

## Development
`npm install --include=dev` (plain `npm install` skips the dev tools, to keep the server install small), then `npm run dev`. Checks: `npm run typecheck`, `npm run lint`, `npm test` (database tests need `TEST_DATABASE_URL`).
