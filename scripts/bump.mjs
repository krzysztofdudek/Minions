import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifests = ['plugin.json', '.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.cursor-plugin/plugin.json', '.antigravity-plugin/plugin.json', '.github/plugin/marketplace.json'];
const util = 'skills/minions/scripts/lib/util.mjs';

const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const current = JSON.parse(read('plugin.json')).version;
const m = /^(.*?)(?:\.(\d+))?$/.exec(current.split('+')[0]);
const next = process.argv[2] ?? `${m[1]}.${Number(m[2] ?? 0) + 1}`;

for (const rel of manifests) {
  fs.writeFileSync(path.join(root, rel), read(rel).replace(/"version": "[^"]*"/, `"version": "${next}"`));
}
fs.writeFileSync(path.join(root, util), read(util).replace(/export const VERSION = '[^']*';/, `export const VERSION = '${next}';`));
fs.writeFileSync(path.join(root, 'README.md'), read('README.md').replace(/^(\*\*)?Version \S+\.(\*\*)? /m, (_, a = '', b = '') => `${a}Version ${next}.${b} `));
console.log(`${current} -> ${next}`);
