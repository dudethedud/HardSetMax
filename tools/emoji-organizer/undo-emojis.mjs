// Restores every emoji name from a backup made by `organize-emojis.mjs backup`.
// Only renames; never deletes or uploads. Emojis deleted since the backup are skipped.
//   node undo-emojis.mjs backup-<time>.json           shows what it would change
//   node undo-emojis.mjs backup-<time>.json --yes     restores the names
import { readFile } from 'node:fs/promises';
import { api, sleep } from './discord.mjs';

const [file, flag] = process.argv.slice(2);
if (!file) { console.log('Usage: node undo-emojis.mjs backup-<time>.json [--yes]'); process.exit(1); }
const backup = JSON.parse(await readFile(file, 'utf8'));
const current = new Map((await api('GET', `/guilds/${backup.guildId}/emojis`)).map((e) => [e.id, e.name]));
const todo = backup.emojis.filter((e) => current.has(e.id) && current.get(e.id) !== e.name);
const gone = backup.emojis.filter((e) => !current.has(e.id));
for (const e of todo) console.log(`${current.get(e.id).padEnd(32)} -> ${e.name}`);
console.log(`\n${todo.length} to restore${gone.length ? `, ${gone.length} deleted since the backup (skipped)` : ''}.`);
if (flag !== '--yes') { console.log('Nothing changed. Run again with --yes to restore.'); process.exit(0); }
let n = 0;
for (const e of todo) {
  try {
    await api('PATCH', `/guilds/${backup.guildId}/emojis/${e.id}`, { name: e.name });
    console.log(`[${++n}/${todo.length}] ${current.get(e.id)} -> ${e.name}`);
  } catch (err) {
    console.log(`FAILED ${current.get(e.id)} -> ${e.name}: ${err.message}`);
  }
  await sleep(1000);
}
console.log(`\nRestored ${n} of ${todo.length}.`);
