// The record of a board in a bare git repository of its own: a state is a commit, the newest tip is the branch board, and the lines
// of a write are its message. What a write makes and the branch does not hold is unreachable to git, and what a move takes off the
// branch is held by the branch's log: so the ages of the port are the ages of git's own objects and log entries.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from '../../../spawns.mjs';
import { LockHeld, dirLock } from '../../../util.mjs';
import { realMs } from '../../../clock.mjs';

const TIP = 'refs/heads/board';
// the locks a stopped move and a stopped sweep leave
const LOCKS = [`${TIP}.lock`, `logs/${TIP}.lock`, 'gc.pid.lock'];
const NO_TIP = '0'.repeat(40);
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const ID = /^[0-9a-f]{40}$/;
const WINDOWS = process.platform === 'win32';

// The person's own settings must not change what the record reads or writes, so git gets none of them, and these on every call. Git
// before 2.32 still reads the person's file, so what it could change there is named here too.
const SETTINGS = Object.entries({
  'core.logAllRefUpdates': 'always',
  // git leaves loose objects and branches to the disk's own time, and a machine that loses power then keeps a branch without its write
  'core.fsync': 'all',
  // one flush for all the objects of a write: with one for each, a first write of 900 files took half a minute on a busy disk
  'core.fsyncMethod': 'batch',
  'core.ignoreCase': 'false',
  'core.precomposeUnicode': 'false',
  'core.autocrlf': 'false',
  'core.eol': 'lf',
  'core.attributesFile': '/dev/null',
  'core.hooksPath': '/dev/null',
  // packs with ages inside them came with git 2.37, and packed refs and the commit graph only add locks a stopped git leaves behind
  'gc.cruftPacks': 'false',
  'gc.packRefs': 'false',
  'gc.writeCommitGraph': 'false',
  'log.showSignature': 'false',
}).flatMap(([name, value]) => ['-c', `${name}=${value}`]);

// a hook of git that calls the tool hands down GIT_DIR and more, which name another repository
function environment() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)));
  return { ...env, LC_ALL: 'C', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1', GIT_DEFAULT_REF_FORMAT: 'files', GIT_DEFAULT_HASH: 'sha1' };
}

const startGit = (argv, options) => spawnSync('git', argv, options);

function caller(start, before) {
  return (args, input) => {
    const { status, signal, stdout, stderr, error } = start([...SETTINGS, ...before, ...args], { input, env: environment(), maxBuffer: Infinity, windowsHide: true });
    // git that refuses a long write closes its input early, which is an error here too, but it has answered
    if (error && status === null && !signal) throw new Error(`git cannot run for the record: ${error.message}`, { cause: error });
    return { ok: status === 0, killed: status === null, out: stdout, err: stderr.toString('utf8').trim() };
  };
}

// a new and empty record in a folder that is not there yet
export function newRecord(dir, { start = startGit } = {}) {
  // HEAD names a branch nobody writes: on board, git would lock HEAD too with every move
  const made = caller(start, [])(['init', '-q', '--bare', '--template=', '--initial-branch=empty', dir]);
  if (!made.ok) throw new Error(`the record cannot be made in ${dir}: ${made.err}`);
}

// a path as fast-import reads it
function quoted(name) {
  // cat-file is asked for a path on a line of its own
  if (/[\0\n]/.test(name)) throw new Error(`a path of the record holds no line break: ${JSON.stringify(name)}`);
  return `"${name.replace(/[\\"]/g, '\\$&')}"`;
}

const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;
const seconds = (ms) => Math.floor(ms / 1000);

// a sentence for each act for the person who reads the history, then after an empty line each act as it was given
function messageOf(lines) {
  const plain = (text) => String(text).replace(/[\s\p{Cc}]+/gu, ' ').trim();
  const sentences = lines.map(({ id, person, machine, act, words }) => plain(`${person} on ${machine}: ${act}${words ? `: "${words}"` : ''} [${id}]`));
  return `${sentences.join('\n')}\n\n${lines.map((line) => JSON.stringify(line)).join('\n')}\n`;
}

const linesOf = (message) => message.slice(message.indexOf('\n\n') + 2).split('\n').filter(Boolean).map((line) => JSON.parse(line));

function streamOf({ from, changes, lines }) {
  const { person, at } = lines.at(-1) ?? {};
  const name = String(person ?? '').replace(/[<>\s\p{Cc}]+/gu, ' ').trim() || 'nobody';
  const now = seconds(realMs());
  const said = seconds(Date.parse(at));
  const files = [...changes].map(([file, text]) => (text === null ? `D ${quoted(file)}\n` : `M 100644 inline ${quoted(file)}\n${data(text)}`));
  // the last reset takes the branch away before git writes it: the commit is made and nothing points at it
  return `feature done\ncommit refs/heads/made\nmark :1\nauthor ${name} <> ${said >= 0 ? said : now} +0000\ncommitter ${name} <> ${now} +0000\n${data(messageOf(lines))}${from === null ? '' : `from ${from}\n`}${files.join('')}get-mark :1\nreset refs/heads/made\n\ndone\n`;
}

// git archive gives a commit's id and every file of it in one start; in a tar a long path comes in an entry of its own before the file
function filesOf(tar) {
  const files = new Map();
  let tip = null;
  let long = null;
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const field = (from, length) => {
      const bytes = tar.subarray(at + from, at + from + length);
      const end = bytes.indexOf(0);
      return bytes.toString('utf8', 0, end < 0 ? length : end);
    };
    const [name, size, type, folder] = [field(0, 100), parseInt(field(124, 12), 8), field(156, 1), field(345, 155)];
    const body = tar.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
    if (type === 'g') tip = body.toString('utf8').match(/ comment=([0-9a-f]+)\n/)[1];
    else if (type === 'x') long = pathIn(body);
    else {
      if (type === '0') files.set(long ?? (folder ? `${folder}/${name}` : name), body.toString('utf8'));
      long = null;
    }
  }
  return { tip, files };
}

// the entries of a tar's extra header: "<length of the entry> <key>=<value>\n"
function pathIn(body) {
  for (let at = 0; at < body.length;) {
    const length = parseInt(body.toString('utf8', at, body.indexOf(32, at)), 10);
    const entry = body.toString('utf8', body.indexOf(32, at) + 1, at + length - 1);
    if (entry.startsWith('path=')) return entry.slice(5);
    at += length;
  }
  return null;
}

// what cat-file --batch answers, one text for each name asked, null for what is not there
function textsOf(out, names) {
  let at = 0;
  return names.map(() => {
    const end = out.indexOf(10, at);
    const size = out.toString('utf8', at, end).match(/^[0-9a-f]{40} \w+ (\d+)$/)?.[1];
    at = end + 1;
    if (size === undefined) return null;
    const text = out.toString('utf8', at, at + Number(size));
    at += Number(size) + 1;
    return text;
  });
}

// the store of the record in dir; old holds the ages in milliseconds past which a lock and a write outside the line belong to nobody alive
export function gitStore(dir, { old = { lock: 10_000, write: 600_000 }, start = startGit } = {}) {
  const git = caller(start, [`--git-dir=${dir}`]);
  const failed = (what, { err }) => new Error(`the record in ${dir} cannot ${what}: ${err || 'git was stopped'}`);

  // the ids of these commits, null for one the record does not hold
  function ids(...names) {
    const r = git(['cat-file', '--batch-check=%(objectname) %(objecttype)'], `${names.join('\n')}\n`);
    if (!r.ok) throw failed('be read', r);
    return r.out.toString('utf8').trimEnd().split('\n').map((line) => line.match(/^([0-9a-f]{40}) commit$/)?.[1] ?? null);
  }
  const holds = (tip) => tip === null || (ID.test(tip) && ids(tip)[0] !== null);

  // true when it took the lock away. Of two that find it old, the second must not take the new lock of the first, so they look and take one at a time
  function takeOld(lock) {
    const isOld = () => {
      try {
        return realMs() - fs.statSync(lock).mtimeMs > old.lock;
      } catch (e) {
        if (e.code === 'ENOENT') return false;
        throw e;
      }
    };
    if (!isOld()) return false;
    let release;
    try {
      release = dirLock(path.join(dir, 'taking'), { waitMs: 0, pidCheck: true });
    } catch (e) {
      if (e instanceof LockHeld) return false;
      throw e;
    }
    try {
      if (!isOld()) return false;
      fs.rmSync(lock, { force: true });
      return true;
    } catch (e) {
      // on Windows a file another program has open cannot be removed for a moment
      if (WINDOWS && ['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) return false;
      throw e;
    } finally {
      release();
    }
  }

  // git writes a report beside the record when it gets a write it cannot make or only a part of one
  function dropReports() {
    for (const name of fs.readdirSync(dir)) if (name.startsWith('fast_import_crash_')) fs.rmSync(path.join(dir, name), { force: true });
  }

  function read(tip) {
    if (tip === null) return { tip: null, files: new Map() };
    if (tip !== undefined && !ID.test(tip)) return null;
    const r = git(['archive', '--format=tar', tip ?? TIP]);
    if (r.ok) return filesOf(r.out);
    if (tip === undefined) return read(ids(TIP)[0]);
    if (!holds(tip)) return null;
    throw failed('be read', r);
  }

  return {
    make(write) {
      if (write.from !== null && !ID.test(write.from)) return null;
      const r = git(['fast-import', '--quiet'], streamOf(write));
      if (r.ok) return r.out.toString('utf8').trim();
      dropReports();
      if (!holds(write.from)) return null;
      throw failed('take a write', r);
    },
    move(from, to) {
      if (!ID.test(to) || (from !== null && !ID.test(from))) return 'late';
      for (;;) {
        const r = git(['update-ref', '-m', 'move', TIP, to, from ?? NO_TIP]);
        if (r.ok) return 'moved';
        const [newest, held] = ids(TIP, to);
        if (r.killed && newest === to) return 'moved';
        if (newest !== from || held === null) return 'late';
        if (takeOld(path.join(dir, LOCKS[0]))) continue;
        // the branch may have gone away and come back between the two looks
        const taken = /File exists|but expected|already exists/.test(r.err) || (WINDOWS && /Permission denied|Invalid argument/.test(r.err));
        if (taken) return 'locked';
        throw failed('move to a write', r);
      }
    },
    read,
    lines(after = null) {
      if (after !== null && !ID.test(after)) return null;
      const r = git(['log', '-z', '--reverse', '--encoding=UTF-8', '--format=%H%n%B', after === null ? TIP : `${after}..${TIP}`, '--']);
      if (r.ok) {
        return r.out.toString('utf8').split('\0').filter(Boolean).flatMap((entry) => linesOf(entry.slice(41)).map((line) => ({ ...line, tip: entry.slice(0, 40) })));
      }
      if (!holds(after)) return null;
      if (ids(TIP)[0] === null) return [];
      throw failed('read its lines', r);
    },
    versions(file, most) {
      const r = git(['--literal-pathspecs', 'log', '--format=%H', ...(Number.isFinite(most) ? [`--max-count=${most}`] : []), TIP, '--', file]);
      if (!r.ok) {
        if (ids(TIP)[0] === null) return [];
        throw failed(`read the past of ${file}`, r);
      }
      const tips = r.out.toString('utf8').split('\n').filter(Boolean);
      if (tips.length === 0) return [];
      const names = tips.flatMap((tip) => [tip, `${tip}:${file}`]);
      const all = git(['cat-file', '--batch'], `${names.join('\n')}\n`);
      if (!all.ok) throw failed(`read the past of ${file}`, all);
      const texts = textsOf(all.out, names);
      return tips.map((tip, i) => {
        const commit = texts[2 * i];
        return { tip, text: texts[2 * i + 1], lines: linesOf(commit.slice(commit.indexOf('\n\n') + 2)) };
      });
    },
    changedBetween(a, b) {
      if (![a, b].every((tip) => tip === null || ID.test(tip))) return null;
      const r = git(['diff-tree', '-r', '-z', '--name-only', '--no-renames', a ?? EMPTY_TREE, b ?? EMPTY_TREE]);
      if (r.ok) return r.out.toString('utf8').split('\0').filter(Boolean);
      if (!holds(a) || !holds(b)) return null;
      throw failed('compare two states', r);
    },
    sweep() {
      for (const lock of LOCKS) takeOld(path.join(dir, lock));
      dropReports();
      const before = `@${seconds(realMs() - old.write)} +0000`;
      const r = git(['-c', `gc.reflogExpire=${before}`, '-c', `gc.reflogExpireUnreachable=${before}`, 'gc', '--quiet', `--prune=${before}`]);
      // a write or another sweep is at work: the next sweep takes what this one left
      if (!r.ok && !/File exists|already running/.test(r.err)) throw failed('be swept', r);
    },
  };
}
