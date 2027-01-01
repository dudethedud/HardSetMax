/* global fetch, Buffer */
// One-time emoji organizer. Only ever reads emojis and renames them: it never
// deletes or uploads anything.
//
//   node organize-emojis.mjs backup            Step 1+2: backup-<time>.json and images/
//   node organize-emojis.mjs check plan.json   Step 3: validate and print old -> new (changes nothing)
//   node organize-emojis.mjs apply plan.json --yes   Step 4: rename one at a time
//   node undo-emojis.mjs backup-<time>.json    Step 5: restore every name from the backup
//
// plan.json: { "backup": "backup-<time>.json", "renames": [{ "id": "...", "old": "...", "new": "..." }] }
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { api, guildId, NAME_RULE, sleep } from './discord.mjs';

// Emoji names the Carter bot looks up (donation panel). Renaming these needs a code change.
const USED_BY_BOT = ['animBlueHeart', 'animBlueStar', 'blueAnimButterfly', 'blue_arrow', 'blue_bow', 'blue_flower', 'blue_ice', 'bluebracket', 'sparkle1', 'topbracket', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'].map((n) => n.toLowerCase());

const [cmd, file, flag] = process.argv.slice(2);

async function backup() {
  const guild = await guildId();
  const emojis = await api('GET', `/guilds/${guild}/emojis`);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const out = `backup-${stamp}.json`;
  const list = emojis.map((e) => ({ id: e.id, name: e.name, animated: !!e.animated }));
  await writeFile(out, JSON.stringify({ guildId: guild, fetchedAt: new Date().toISOString(), emojis: list }, null, 2));
  console.log(`Saved ${list.length} emojis to ${out}`);
  await mkdir('images', { recursive: true });
  let n = 0;
  for (const e of list) {
    // A still image of every emoji (the first frame of animated ones), to look at.
    const res = await fetch(`https://cdn.discordapp.com/emojis/${e.id}.png?size=96`);
    if (res.ok) await writeFile(`images/${e.id}.png`, Buffer.from(await res.arrayBuffer()));
    else console.log(`  couldn't download ${e.name} (${res.status})`);
    if (++n % 25 === 0) console.log(`  downloaded ${n}/${list.length}`);
    await sleep(50);
  }
  console.log(`Images in images/ (${n})`);
}

async function loadPlan(path) {
  const plan = JSON.parse(await readFile(path, 'utf8'));
  const backupData = JSON.parse(await readFile(plan.backup, 'utf8'));
  return { plan, backupData };
}

/** Validates a plan against its backup. Returns the problems (empty when it's fine). */
function validate(plan, backupData) {
  const problems = [];
  const byId = new Map(backupData.emojis.map((e) => [e.id, e]));
  const renamed = new Map();
  for (const r of plan.renames) {
    const e = byId.get(r.id);
    if (!e) problems.push(`${r.id}: not in the backup`);
    else if (e.name !== r.old) problems.push(`${r.id}: backup name is ${e.name}, plan says ${r.old}`);
    if (!NAME_RULE.test(r.new)) problems.push(`${r.old} -> ${r.new}: names must be 2-32 letters, numbers or underscores`);
    if (renamed.has(r.id)) problems.push(`${r.id}: renamed twice`);
    renamed.set(r.id, r.new);
  }
  // A new name must not match any other emoji's final name (ignoring case: the bot
  // matches names in any case). Duplicates that already exist among emojis left alone
  // are reported, not blocked.
  const finals = backupData.emojis.map((e) => ({ id: e.id, final: renamed.get(e.id) ?? e.name, changed: renamed.has(e.id) && renamed.get(e.id) !== e.name }));
  for (const f of finals.filter((x) => x.changed)) {
    const clash = finals.find((o) => o.id !== f.id && o.final.toLowerCase() === f.final.toLowerCase());
    if (clash) problems.push(`"${f.final}" would be used by both ${f.id} and ${clash.id}`);
  }
  return problems;
}

async function check(path, { quiet = false } = {}) {
  const { plan, backupData } = await loadPlan(path);
  const problems = validate(plan, backupData);
  const changes = plan.renames.filter((r) => r.old !== r.new);
  if (!quiet) {
    const counts = new Map();
    for (const e of backupData.emojis) counts.set(e.name.toLowerCase(), (counts.get(e.name.toLowerCase()) ?? 0) + 1);
    const dupes = [...counts].filter(([name, n]) => n > 1 && !changes.some((r) => r.old.toLowerCase() === name));
    if (dupes.length) console.log(`Already duplicated and left alone: ${dupes.map(([n, c]) => `${n} (x${c})`).join(', ')}\n`);
    for (const r of changes) console.log(`${r.old.padEnd(32)} -> ${r.new}${USED_BY_BOT.includes(r.old.toLowerCase()) ? '   ⚠ used by the bot' : ''}`);
    console.log(`\n${changes.length} renames, ${backupData.emojis.length - changes.length} unchanged.`);
  }
  if (problems.length) {
    console.log(`\nProblems:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  return { plan, backupData, changes };
}

async function apply(path) {
  if (flag !== '--yes') {
    console.error('Nothing changed. Run with --yes to rename (after checking the list).');
    process.exit(1);
  }
  const { plan, backupData, changes } = await check(path, { quiet: true });
  const guild = backupData.guildId;
  const current = new Map((await api('GET', `/guilds/${guild}/emojis`)).map((e) => [e.id, e.name]));
  const log = [];
  let done = 0;
  for (const r of changes) {
    const now = current.get(r.id);
    if (now === undefined) { console.log(`skip ${r.old}: the emoji is gone`); log.push({ ...r, result: 'gone' }); continue; }
    if (now === r.new) { console.log(`skip ${r.old}: already ${r.new}`); log.push({ ...r, result: 'already' }); continue; }
    if (now !== r.old) { console.log(`skip ${r.old}: someone renamed it to ${now} since the backup`); log.push({ ...r, result: `changed to ${now}` }); continue; }
    try {
      await api('PATCH', `/guilds/${guild}/emojis/${r.id}`, { name: r.new }); // name only
      done++;
      console.log(`[${done}/${changes.length}] ${r.old} -> ${r.new}`);
      log.push({ ...r, result: 'renamed' });
    } catch (err) {
      console.log(`FAILED ${r.old} -> ${r.new}: ${err.message}`);
      log.push({ ...r, result: `failed: ${err.message}` });
    }
    await writeFile('apply-log.json', JSON.stringify(log, null, 2));
    await sleep(1000); // gentle on top of Discord's own rate limits
  }
  await writeFile('apply-log.json', JSON.stringify(log, null, 2));
  console.log(`\nRenamed ${done} of ${changes.length}. Details in apply-log.json. To undo: node undo-emojis.mjs ${plan.backup} --yes`);
}

if (cmd === 'backup') await backup();
else if (cmd === 'check' && file) await check(file);
else if (cmd === 'apply' && file) await apply(file);
else console.log('Usage: node organize-emojis.mjs backup | check plan.json | apply plan.json --yes');
