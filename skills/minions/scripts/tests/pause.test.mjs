import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, until, git } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';
import { HEAD, setup, tick, of, settle } from './engine-kit.mjs';

// the first run commits a part, leaves a second part uncommitted and works on; the run after it reads its brief and finishes
const PAUSABLE = `${HEAD}const base = path.join(process.env.MINIONS_ROOT, '..');
const mark = path.join(base, 'ran-' + label);
if (!fs.existsSync(mark)) {
  fs.writeFileSync(mark, '');
  fs.writeFileSync('first.txt', 'first\\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'the first part');
  fs.writeFileSync('half.txt', 'half done\\n');
  fs.writeFileSync(path.join(base, 'working-' + label), process.cwd());
  await new Promise((r) => setTimeout(r, 600000));
} else {
  const brief = m('brief', label).stdout;
  fs.writeFileSync(path.join(base, 'again-' + label + '.json'), JSON.stringify({ cwd: process.cwd(), brief, half: fs.existsSync('half.txt') }));
  git('add', '-A');
  git('commit', '-q', '-m', 'the second part');
  m('report', label, '--done', 'all', '--note', 'went on');
}
`;

const ended = (e, a) => of(e, 'agent.end').find((x) => x.agent === a.id);

test('pause: the owner pauses the board, its running agent stops with its work kept and no attempt used; after a restart and a resume the batch goes on in the same checkout and its new agent is told where the last one stopped', withEnv({}, async (e) => {
  setup(e, { worker: PAUSABLE });
  e.ok(['add', '--tag', 'feature:work', 'long work', '--c', 'works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const working = path.join(e.base, 'working-B1');
  await until('the worker has done its first part', () => fs.existsSync(working));
  const wt = fs.readFileSync(working, 'utf8');
  const a1 = of(e, 'agent.start')[0];

  const refused = e.run(['pause', '--by', 'agentA']);
  assert.notEqual(refused.code, 0, 'a pause is the console\'s');
  const out = e.ok(['pause', '--words', 'pause them, I restart the Mac']);
  assert.match(out, /^board stopped: stopped A1 \(worker on B1, in .+\); nothing starts until .*start/m);
  assert.match(out, /their checkouts and work stay as they are, and the stop uses up no attempt/);
  await until('the agent is stopped', () => !pidAlive(a1.pid), 20000);
  if (!ended(e, a1)) tick(e);
  assert.equal(ended(e, a1).state, 'paused');
  assert.ok(fs.existsSync(path.join(wt, 'half.txt')), 'the uncommitted work stays in the checkout');
  assert.match(git(wt, 'log', '-1', '--format=%s'), /the first part/);

  tick(e);
  assert.equal(of(e, 'agent.start').length, 1, 'nothing starts while the board is paused');
  assert.match(e.json(['board']).board.engine.why, /^the board is stopped: nothing starts until .* start lets its agents go on$/);

  // a restart of the machine: no process of the board is left, and what the system keeps only in memory or in its temporary folder is gone
  const agents = path.join(e.dir, '.minions', 'local', 'agents');
  for (const f of fs.readdirSync(agents)) if (/\.(pid|json)$/.test(f)) fs.rmSync(path.join(agents, f), { force: true });
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'engine.lock'), { recursive: true, force: true });
  const fresh = path.join(e.base, 'tmp-after-restart');
  fs.mkdirSync(fresh);
  const env = { TMPDIR: fresh, TMP: fresh, TEMP: fresh };
  tick(e);
  assert.equal(of(e, 'agent.start').length, 1, 'the pause holds after the restart');

  assert.match(e.ok(['resume', '--words', 'go on'], { env }), /^board started: B1 goes on where its agent stopped, with a new agent$/m);
  assert.match(e.ok(['_engine', '--once'], { env }), /A2 worker w1 started on B1/);
  const a2 = of(e, 'agent.start')[1];
  assert.equal(a2.attempt, 1, 'the paused run used up no attempt');
  const again = path.join(e.base, 'again-B1.json');
  await until('the new agent has read its brief', () => fs.existsSync(again));
  const seen = JSON.parse(fs.readFileSync(again, 'utf8'));
  assert.equal(fs.realpathSync(seen.cwd), fs.realpathSync(wt), 'the batch goes on in the same checkout');
  assert.equal(seen.half, true, 'with the uncommitted work of the paused agent in it');
  assert.match(seen.brief, /## Where the previous worker stopped/);
  assert.match(seen.brief, /A1 worked on this batch until the board was paused/);
  assert.match(seen.brief, /Its last commit here: [0-9a-f]+ the first part/);
  assert.match(seen.brief, /Uncommitted changes it left: half\.txt/);
  await settle(e);
}));

test('pause: resuming a board that is not paused says so, and a second pause stops nothing new', withEnv({}, (e) => {
  setup(e);
  assert.match(e.ok(['resume', '--words', 'go']), /^the board is not stopped$/m);
  assert.match(e.ok(['pause', '--words', 'stop']), /^board stopped: no agent of this machine was at work/m);
  assert.match(e.ok(['pause', '--words', 'stop']), /^board stopped \(it was already\)/m);
  assert.equal(of(e, 'pause').length, 1);
  assert.match(e.ok(['resume', '--words', 'go']), /^board started$/m);
  assert.doesNotMatch(e.json(['board']).board.engine.why ?? '', /stopped/);
}));
