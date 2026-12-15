import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, writeJson, samePath, pidAlive } from './util.mjs';
import { REC } from './root.mjs';
import { realMs } from './clock.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MINE = path.resolve(HERE, '..', 'minions.mjs');
const codes = new Map();

export const BEAT_MS = 2000;
export const BEAT_LOST_MS = 20000;
export const beatFile = (dir) => path.join(dir, 'beat');

// an engine whose beat stopped is gone, whatever process now holds its number
export function beatLost(dir, pid, h = readJson(path.join(dir, 'holder.json'), null)) {
  if (!h?.beat || h.pid !== pid) return false;
  try {
    return realMs() - fs.statSync(beatFile(dir)).mtimeMs > BEAT_LOST_MS;
  } catch {
    return true;
  }
}

// Two copies can both report the same version, so a copy is told by its code. Line ends are left out: a Windows checkout of one commit is the same code.
export function codeAt(script) {
  const key = path.resolve(script);
  if (codes.has(key)) return codes.get(key);
  let code = null;
  try {
    const lib = path.join(path.dirname(key), 'lib');
    const files = [key, ...fs.readdirSync(lib).filter((f) => f.endsWith('.mjs')).sort().map((f) => path.join(lib, f))];
    const h = crypto.createHash('sha256');
    for (const f of files) h.update(`${path.basename(f)}\0${fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')}\0`);
    code = h.digest('hex');
  } catch {}
  codes.set(key, code);
  return code;
}

// where a checkout of the tool's own repository holds the copy of the tool it carries
export function copyIn(dir) {
  return path.join(dir, path.relative(path.resolve(HERE, '..', '..', '..', '..'), MINE));
}

export function thisCopy() {
  return { script: MINE, code: codeAt(MINE) };
}

function copyFile(root) {
  return path.join(root, REC, 'local', 'tool.json');
}

// The copy's code as it stands on disk, else as it was when it was seen.
function codeOf(copy) {
  return (copy.script && fs.existsSync(copy.script) ? codeAt(copy.script) : null) ?? copy.code ?? null;
}

export function sameCopy(a, b) {
  if (!a?.script || !b?.script) return true;
  if (samePath(a.script, b.script)) return true;
  const ca = codeOf(a);
  const cb = codeOf(b);
  return !ca || !cb || ca === cb;
}

export function noteWriter(root) {
  const mine = thisCopy();
  const file = copyFile(root);
  const last = readJson(file, null);
  if (last && last.script === mine.script && last.code === mine.code) return;
  try {
    writeJson(file, { script: mine.script, code: mine.code });
  } catch {}
}

export function lastWriter(root) {
  return readJson(copyFile(root), null);
}

// the copy an engine alive on this machine runs, as it wrote it when it took its lock
export function engineCopy(root) {
  const dir = path.join(root, REC, 'local', 'engine.lock');
  let pid;
  try {
    pid = Number(fs.readFileSync(path.join(dir, 'owner'), 'utf8').split('\n')[0]);
  } catch {
    return null;
  }
  if (!pid || !pidAlive(pid)) return null;
  const h = readJson(path.join(dir, 'holder.json'), null);
  if (beatLost(dir, pid, h)) return null;
  return h && h.pid === pid && h.script ? { script: h.script, code: h.code ?? null } : null;
}

export function toolCommand(script) {
  const s = String(script);
  if (/^[A-Za-z0-9_\-./:=@,+%]+$/.test(s)) return `node ${s}`;
  if (!/['\x00-\x1f\x7f]/.test(s)) return `node '${s}'`;
  return `node "${s.replace(/(["$`])/g, '\\$1')}"`;
}

export function shown(script) {
  return String(script).split(path.sep).join('/');
}
