import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeRepo, git, trackEvents, cloneRepo, withoutWindowStarts } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';

export const TOPIC = ['Topics', '2026.12.05 - Shared topic'];
export const ENV = { MINIONS_WORKTREES: undefined };

export function at(e, dir) {
  return {
    dir,
    run: (args) => e.run(args, { cwd: dir, env: ENV }),
    ok: (args) => e.ok(args, { cwd: dir, env: ENV }),
    json: (args) => e.json(args, { cwd: dir, env: ENV }),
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
  w.line = `minions-record/${first.m.json(['board']).board.loop}`;
  if (join && !tracked && rest.length) {
    first.m.ok(['sync']);
    git(first.dir, 'push', '-q', 'origin', `refs/${w.line}:refs/heads/${w.line}`);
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
export const lineFiles = (dir, ref) => git(dir, 'ls-tree', '-r', '--name-only', ref).split('\n').filter(Boolean);

export function sameBoard(...ms) {
  const [x, ...ys] = ms.map((m) => {
    const s = m.json(['board']);
    delete s.at;
    delete s.board.root;
    for (const c of s.columns.doing) delete c.secs;
    delete s.health.side_work;
    // the requirement rule's two windows end at the instant each board was read, so they never match between two readings
    for (const w of [s.health.rule_cost.now, s.health.rule_cost.before]) {
      delete w.from;
      delete w.to;
    }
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
  };
}

export const numbered = (m) => m.json(['list', 'cards']).cards.map((c) => `${c.no} ${c.title}`).sort();

export async function served(root, fn) {
  const { server } = makeServer(root);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  const get = async (p) => {
    const r = await fetch(new URL(p, base));
    return { status: r.status, text: await r.text() };
  };
  try {
    await fn(get);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}
