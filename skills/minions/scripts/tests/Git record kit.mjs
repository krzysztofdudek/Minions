// The real record as its contract asks for it: a git repository in a folder of its own, whose files are made older instead of the clock
// moved, and whose writes can be cut off by a process that ends itself (Record process.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { after } from 'node:test';
import { PATIENCE, tmpDir } from './helpers.mjs';
import { sleepSync } from '../lib/util.mjs';

export const PROCESS = fileURLToPath(new URL('./Record process.mjs', import.meta.url));

let home = null;
let records = 0;
after(() => {
  if (home) fs.rmSync(home, { recursive: true, force: true });
});

const allFiles = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath ?? entry.path, entry.name));

function makeOlder(dir, ms) {
  for (const file of allFiles(dir)) {
    const { atimeMs, mtimeMs, mode } = fs.statSync(file);
    // Windows changes no time of a file that is read-only, as git's objects are
    if (process.platform === 'win32' && !(mode & 0o200)) fs.chmodSync(file, 0o666);
    fs.utimesSync(file, atimeMs / 1000, (mtimeMs - ms) / 1000);
    if (!path.relative(dir, file).startsWith('logs')) continue;
    const text = fs.readFileSync(file, 'utf8').replace(/^(.*> )(\d+)( [+-]\d{4}\t)/gm, (_, before, at, rest) => `${before}${Number(at) - Math.floor(ms / 1000)}${rest}`);
    fs.writeFileSync(file, text);
    fs.utimesSync(file, atimeMs / 1000, (mtimeMs - ms) / 1000);
  }
}

function whenThere(...files) {
  for (const end = Date.now() + PATIENCE; Date.now() < end; sleepSync(5)) {
    const there = files.find((file) => fs.existsSync(file));
    if (there) return there;
  }
  throw new Error(`none of these came: ${files.join(', ')}`);
}

// each way the tip or the newest write of a record on the disk can be damaged
const DAMAGES = [
  ({ write }) => fs.rmSync(write),
  ({ write }) => overwrite(write, ''),
  ({ write }) => overwrite(write, 'no object of git'),
  ({ branch }) => fs.writeFileSync(branch, ''),
  ({ branch }) => fs.writeFileSync(branch, 'no name of a write\n'),
  ({ branch }) => fs.writeFileSync(branch, `${'a'.repeat(40)}\n`),
];

// git's objects are read-only
function overwrite(file, text) {
  fs.rmSync(file);
  fs.writeFileSync(file, text);
}

// what a process that cuts itself off said: true when it was cut off, false when it came to its end
export function cutOff(job) {
  const r = spawnSync(process.execPath, [PROCESS, JSON.stringify(job)], { encoding: 'utf8' });
  if (r.stdout === 'cut') return true;
  if (r.stdout === 'ended' && r.status === 0) return false;
  throw new Error(`the process of the record failed (${r.status ?? r.signal}): ${r.stdout}${r.stderr}`);
}

export function recordOnDisk({ gitStore, newRecord }) {
  return (old) => {
    home ??= tmpDir('minions-record-');
    const dir = path.join(home, `record ${++records}`);
    let starts = 0;
    const start = (argv, options) => {
      starts += 1;
      return spawnSync('git', argv, options);
    };
    newRecord(dir);
    const branch = path.join(dir, 'refs', 'heads', 'board');
    const lock = `${branch}.lock`;
    let begun = 0;
    return {
      dir,
      open(inside = null) {
        const store = gitStore(dir, { old, start });
        let other = inside;
        const make = (write) => {
          const tip = store.make(write);
          const once = other;
          other = null;
          once?.();
          return tip;
        };
        return { ...store, make };
      },
      cut: (step, { from, changes, lines }) => cutOff({ do: 'write', dir, old, step, from, changes: [...changes], lines }),
      // git's own lock is this file, made only where there is none
      hold() {
        fs.writeFileSync(lock, '', { flag: 'wx' });
        return () => fs.rmSync(lock);
      },
      begin({ from, changes, lines }) {
        const [go, held, answer] = ['go', 'held', 'answer'].map((name) => path.join(home, `${path.basename(dir)} ${name} ${begun}`));
        begun += 1;
        const child = spawn(process.execPath, [PROCESS, JSON.stringify({ do: 'begin', dir, old, go, held, answer, from, changes: [...changes], lines })], { stdio: ['ignore', 'ignore', 'inherit'] });
        child.unref();
        whenThere(held, answer);
        return () => {
          fs.writeFileSync(go, '');
          return fs.readFileSync(whenThere(answer), 'utf8');
        };
      },
      spoil(way) {
        if (way > DAMAGES.length) return false;
        const tip = fs.readFileSync(branch, 'utf8').trim();
        DAMAGES[way - 1]({ branch, write: path.join(dir, 'objects', tip.slice(0, 2), tip.slice(2)) });
        return true;
      },
      back: (ms) => makeOlder(dir, -ms),
      pass: (ms) => makeOlder(dir, ms),
      left() {
        const r = spawnSync('git', [`--git-dir=${dir}`, 'fsck', '--full', '--unreachable', '--no-reflogs', '--no-progress'], { encoding: 'utf8' });
        if (r.status !== 0) throw new Error(`the record is damaged: ${r.stdout}${r.stderr}`);
        const files = allFiles(dir).map((file) => path.relative(dir, file).split(path.sep));
        const parts = files.filter((at) => at.at(-1).endsWith('.lock') || at[0] === 'taking' || at[0].startsWith('fast_import_crash_') || /^\.?tmp[_-]/.test(at.at(-1)));
        return parts.length + r.stdout.split('\n').filter((line) => line.startsWith('unreachable ')).length;
      },
      starts: () => starts,
    };
  };
}
