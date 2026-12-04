import fs from 'node:fs';
import path from 'node:path';
import { Refusal, realpath } from './util.mjs';
import { readRootPointer, gitDir, commonDir, mainCheckout } from './git.mjs';

export const REC = '.minions';

export function isRecord(dir) {
  try {
    return fs.statSync(path.join(dir, REC, 'events')).isDirectory();
  } catch {
    return false;
  }
}

function normalize(dir, base) {
  let d = path.resolve(base, dir);
  if (path.basename(d) === REC) d = path.dirname(d);
  return realpath(d);
}

export function locateRoot({ cwd, flagRoot, env }) {
  if (flagRoot) return { root: normalize(flagRoot, cwd), how: '--root' };
  if (env.MINIONS_ROOT) return { root: normalize(env.MINIONS_ROOT, cwd), how: 'MINIONS_ROOT' };
  const pointer = readRootPointer(cwd);
  if (pointer && isRecord(pointer)) return { root: realpath(pointer), how: 'minions-root' };
  let d = realpath(cwd);
  for (;;) {
    if (isRecord(d)) return { root: d, how: 'parent' };
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  const gd = gitDir(cwd);
  const cd = commonDir(cwd);
  if (gd && cd && realpath(gd) !== cd) {
    const main = mainCheckout(cwd);
    if (main && isRecord(main)) return { root: main, how: 'main checkout' };
  }
  return null;
}

export function recordsBelow(cwd, depth = 4) {
  const found = [];
  const walk = (d, level) => {
    if (level > depth) return;
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      if (e.name === REC) {
        if (isRecord(d)) found.push(d);
        continue;
      }
      if (e.name === '.git' || e.name === 'node_modules') continue;
      walk(path.join(d, e.name), level + 1);
    }
  };
  walk(cwd, 0);
  return found;
}

export function requireRoot(opts, retry, m = 'minions') {
  const init = `${m} init "<goal>" --words "<the owner's exact words>"`;
  const r = locateRoot(opts);
  if (r) {
    if (!isRecord(r.root)) throw new Refusal(`no record at ${r.root} (found through ${r.how})`, init);
    return r.root;
  }
  const below = recordsBelow(opts.cwd);
  if (below.length) {
    const rel = below.map((b) => path.relative(opts.cwd, b) || '.');
    throw new Refusal(`no record here; records below: ${rel.join(', ')}`, retry(`--root ${rel[0]}`));
  }
  throw new Refusal('no record here or above', init);
}
