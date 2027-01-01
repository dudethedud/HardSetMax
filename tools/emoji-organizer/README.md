# Emoji organizer (one-time tool, not part of Carter)

Renamed the Soft Hearts server's custom emojis into groups on 2027-01-01, in two rounds, so they come up together when typed (`:heart_`, `:pro_` …): `lvl_01`–`lvl_10`, `num_0`–`num_9`, `heart_`, `pro_` (pronouns), `reg_` (regions), `id_` (identity), `blue_` (blue decor), then `react_`, `meme_`, `anime_`, `bk_` (boykissers), `fem_`, `furry_`, `xmas_`, `deco_`. New emojis: `/emoji add` in Carter names them from file names with these prefixes. It only ever reads and renames emojis: never deletes or uploads. Carter doesn't run this; it never starts on its own.

| File | What it is |
|---|---|
| `round1/` | First rename (64: `lvl_`, `num_`, `heart_`, `pro_`, `reg_`, `id_`, `blue_`): backup of all 184 names before it, the plan, the log |
| `round2/` | Second rename (94: `react_`, `meme_`, `anime_`, `bk_`, `fem_`, `furry_`, `xmas_`, `deco_`): backup of all 159 names before it, the plan (also as `plan.md`), the log. The owner deleted the `pro_`, `reg_` and `id_` emojis in between. |
| `organize-emojis.mjs` | `backup`, `check plan.json` (changes nothing), `apply plan.json --yes` |
| `undo-emojis.mjs` | Restores every name from a backup: without `--yes` it only shows what it would change |
| `discord.mjs` | The small REST client (rate limits handled) |

## Running it
Needs Node 22+, no packages. The bot token comes from `DISCORD_TOKEN` (Carter's bot token, never a user token). It is never printed, saved or committed.

```sh
cd tools/emoji-organizer
DISCORD_TOKEN=… GUILD_ID=1533648795353481448 node undo-emojis.mjs round2/backup-2027-01-01T07-36-09.json        # preview: undoes round 2
DISCORD_TOKEN=… GUILD_ID=1533648795353481448 node undo-emojis.mjs round2/backup-2027-01-01T07-36-09.json --yes  # restore
# then round1/backup-2027-01-01T01-53-06.json to undo round 1 (the deleted emojis are skipped)
```

If you undo, the donation panel needs its old emoji names back too (`src/services/donations.ts`, `src/core/emojiText.ts`; see DECISIONS 2027-01-01).
