// The record of a board in a bare git repository of its own: a state is a commit, the newest tip is the branch board, and the lines
// of a write are its message. What a write makes and the branch does not hold is unreachable to git, and what a move takes off the
// branch is held by the branch's log: so the ages of the port are the ages of git's own objects and log entries.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from '../../../spawns.mjs';
import { LockHeld, dirLock } from '../../../util.mjs';
import { realMs } from '../../../clock.mjs';

const TIP = 'refs/heads/board';
// the newest tip this machine has seen where the machines of a shared board meet
export const SEEN = 'refs/place/board';
// the locks a stopped move, a stopped look at that place and a stopped sweep leave
const LOCKS = [`${TIP}.lock`, `logs/${TIP}.lock`, `${SEEN}.lock`, 'gc.pid.lock'];
export const NO_TIP = '0'.repeat(40);
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
export const ID = /^[0-9a-f]{40}$/;
const WINDOWS = process.platform === 'win32';

// What the record reads and writes, and how long git holds a lock, must not hang on the settings of the person or the machine: git gets
// none of them, and these on every call. The record's own settings may take in those of the repository beside it, so what could change an
// answer there is named here too.
export const SETTINGS = Object.entries({
  'core.logAllRefUpdates': 'always',
  // git leaves loose objects and branches to the disk's own time, and a machine that loses power then keeps a branch without its write
  'core.fsync': 'all',
  // one flush for all the objects of a write: with one for each, a first write of 900 files took half a minute on a busy disk
  'core.fsyncMethod': 'batch',
  // git before 2.36 knows only this one; a later git flushes as the two above say and warns
  'core.fsyncObjectFiles': 'true',
  'core.filesRefLockTimeout': '100',
  'core.ignoreCase': 'false',
  'core.precomposeUnicode': 'false',
  'core.autocrlf': 'false',
  'core.eol': 'lf',
  'core.attributesFile': '/dev/null',
  // a hook on the branch would run while its lock is held
  'core.hooksPath': '/dev/null',
  'gc.auto': '0',
  'maintenance.auto': 'false',
  // packs with ages inside them came with git 2.37, and packed refs and the commit graph only add locks a stopped git leaves behind
  'gc.cruftPacks': 'false',
  'gc.packRefs': 'false',
  'gc.writeCommitGraph': 'false',
  'log.showSignature': 'false',
  'log.follow': 'false',
}).flatMap(([name, value]) => ['-c', `${name}=${value}`]);

// what git says without what it says of the settings above
export const withoutWarnings = (said) => said.replace(/^(warning|hint): .*fsyncObjectFiles.*\n?/gim, '').trim();

// Not told who writes, git asks the network for the name of the machine while it holds the lock on the branch, for longer than a lock lives.
const WRITER = { GIT_AUTHOR_NAME: 'record', GIT_AUTHOR_EMAIL: 'record@localhost', GIT_COMMITTER_NAME: 'record', GIT_COMMITTER_EMAIL: 'record@localhost' };

// A hook of git that calls the tool hands down GIT_DIR and more, which name another repository. Git before 2.32 does not know
// GIT_CONFIG_GLOBAL and looks for the person's settings in these two folders.
function environment(dir) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(GIT_|HOME$|XDG_CONFIG_HOME$)/i.test(name)));
  return { ...env, ...WRITER, HOME: dir, XDG_CONFIG_HOME: dir, LC_ALL: 'C', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_DEFAULT_REF_FORMAT: 'files', GIT_DEFAULT_HASH: 'sha1' };
}

const startGit = (argv, options) => spawnSync('git', argv, options);

function caller(start, dir, before, cwd) {
  return (args, input) => {
    const { status, signal, stdout, stderr, error } = start(['--no-pager', ...SETTINGS, ...before, ...args], { input, cwd, env: environment(dir), maxBuffer: Infinity, windowsHide: true });
    // git that refuses a long write closes its input early, which is an error here too, but it has answered
    if (error && status === null && !signal) throw new Error(`git cannot run for the record: ${error.message}`, { cause: error });
    return { ok: status === 0, killed: status === null, out: stdout, err: withoutWarnings(stderr.toString('utf8')) };
  };
}

// a new and empty record in a folder that is not there yet
export function newRecord(dir, { start = startGit } = {}) {
  // HEAD names a branch nobody writes: on board, git would lock HEAD too with every move
  const made = caller(start, dir, [])(['init', '-q', '--bare', '--template=', '--initial-branch=empty', dir]);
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
  return `${sentences.join('\n')}\n\n${lines.map(({ id, ...line }) => JSON.stringify({ id, ...line })).join('\n')}\n`;
}

// what each line of an act starts with in a message, for git to look for
export const LINE = '^{"id":';

function linesOf(message, tip, person) {
  if (message.trim() === '') return [];
  try {
    const at = message.indexOf('\n\n');
    if (at >= 0) return message.slice(at + 2).split('\n').filter(Boolean).map((line) => JSON.parse(line));
  } catch {}
  throw new Error(`the write ${tip} of the record holds no line of an act: ${person} made it by hand, not by a command`);
}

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

// what cat-file --batch answers, one text for each name asked, null for what is not there; fewer when it broke off inside one
function textsOf(out) {
  const texts = [];
  for (let at = 0; at < out.length;) {
    const end = out.indexOf(10, at);
    if (end < 0) break;
    const size = out.toString('utf8', at, end).match(/^[0-9a-f]{40} \w+ (\d+)$/)?.[1];
    at = end + 1;
    if (size !== undefined && at + Number(size) >= out.length) break;
    texts.push(size === undefined ? null : out.toString('utf8', at, at + Number(size)));
    if (size !== undefined) at += Number(size) + 1;
  }
  return texts;
}

// the writes that log --format=%H --raw names for one file: { tip, id }, with id null where the file went
function changesOf(out) {
  const changes = [];
  for (const line of out.split('\n')) {
    if (ID.test(line)) changes.push({ tip: line, id: null });
    const [, mode, id] = line.match(/^:\d+ (\d+) [0-9a-f]+ ([0-9a-f]+) /) ?? [];
    if (id && Number(mode) !== 0) changes.at(-1).id = id;
  }
  return changes;
}

// the ages in milliseconds past which a lock and a write outside the line belong to nobody alive
export const OLD = Object.freeze({ lock: 10_000, write: 600_000 });

// whether git says that somebody else holds or has just moved a branch
export const isTaken = (said) => /File exists|but expected|already exists|couldn't set/i.test(said) || (WINDOWS && /Permission denied|Invalid argument/.test(said));

// A lock dated further ahead than it may be old was left before the clock was set back.
// True when it took the lock away. Of two that find it old, the second must not take the new lock of the first, so they look and take one at a time
export function takeOldLock(dir, name, age = OLD.lock) {
  const lock = path.join(dir, name);
  const isOld = () => {
    try {
      return Math.abs(realMs() - fs.statSync(lock).mtimeMs) > age;
    } catch (e) {
      if (e.code === 'ENOENT') return false;
      throw e;
    }
  };
  if (!isOld()) return false;
  let release;
  try {
    release = dirLock(path.join(dir, 'taking'), { waitMs: 0, staleMs: 60000 });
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

// the newest tip of each record that git has said is there, though in a pack
const packed = new Map();

// the store of the record in dir
export function gitStore(dir, { old = OLD, start = startGit } = {}) {
  // git starts in no folder that is gone, and the one a command was called from may be: it can be a checkout that this command has just taken away
  const git = caller(start, dir, [`--git-dir=${dir}`], path.isAbsolute(dir) && fs.existsSync(dir) ? dir : undefined);
  const failed = (what, { err }) => new Error(`the record in ${dir} cannot ${what}: ${err || 'git was stopped'}`);

  // the ids of these commits, null for one the record does not hold
  function ids(...names) {
    const r = git(['cat-file', '--batch-check=%(objectname) %(objecttype)'], `${names.join('\n')}\n`);
    if (!r.ok) throw failed('be read', r);
    return r.out.toString('utf8').trimEnd().split('\n').map((line) => line.match(/^([0-9a-f]{40}) commit$/)?.[1] ?? null);
  }
  const textOf = (file) => {
    try {
      return fs.readFileSync(path.join(dir, file), 'utf8');
    } catch (e) {
      if (['ENOENT', 'ENOTDIR'].includes(e.code)) return null;
      throw new Error(`the record in ${dir} cannot be read: ${e.message}`, { cause: e });
    }
  };

  // git says of a write it cannot read what it says of one that is not there
  function holds(tip) {
    if (tip === null) return true;
    if (!ID.test(tip)) return false;
    if (ids(tip)[0] !== null) return true;
    if (textOf(`objects/${tip.slice(0, 2)}/${tip.slice(2)}`) !== null) throw new Error(`the record in ${dir} cannot be read: its write ${tip} is damaged`);
    return false;
  }

  // the newest tip, null only while there is no branch, and after it the ids of the others. A branch that is there and gives no write is damage, never an empty record
  function newest(...others) {
    for (let again = true; ; again = false) {
      const [tip, ...rest] = ids(TIP, ...others);
      if (tip !== null) return [tip, ...rest];
      const named = textOf(TIP) ?? textOf('packed-refs')?.match(new RegExp(`^(\\S+) ${TIP}$`, 'm'))?.[1];
      if (named === undefined) return [null, ...rest];
      // the first write of the record may have come between the two looks
      if (again) continue;
      const id = named.trim();
      throw new Error(`the record in ${dir} cannot be read: ${ID.test(id) ? `its newest write ${id} is gone or damaged` : `the file ${TIP} of its branch names no write`}`);
    }
  }

  const isUnder = (a, b) => {
    const r = git(['merge-base', '--is-ancestor', a, b]);
    if (r.ok) return true;
    if (r.err || r.killed) throw failed('compare two writes', r);
    return false;
  };

  const takeOld = (lock) => takeOldLock(dir, lock, old.lock);

  // git writes a report beside the record when it gets a write it cannot make or only a part of one
  function dropReports() {
    for (const name of fs.readdirSync(dir)) if (name.startsWith('fast_import_crash_')) fs.rmSync(path.join(dir, name), { force: true });
  }

  function textsNamed(names, what) {
    const texts = [];
    while (texts.length < names.length) {
      const some = git(['cat-file', '--batch'], `${names.slice(texts.length).join('\n')}\n`);
      const found = textsOf(some.out);
      texts.push(...found);
      if (some.killed || (some.ok && found.length === 0)) throw failed(what, some);
      // git ends at a text that breaks off on the disk, and says nothing of those after it
      if (texts.length < names.length) texts.push(null);
    }
    return texts;
  }

  function read(tip) {
    if (tip === null) return { tip: null, files: new Map() };
    if (tip !== undefined && !ID.test(tip)) return null;
    const r = git(['archive', '--format=tar', tip ?? TIP]);
    if (r.ok) return filesOf(r.out);
    if (tip === undefined) return read(newest()[0]);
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
        if (r.ok && textOf(TIP)?.trim() === to) return 'moved';
        // A move that held its lock for too long had it taken away, and then git puts the lock of the other in the branch's place and tells
        // the wrong one that it went in. So what stands in the branch says who did.
        const [tip, held] = newest(to);
        if (held === null) return 'late';
        if (tip === to) return 'moved';
        if (tip !== null && tip !== from && isUnder(to, tip) && !(from !== null && isUnder(to, from))) return 'moved';
        // it was in, and a later move from it took it off again
        if (r.ok && textOf(`logs/${TIP}`)?.includes(`\n${to} `)) return 'moved';
        if (r.ok || tip !== from) return 'late';
        if (takeOld(LOCKS[0])) continue;
        // the branch may have gone away and come back between the two looks
        if (isTaken(r.err)) return 'locked';
        throw failed('move to a write', r);
      }
    },
    read,
    // the file of the branch says it with no start of git; a tip that a sweep has packed is asked of git, once
    tip() {
      const named = textOf(TIP)?.trim() ?? null;
      if (named !== null && (packed.get(dir) === named || textOf(`objects/${named.slice(0, 2)}/${named.slice(2)}`) !== null)) return named;
      const [tip] = newest();
      if (tip !== null) packed.set(dir, tip);
      return tip;
    },
    lines(after = null, to = undefined) {
      if ([after, to ?? null].some((tip) => tip !== null && !ID.test(tip))) return null;
      if (to === null) return holds(after) ? [] : null;
      const r = git(['log', '-z', '--reverse', '--encoding=UTF-8', '--format=%H%n%an%n%B', after === null ? to ?? TIP : `${after}..${to ?? TIP}`, '--']);
      if (r.ok) {
        return r.out.toString('utf8').split('\0').filter(Boolean).flatMap((entry) => {
          const [tip, person] = entry.split('\n', 2);
          return linesOf(entry.slice(tip.length + person.length + 2), tip, person).map((line) => ({ ...line, tip }));
        });
      }
      if (!holds(after) || !holds(to ?? null)) return null;
      if (to === undefined && newest()[0] === null) return [];
      throw failed('read its lines', r);
    },
    versions(file, most, to = undefined) {
      if (to !== undefined && !ID.test(to)) return to === null ? [] : null;
      const r = git(['--literal-pathspecs', 'log', '--format=%H', '--raw', '--root', '--no-abbrev', '--no-renames', ...(Number.isFinite(most) ? [`--max-count=${most}`] : []), to ?? TIP, '--', file]);
      if (!r.ok) {
        if (to !== undefined && !holds(to)) return null;
        if (newest()[0] === null) return [];
        throw failed(`read the past of ${file}`, r);
      }
      const changes = changesOf(r.out.toString('utf8'));
      const names = changes.flatMap(({ tip, id }) => (id === null ? [tip] : [tip, id]));
      const texted = textsNamed(names, `read the past of ${file}`).values();
      return changes.map(({ tip, id }) => {
        const commit = texted.next().value;
        if (commit === null) throw failed(`read the past of ${file}`, { err: `its write ${tip} is damaged` });
        const text = id === null ? null : texted.next().value;
        return { tip, ...(id !== null && text === null ? { damaged: true } : { text }), lines: linesOf(commit.slice(commit.indexOf('\n\n') + 2), tip, commit.match(/^author (.*) <[^<]*$/m)?.[1]) };
      });
    },
    texts: (places) => textsNamed(places.map(({ tip, path: file }) => `${ID.test(tip) ? tip : NO_TIP}:${file}`), 'read texts of its past'),
    changedBetween(a, b) {
      if (![a, b].every((tip) => tip === null || ID.test(tip))) return null;
      const r = git(['diff-tree', '-r', '-z', '--name-only', '--no-renames', a ?? EMPTY_TREE, b ?? EMPTY_TREE]);
      if (r.ok) return r.out.toString('utf8').split('\0').filter(Boolean);
      if (!holds(a) || !holds(b)) return null;
      throw failed('compare two states', r);
    },
    sweep() {
      // to git a branch that names no write holds nothing, and it would take the whole record away
      newest();
      for (const lock of LOCKS) takeOld(lock);
      dropReports();
      const before = `@${seconds(realMs() - old.write)} +0000`;
      const r = git(['-c', `gc.reflogExpire=${before}`, '-c', `gc.reflogExpireUnreachable=${before}`, 'gc', '--quiet', `--prune=${before}`]);
      // a write or another sweep is at work: the next sweep takes what this one left
      if (!r.ok && !/File exists|already running/.test(r.err)) throw failed('be swept', r);
    },
  };
}
