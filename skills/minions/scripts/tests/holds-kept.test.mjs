import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, SCRIPT, PATIENCE } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

const S = JSON.stringify(SCRIPT);

const WORKER = `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const label = process.argv[2].match(/brief ([BVL]\\d+)/)[1];
const base = path.join(process.env.MINIONS_ROOT, '..');
const flag = (name) => fs.existsSync(path.join(base, name));
const cut = () => {
  if (flag('cut-the-remote') && fs.existsSync(path.join(base, 'origin.git'))) fs.renameSync(path.join(base, 'origin.git'), path.join(base, 'origin.away'));
};
if (flag('die')) {
  cut();
  process.exit(1);
}
const git = (...a) => spawnSync('git', a, { stdio: 'ignore' });
fs.writeFileSync('work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
cut();
const r = spawnSync(process.execPath, [${S}, 'report', label, '--done', 'all', '--note', 'done'], { encoding: 'utf8' });
fs.writeFileSync(path.join(base, 'report-' + label + '.txt'), r.stdout + r.stderr);
`;

const tick = (e) => e.ok(['_engine', '--once']);
const of = (e, kind) => e.events().filter((x) => x.do === kind);
const roundFile = (e) => path.join(e.dir, '.minions', 'local', 'engine.round.json');
const hourAgo = () => new Date(Date.now() - 3600 * 1000).toISOString();

function sleptForAnHour(e) {
  fs.writeFileSync(roundFile(e), JSON.stringify({ at: hourAgo(), busy: null, gap: null }));
}

async function settle(e, ms = PATIENCE) {
  const end = Date.now() + ms;
  for (;;) {
    const alive = of(e, 'agent.start').filter((a) => a.pid && !fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', `A${a.no}.result.json`)) && !of(e, 'agent.end').some((x) => x.agent === a.id) && pidAlive(a.pid));
    if (!alive.length) return;
    if (Date.now() > end) throw new Error('agents still running');
    await new Promise((r) => setTimeout(r, 100));
  }
}

function setup(e, check = 'process.exit(0)\n') {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', check)}`]);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'use the script']);
  e.ok(['set', 'attempts', '1', '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

const add = (e, title, area) => e.ok(['add', '--tag', 'feature:work', title, '--c', 'it works', '--area', area, '--words', 'w']);
const flag = (e, name, on = true) => (on ? fs.writeFileSync(path.join(e.base, name), '') : fs.rmSync(path.join(e.base, name), { force: true }));

test('gap: an agent that ended across a gap in the rounds is no attempt, the engine starts it again and says so', withEnv({}, async (e) => {
  setup(e);
  add(e, 'make it', 'a');
  flag(e, 'die');
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  sleptForAnHour(e);
  const t = tick(e);
  assert.match(t, /A1 ended: gap/);
  assert.match(t, /A2 worker w1 started on B1/);
  assert.equal(of(e, 'agent.start')[1].attempt, 1);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.equal(of(e, 'question').length, 0);
  const line = /^the engine made no round from .* to .*: A1 on B1 ended across that gap and counts as no attempt; (the engine starts it again|A2 runs now)$/m;
  assert.match(e.ok(['next']), line);
  assert.match(e.ok(['owner']), line);
  const [hold] = e.json(['board']).board.holds;
  assert.deepEqual([hold.kind, hold.stops], ['gap', false]);
  assert.match(hold.unzonedShort, /^no round from \{since\} to \{to\}$/);
  await settle(e);
}));

function prSetup(e) {
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  setup(e);
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
  const away = path.join(e.base, 'origin.away');
  return { back: () => fs.renameSync(away, origin), cut: () => fs.renameSync(origin, away) };
}

test('remote: an agent that ends while the remote is unreachable is no attempt and starts again when it answers', withEnv({}, async (e) => {
  const remote = prSetup(e);
  add(e, 'make it', 'a');
  flag(e, 'die');
  flag(e, 'cut-the-remote');
  tick(e);
  await settle(e);
  const t = tick(e);
  assert.match(t, /A1 ended: remote/);
  assert.doesNotMatch(t, /started|L\d|Q\d/);
  flag(e, 'die', false);
  flag(e, 'cut-the-remote', false);
  remote.back();
  e.ok(['set', 'remote.pause', '0', '--words', 'try at once']);
  assert.match(tick(e), /A2 worker w1 started on B1/);
  assert.equal(of(e, 'agent.start')[1].attempt, 1);
  await settle(e);
}));
