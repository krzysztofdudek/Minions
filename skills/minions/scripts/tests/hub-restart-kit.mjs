import fs from 'node:fs';
import path from 'node:path';
import { engineDriver } from '../lib/engine.mjs';
import { CODE_DIR } from '../lib/hub.mjs';
import { readJson } from '../lib/util.mjs';
import { startHub, until, home, board } from './hub-drive-kit.mjs';

export const codeDir = (e) => path.join(e.base, 'code', 'scripts');

// the hub runs from a copy of the code, so changing it here restarts no other test's hub
export function codeCopy(e) {
  const dir = codeDir(e);
  fs.cpSync(CODE_DIR, dir, { recursive: true, filter: (f) => path.relative(CODE_DIR, f).split(path.sep)[0] !== 'tests' });
  return dir;
}

export const hubPid = (h) => readJson(path.join(h, 'hub.json'), null)?.pid ?? null;
export const pinged = async (url) => {
  try {
    return (await (await fetch(new URL('/ping', url))).json()).pid;
  } catch {
    return null;
  }
};

export async function changedHub(e, env = {}, worker = undefined) {
  const h = home(e, 'home', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const alpha = board(e, 'alpha', { worker });
  const code = codeCopy(e);
  const hub = await startHub(e, h, [], { script: path.join(code, 'minions.mjs'), env });
  await until('the hub drives alpha', () => engineDriver(alpha)?.parent === hub.child.pid);
  return { h, alpha, code, hub };
}
