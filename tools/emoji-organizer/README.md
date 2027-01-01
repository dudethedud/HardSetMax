# Emoji organizer (one-time tool, not part of Carter)

Renamed the Soft Hearts server's custom emojis into groups on 2027-01-01, so they come up together when typed (`:heart_`, `:pro_` …): `lvl_01`–`lvl_10`, `num_0`–`num_9`, `heart_`, `pro_` (pronouns), `reg_` (regions), `id_` (identity), `blue_` (blue decor). Reaction faces and boykissers kept their names. It only ever reads and renames emojis: never deletes or uploads. Carter doesn't run this; it never starts on its own.

| File | What it is |
|---|---|
| `backup-2027-01-01T01-53-06.json` | Every emoji's ID and name **before** the rename (184) |
| `plan.json` | The 64 renames (old → new), as approved |
| `apply-log.json` | What was renamed (64 of 64) |
| `organize-emojis.mjs` | `backup`, `check plan.json` (changes nothing), `apply plan.json --yes` |
| `undo-emojis.mjs` | Restores every name from a backup: without `--yes` it only shows what it would change |
| `discord.mjs` | The small REST client (rate limits handled) |

## Running it
Needs Node 22+, no packages. The bot token comes from `DISCORD_TOKEN` (Carter's bot token, never a user token). It is never printed, saved or committed.

```sh
cd tools/emoji-organizer
DISCORD_TOKEN=… GUILD_ID=1533648795353481448 node undo-emojis.mjs backup-2027-01-01T01-53-06.json        # preview
DISCORD_TOKEN=… GUILD_ID=1533648795353481448 node undo-emojis.mjs backup-2027-01-01T01-53-06.json --yes  # restore
```

If you undo, the donation panel needs its old emoji names back too (`src/services/donations.ts`, `src/core/emojiText.ts`; see DECISIONS 2027-01-01).
