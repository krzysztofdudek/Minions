import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALWAYS_FLAGS, COMMANDS, flagsOf } from '../skills/minions/scripts/lib/commands.mjs';
import { FIXED, PATTERNS } from '../skills/minions/scripts/lib/config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIB = path.join(ROOT, 'skills', 'minions', 'scripts', 'lib');
const SERVERS = { page: 'server.mjs', hub: 'hub.mjs' };

export function commandItems() {
  const out = [...ALWAYS_FLAGS].map((f) => `minions --${f}`);
  for (const name of Object.keys(COMMANDS)) {
    out.push(`minions ${name}`);
    for (const f of flagsOf(name)) if (!ALWAYS_FLAGS.has(f)) out.push(`minions ${name} --${f}`);
  }
  return out;
}

// a setting a pattern admits is shown with each choice its groups name, and <name> where any name goes
function patternKeys(re) {
  let keys = [re.source.replace(/^\^|\$$/g, '').replace(/\[[^\]]*\]\+/g, '<name>').replace(/\\\./g, '.')];
  for (;;) {
    const at = keys.findIndex((k) => /\(([^()]*)\)/.test(k));
    if (at < 0) return keys;
    const k = keys[at];
    const m = k.match(/\(([^()]*)\)/);
    keys = [...keys.slice(0, at), ...m[1].split('|').map((v) => k.replace(m[0], v)), ...keys.slice(at + 1)];
  }
}

export function settingItems() {
  return [...Object.keys(FIXED), ...PATTERNS.flatMap(([re]) => patternKeys(re))].map((k) => `minions set ${k}`);
}

// the routes each server answers, read from the paths its request handler compares
export function routeItems() {
  const out = [];
  for (const [server, file] of Object.entries(SERVERS)) {
    const text = fs.readFileSync(path.join(LIB, file), 'utf8');
    const found = [];
    for (const m of text.matchAll(/\bp === '(\/[^']*)'|\bp\.startsWith\('(\/[^']*)'\)|\bp\.match\(\/\^((?:\\\/|[a-z0-9-])+)/gi)) {
      if (m[1]) found.push([m.index, m[1]]);
      else if (m[2]) found.push([m.index, `${m[2]}…`]);
      else found.push([m.index, `${m[3].replace(/\\\//g, '/')}…`]);
    }
    for (const [, route] of found.sort((a, b) => a[0] - b[0])) out.push(`${server} ${route}`);
  }
  return out;
}

export function surface() {
  return [...new Set([...commandItems(), ...settingItems(), ...routeItems()])];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(`${surface().join('\n')}\n`);
