import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifests = ['plugin.json', '.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.cursor-plugin/plugin.json', '.github/plugin/marketplace.json'];
const util = 'skills/minions/scripts/lib/util.mjs';

const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const current = JSON.parse(read('plugin.json')).version;
const [base, build] = current.split('+');
const next = process.argv[2] ?? `${base}+${Number(build ?? 0) + 1}`;

for (const rel of manifests) {
  fs.writeFileSync(path.join(root, rel), read(rel).replace(/"version": "[^"]*"/, `"version": "${next}"`));
}
fs.writeFileSync(path.join(root, util), read(util).replace(/export const VERSION = '[^']*';/, `export const VERSION = '${next}';`));
console.log(`${current} -> ${next}`);
