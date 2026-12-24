// Clones of one shared board whose record holds only what stands now, each in a folder of its own with a remote between them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT, git, makeRepo } from './board.mjs';
import { hook, quoted, unhook } from './Say kit.mjs';
import { clone } from './sync-kit.mjs';

export const ON_TRIAL = { env: { MINIONS_TEST_PRESENT: '1' }, git: false };
export const WORDS = ['--words', 'do it'];
const TOPIC = path.join('Topics', 'Shop');
const recordOf = (dir) => path.join(dir, '.minions', 'record');

const tipAt = (origin) => git(origin, 'for-each-ref', '--format=%(objectname)', 'refs/heads/minions-board');

// the clone of this name under base, whose commands run in the folder of the board
function machineIn(e, base, name) {
  const [origin, top] = [path.join(base, 'origin.git'), path.join(base, name)];
  const dir = path.join(top, TOPIC);
  const at = { cwd: dir, env: { MINIONS_WORKTREES: undefined } };
  const m = {
    name, top, dir,
    run: (...args) => e.run(args, at),
    ok: (...args) => e.ok(args, at),
    json: (...args) => e.json(args, at),
    refused(...args) {
      const r = m.run(...args);
      if (!r.code) throw new Error(`${name}: ${args.join(' ')} went through\n${r.all}`);
      return r.all;
    },
    // files a matter and gives its number
    files: (title, ...flags) => Number(m.ok('add', title, '--result', 'record', '--c', '[see] ok', '--plain', `${title}.`, ...WORDS, ...flags).match(/^(\d+) /m)[1]),
    card: (no) => m.json('show', String(no)),
    titles: () => m.json('list', 'cards').cards.map((c) => `${c.no} ${c.title}`),
    tip: () => git(recordOf(dir), 'rev-parse', 'refs/heads/board'),
    writes: () => Number(git(recordOf(dir), 'rev-list', '--count', 'refs/heads/board')),
    goesAway: () => git(top, 'remote', 'set-url', 'origin', path.join(base, 'nowhere.git')),
    comesBack: () => git(top, 'remote', 'set-url', 'origin', origin),
  };
  return m;
}

export function workspaces(e, names = ['one', 'two']) {
  const seed = makeRepo(path.join(e.base, 'seed'));
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', seed, origin);
  const machine = (name) => {
    git(clone(origin, path.join(e.base, name)), 'config', 'user.name', name);
    const m = machineIn(e, e.base, name);
    fs.mkdirSync(m.dir, { recursive: true });
    return m;
  };
  return { origin, machines: names.map(machine) };
}

// the same clones and their remote as they stand now, once more in a folder of their own, so that one start serves several plays
export function playedApart({ origin, machines }, e, play) {
  const base = path.join(e.base, play);
  for (const from of [origin, ...machines.map(({ top }) => top)]) fs.cpSync(from, path.join(base, path.basename(from)), { recursive: true });
  const apart = machines.map(({ name }) => machineIn(e, base, name));
  for (const m of apart) m.comesBack();
  const there = path.join(base, path.basename(origin));
  return { origin: there, machines: apart, there: () => tipAt(there) };
}

// the first clone shares the board, and the others have read it. before: what the first one does before it shares, which starts git less often than after
export function sharedBoard(e, names, before = null) {
  const { origin, machines } = workspaces(e, names);
  const [first, ...rest] = machines;
  first.ok('init', 'sell shoes', before ? '--local' : '--shared', '--words', 'go');
  if (before) {
    before(first);
    first.ok('share', '--words', 'share it');
  }
  git(first.top, 'add', '--', 'Topics');
  git(first.top, 'commit', '-qm', 'the board');
  git(first.top, 'push', '-q');
  for (const m of rest) {
    git(m.top, 'pull', '-q', '--no-rebase');
    m.ok('sync');
  }
  return { origin, machines, there: () => tipAt(origin) };
}

// while the next push is on its way, or the first one for which this line of shell holds, the other machine runs this command, or each of a list, to its end
export function beaten(e, origin, by, args, when = ':') {
  const commands = (Array.isArray(args[0]) ? args : [args]).map((x) => quoted([process.execPath, SCRIPT, ...x])).join(' && ');
  const mark = path.join(e.base, 'beaten');
  fs.rmSync(mark, { force: true });
  hook(origin, 'pre-receive', `[ -f ${quoted([mark])} ] && exit 0\n${when} || exit 0\n: > ${quoted([mark])}\n(unset GIT_DIR GIT_QUARANTINE_PATH GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES; cd ${quoted([by.dir])} && ${commands}) >${quoted([`${mark}.said`])} 2>&1\nexit 0`);
  return () => {
    unhook(origin, 'pre-receive');
    assert.ok(fs.existsSync(mark), 'the other machine was first');
    return fs.readFileSync(`${mark}.said`, 'utf8');
  };
}
