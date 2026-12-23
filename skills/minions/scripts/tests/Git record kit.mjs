// The real record as its contract asks for it: a git repository in a folder of its own, whose files are made older instead of the clock
// moved, and whose writes can be cut off by a process that ends itself (Record process.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { after } from 'node:test';
import { PATIENCE, tmpDir } from './helpers.mjs';
import { git as plainGit } from '../lib/git.mjs';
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

// each way the text of a file can be damaged; the third breaks off after its size, which git still reads
const SPOILS = [
  (object) => fs.rmSync(object),
  (object) => overwrite(object, 'no object of git'),
  (object) => overwrite(object, fs.readFileSync(object).subarray(0, 14)),
  (object) => overwrite(object, ''),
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
      spoilText(way, tip, file) {
        if (way > SPOILS.length) return false;
        const id = spawnSync('git', [`--git-dir=${dir}`, 'rev-parse', `${tip}:${file}`], { encoding: 'utf8' }).stdout.trim();
        SPOILS[way - 1](path.join(dir, 'objects', id.slice(0, 2), id.slice(2)));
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

// a commit on a branch that is there, as the page of a host makes one; its name comes back
export function commitByHand(dir, ref, person, changes) {
  const text = (said) => `data ${Buffer.byteLength(said)}\n${said}\n`;
  const files = Object.entries(changes).map(([file, said]) => `M 100644 inline ${file}\n${text(said)}`).join('');
  const who = `${person} <person@example.com> 1900000000 +0000`;
  const input = `commit ${ref}\nauthor ${who}\ncommitter ${who}\n${text('Update board.json\n\nOn the page of the host')}from ${ref}^0\n${files}`;
  const r = spawnSync('git', [`--git-dir=${dir}`, 'fast-import', '--quiet'], { input, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git fast-import failed: ${r.stderr}`);
  return spawnSync('git', [`--git-dir=${dir}`, 'rev-parse', ref], { encoding: 'utf8' }).stdout.trim();
}

const TO_THE_PLACE = ['fetch', 'push', 'ls-remote'];
const slashed = (file) => file.split(path.sep).join('/');

// A bare repository beside the records of the machines that meet in it. Its answers are git's own: a host that says no is a hook or a
// program of that repository, and an answer that is lost or too slow is one that came and is told as a call stopped at its limit.
export function placeOnDisk({ gitStore, newRecord, gitRemote, branch = 'minions-board/k3f9' }) {
  return ({ old, limit }) => {
    home ??= tmpDir('minions-record-');
    const dir = path.join(home, `place ${++records}`);
    const said = `${dir} words`;
    const hook = path.join(dir, 'hooks', 'pre-receive');
    const run = (...args) => {
      const r = spawnSync('git', args, { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
      return r.stdout.trim();
    };
    run('init', '-q', '--bare', '--template=', dir);
    fs.mkdirSync(path.dirname(hook));
    const make = recordOnDisk({ gitStore, newRecord });
    let trips = 0;
    let before = null;
    let lost = null;
    let slow = 0;
    let unreached = false;
    const machines = [];

    const refuse = (words) => {
      if (words === null) return fs.rmSync(hook, { force: true });
      fs.writeFileSync(said, words);
      fs.writeFileSync(hook, `#!/bin/sh\ncat "${slashed(said)}" >&2\nexit 1\n`, { mode: 0o755 });
    };
    const stopped = { ok: false, code: null, out: '', err: `no answer within ${limit / 1000} s`, timedOut: true };

    function start(cwd, argv, options) {
      if (!argv.some((one) => TO_THE_PLACE.includes(one))) return plainGit(cwd, argv, options);
      trips += 1;
      if (!argv.includes('push')) {
        const r = plainGit(cwd, argv, options);
        return slow > limit ? stopped : r;
      }
      if (unreached) {
        unreached = false;
        return plainGit(cwd, argv.map((one) => (one === 'place' ? `${dir} is not here` : one)), options);
      }
      const other = before;
      before = null;
      other?.();
      const when = lost;
      lost = null;
      if (when === 'before') refuse('the writes stop here');
      const r = plainGit(cwd, argv, options);
      if (when === 'before') refuse(null);
      return when !== null || slow > limit ? stopped : r;
    }

    return {
      dir,
      clone() {
        const record = make(old);
        run(`--git-dir=${record.dir}`, 'config', 'remote.place.url', dir);
        machines.push(record.dir);
        return {
          dir: record.dir,
          open: record.open,
          pass: record.pass,
          remote: () => gitRemote(record.dir, { place: 'place', branch, limit, old, start }),
          // a git killed while it moves a ref leaves this file
          cutLook: () => fs.writeFileSync(path.join(record.dir, 'refs', 'place', 'board.lock'), ''),
          force(tip) {
            if (tip === null) run(`--git-dir=${dir}`, 'update-ref', '-d', `refs/heads/${branch}`);
            else run(`--git-dir=${record.dir}`, 'push', '-q', '--force', dir, `${tip}:refs/heads/${branch}`);
          },
        };
      },
      first(other) {
        before = other;
      },
      refuse,
      unreached(is = true) {
        unreached = is;
      },
      byHand: (person, changes) => commitByHand(dir, `refs/heads/${branch}`, person, changes),
      away(is) {
        if (is) fs.renameSync(dir, `${dir} away`);
        else fs.renameSync(`${dir} away`, dir);
      },
      deny(words) {
        if (words !== null) fs.writeFileSync(said, words);
        for (const machine of machines) {
          for (const name of ['uploadpack', 'receivepack']) {
            if (words === null) run(`--git-dir=${machine}`, 'config', '--unset', `remote.place.${name}`);
            else run(`--git-dir=${machine}`, 'config', `remote.place.${name}`, `cat "${slashed(said)}" >&2; false`);
          }
        }
      },
      lose(when) {
        lost = when;
      },
      slow(ms) {
        slow = ms;
      },
      trips: () => trips,
    };
  };
}
