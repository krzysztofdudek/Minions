// Clones of one shared board whose record holds only what stands now, each in a folder of its own with a remote between them.
import fs from 'node:fs';
import path from 'node:path';
import { git, makeRepo } from './board.mjs';
import { clone } from './sync-kit.mjs';

export const ON_TRIAL = { env: { MINIONS_TEST_PRESENT: '1' }, git: false };
export const WORDS = ['--words', 'do it'];
const TOPIC = path.join('Topics', 'Shop');
const recordOf = (dir) => path.join(dir, '.minions', 'record');

export function workspaces(e, names = ['one', 'two']) {
  const seed = makeRepo(path.join(e.base, 'seed'));
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', seed, origin);
  const machine = (name) => {
    const top = clone(origin, path.join(e.base, name));
    git(top, 'config', 'user.name', name);
    const dir = path.join(top, TOPIC);
    fs.mkdirSync(dir, { recursive: true });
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
      goesAway: () => git(top, 'remote', 'set-url', 'origin', path.join(e.base, 'nowhere.git')),
      comesBack: () => git(top, 'remote', 'set-url', 'origin', origin),
    };
    return m;
  };
  return { origin, machines: names.map(machine) };
}

// the first clone shares the board, and the others have read it
export function sharedBoard(e, names) {
  const { origin, machines } = workspaces(e, names);
  const [first, ...rest] = machines;
  first.ok('init', 'sell shoes', '--shared', '--words', 'go');
  git(first.top, 'add', '--', 'Topics');
  git(first.top, 'commit', '-qm', 'the board');
  git(first.top, 'push', '-q');
  for (const m of rest) {
    git(m.top, 'pull', '-q', '--no-rebase');
    m.ok('sync');
  }
  const branch = git(origin, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/minions-board');
  return { origin, machines, there: () => git(origin, 'rev-parse', branch) };
}
