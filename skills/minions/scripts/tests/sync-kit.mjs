import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TRIAL } from '../lib/trial.mjs';
import { makeRepo, git, trackEvents, cloneRepo, withoutWindowStarts } from './helpers.mjs';

export const TOPIC = ['Topics', '2026.12.05 - Shared topic'];
export const ENV = { MINIONS_WORKTREES: undefined };

// true when every board of this run keeps the new form of the record ("scripts/Record trial.mjs"), whose acts go to the remote by themselves
export const PRESENT = Boolean(process.env[TRIAL]);

// the owner's leave to push, which a board of the new form has from the words that shared it
export const letPush = (m) => (PRESENT ? null : m.ok(['set', 'sync.push', 'true', '--words', 'push the record']));

// what a sync says when nothing is left on this machine
export const ALL_SENT = PRESENT ? /^sync: .* · (sent \d+ acts?|nothing waited here)$/m : /pushed to origin$/m;

export function at(e, dir) {
  return {
    dir,
    run: (args) => e.run(args, { cwd: dir, env: ENV }),
    ok: (args) => e.ok(args, { cwd: dir, env: ENV }),
    json: (args) => e.json(args, { cwd: dir, env: ENV }),
    state: () => e.state({ cwd: dir, env: ENV }),
    owner: () => e.owner({ cwd: dir, env: ENV }),
  };
}

export function identify(dir) {
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'core.autocrlf', 'false');
  git(dir, 'config', 'commit.gpgsign', 'false');
}

export function clone(origin, to) {
  cloneRepo(origin, to);
  identify(to);
  return to;
}

export function write(dir, file, text) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
}

export function commit(dir, file, text, msg) {
  write(dir, file, text);
  git(dir, 'add', '--', file);
  git(dir, 'commit', '-q', '-m', msg, '--', file);
}

export function world(e, clones = ['one', 'two'], { tracked = false, join = true } = {}) {
  const seed = makeRepo(path.join(e.base, 'seed'));
  commit(seed, 'notes.md', 'notes\n', 'notes');
  commit(seed, [...TOPIC, 'plan.md'].join('/'), 'plan\n', 'plan');
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', seed, origin);
  const w = { origin };
  for (const name of clones) {
    const dir = clone(origin, path.join(e.base, name, 'Workspace'));
    w[name] = { dir, m: at(e, path.join(dir, ...TOPIC)) };
  }
  const [first, ...rest] = clones.map((n) => w[n]);
  first.m.ok(['init', 'shared topic', '--shared', '--words', 'go', '--check', 'fast=node -e 0']);
  if (tracked) trackEvents(first.dir, first.m.dir);
  else git(first.dir, 'add', '--', TOPIC.join('/'));
  git(first.dir, 'commit', '-q', '-m', 'the board');
  git(first.dir, 'push', '-q');
  for (const c of rest) git(c.dir, 'pull', '-q', '--no-rebase');
  w.line = `${PRESENT ? 'minions-board' : 'minions-record'}/${first.m.state().board.loop}`;
  if (join && !tracked && rest.length) {
    first.m.ok(['sync']);
    if (!PRESENT) git(first.dir, 'push', '-q', 'origin', `refs/${w.line}:refs/heads/${w.line}`);
    for (const c of rest) c.m.ok(['sync']);
  }
  return w;
}

export function tree(dir) {
  const out = {};
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.name === '.git' || (ent.name === 'local' && path.basename(d) === '.minions')) continue;
      if (ent.isDirectory()) walk(p);
      else out[path.relative(dir, p).split(path.sep).join('/')] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return out;
}

export function snapshot(dir) {
  return {
    head: git(dir, 'rev-parse', 'HEAD'),
    branches: git(dir, 'for-each-ref', 'refs/heads'),
    status: git(dir, 'status', '--porcelain', '--untracked-files=all'),
    staged: git(dir, 'diff', '--cached'),
    unstaged: git(dir, 'diff'),
    files: tree(dir),
  };
}

export const remoteTip = (origin, line) => {
  try {
    return git(origin, 'rev-parse', '--verify', '-q', `refs/heads/${line}`);
  } catch {
    return null;
  }
};
// the newest commit of the record that this clone holds
export const ownTip = ({ dir, m }, line) => (PRESENT ? git(path.join(m.dir, '.minions', 'record'), 'rev-parse', 'refs/heads/board') : git(dir, 'rev-parse', `refs/${line}`));
export const lineFiles = (dir, ref) => git(dir, 'ls-tree', '-r', '--name-only', ref).split('\n').filter(Boolean);

export function sameBoard(...ms) {
  const [x, ...ys] = ms.map((m) => {
    const s = m.state();
    delete s.at;
    delete s.board.root;
    for (const c of s.columns.doing) delete c.secs;
    delete s.health.side_work;
    // the new form holds no past, so there these two come from the acts that a test's own commands made on one clone
    if (PRESENT) for (const past of ['record', 'said']) delete s[past];
    return withoutWindowStarts(s);
  });
  for (const y of ys) assert.deepEqual(y, x);
}

export function onMachine(e, m, machine) {
  const home = path.join(e.base, `home of ${machine}`);
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ machine }));
  const env = { ...ENV, MINIONS_HOME: home };
  return {
    dir: m.dir,
    run: (args) => e.run(args, { cwd: m.dir, env }),
    ok: (args) => e.ok(args, { cwd: m.dir, env }),
    json: (args) => e.json(args, { cwd: m.dir, env }),
    state: () => e.state({ cwd: m.dir, env }),
    owner: () => e.owner({ cwd: m.dir, env }),
  };
}

export const numbered = (m) => m.json(['list', 'cards']).cards.map((c) => `${c.no} ${c.title}`).sort();

