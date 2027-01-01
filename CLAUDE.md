# CLAUDE.md: colour menu bot

Discord bot for one server: reppers (members wearing the server tag or `.gg/femboii` in their status; Carter gives them the repping role, SPEC §12) pick one colour role from menus; when they lose their last unlock role, the bot takes it off. It also runs a Ko-fi donation panel (SPEC §7). Full requirements: `docs/SPEC.md`. Record choices in `docs/DECISIONS.md`. Running it: `docs/OPERATIONS.md`.

## How to work in this repo
1. **Read `docs/SPEC.md` before anything else.**
2. **Plan first; don't write code until the owner approves the plan.**
3. **Audit before building:** say what you'll reuse, change or remove.
4. **Actually run things:** typecheck, lint and tests after changes. Don't say something works without running it.
5. If the spec is unclear, **ask** rather than guessing, and note the answer in `docs/DECISIONS.md`.

## Non-negotiable rules
- **Commands are admin-only** except `/checkins` (SPEC §9) and `/staffcolour` (SPEC §13, staff role checked at runtime): guild-only (`setContexts(Guild)`), `default_member_permissions` Administrator via `defineCommand`, plus a runtime check (`src/core/access.ts`). Members only use the menu dropdowns, the Donate button, the check-in DM's Stop button, the public `/checkins`, and (staff only) `/staffcolour`.
- **Every DM goes through the shared queue in `services/dm.ts`** (SPEC §10: 3 s apart, 30 an hour, paused an hour on a DM rate limit); check-in DMs also check the opt-out there. Colour removals keep the mass-removal brake (SPEC §3).
- **Check-in DMs:** keep the limits (SPEC §9): once a day, at most 20 per run, a random 5–10 minutes apart, stop on any rate limit or error, one per member per 14 days and one until they're active again, and only when a scheduled event is coming up.
- **The bot never creates, edits or deletes roles**, with one owner-approved exception: staff colour roles (SPEC §13), one per staff member, always created with **no permissions**, placed right below the staff role and deleted when they stop being staff (10-minute grace, mass-removal brake) or leave. Otherwise it only gives and takes roles admins chose: colour roles in menus, the Donor and tier roles, and the repping role (SPEC §12, for the server tag or `.gg/femboii` status). Roles with moderator/admin permissions, roles above the bot and bot-managed roles can never be handed out (`services/roleSafety.ts`).
- **Repping:** instant on presence/member events (never polling), offline members keep their rep, removal only after the 10-minute grace and never past the mass-removal brake, the welcome guide at most once every 30 days (SPEC §12).
- **Never store message content** or statuses. The Message Content intent is only for bump reminders (SPEC §14): Carter reads only DISBOARD's messages and stores only the next bump time. Check-ins store only when members last talked (a timestamp). For donations: never store donor emails or Ko-fi messages, and never handle payments (Ko-fi does).
- **Ko-fi webhooks are verified** with the verification token (constant-time) and saved once per Ko-fi `message_id`.
- **Only one copy of the bot connects to Discord at a time** (`gateway-leader` advisory lock).
- **Dropdowns use fixed IDs and a global handler**, so they work after restarts. Defer before slow work.
- **No state on local disk.** Everything persistent goes in Postgres via Prisma.
- **Migrations must not destroy data.** `prisma migrate dev` locally; in production the bot applies them itself on start (`src/db/migrate.ts`, same table and checksums as `prisma migrate deploy`). Never `migrate reset` or `db push`, and never drop data without a written plan the owner approved.
- **Discord's roles are the record of who wears what;** the database holds the menus and settings.
- **Keep the rules pure** in `src/core/` (no Discord or DB imports) and unit-test them.
- Never commit secrets. Config comes from environment variables validated with zod.

## Stack
TypeScript (strict), Node 22+, discord.js v14, Prisma + PostgreSQL (Supabase), Vitest, pino, zod, esbuild. Bot on Wispbyte, which runs the **`deploy` branch**: GitHub Actions tests and bundles every push to `main` into it. Never build or `npm install` on the host (its CPU limit blocks the server); never edit the `deploy` branch by hand.

## Layout
```
src/
  core/        pure rules + tests (colours, access, banner checks)
  discord/     client, commands/, interactions
  services/    colour menus, donations, emojis (/emoji add and copy), Ko-fi webhook server, rep (repping role), staff roles (staff colour roles), bump (DISBOARD bump reminders), check-ins, dm (the check-in DM helper), member list, banner download, gateway-leader, shutdown
  db/          prisma client, connection, migrate (applies migrations without the Prisma CLI)
  deploy.ts    entry of the one-file bundle: migrate, then start
  cli/         register-commands
  config/      env
prisma/        schema.prisma, migrations/
docs/          SPEC.md, PHASES.md, DECISIONS.md, OPERATIONS.md
```

## Scripts
`dev`, `build`, `start` (from source: `prisma migrate deploy` then the bot), `bundle` (builds `deploy/`), `typecheck`, `lint`, `test`, `register-commands`. Local installs need `npm install --include=dev` (the repo `.npmrc` omits dev tools).
