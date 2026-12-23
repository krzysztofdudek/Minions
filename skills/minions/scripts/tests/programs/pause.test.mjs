import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, until, git, script, waitForGo } from '../board.mjs';
import { pidAlive } from '../../lib/util.mjs';
import { HEAD, WORKER } from '../engine-kit.mjs';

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
  ${waitForGo('go')}  m('report', label, '--done', 'all', '--note', 'went on');
}
`;

function setup(e, worker = WORKER) {
  e.board('the goal', ['--local', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', worker)} {prompt}`, '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

const agents = (e) => e.json(['list', 'agents']).agents;
const pidOf = (e, label) => Number(e.ok(['show', label]).match(/ · pid (\d+)/)[1]);

test('stop --hard: the owner stops the board at once, its running agent stops with its work kept and no attempt used; after a restart and a start the batch goes on in the same checkout and its new agent is told where the last one stopped', withEnv({}, async (e) => {
  setup(e, PAUSABLE);
  e.card('long work', 'works', ['--tag', 'feature:work', '--area', 'a']);
  assert.match(e.round(), /A1 worker w1 started on B1/);
  const working = path.join(e.base, 'working-B1');
  await until('the worker has done its first part', () => fs.existsSync(working));
  const wt = fs.readFileSync(working, 'utf8');
  const pid = pidOf(e, 'A1');

  const refused = e.run(['stop', '--hard', '--by', 'agentA']);
  assert.notEqual(refused.code, 0, 'a stop is the console\'s');
  const out = e.ok(['stop', '--hard', '--words', 'stop them, I restart the Mac']);
  assert.match(out, /^board stopped: stopped A1 \(worker on B1, in .+\); nothing starts until .*start/m);
  assert.match(out, /their checkouts and work stay as they are, and the stop uses up no attempt/);
  await until('the agent is stopped', () => !pidAlive(pid), 20000);
  if (e.thing('A1').state === 'running') e.round();
  assert.equal(e.thing('A1').state, 'paused');
  assert.ok(fs.existsSync(path.join(wt, 'half.txt')), 'the uncommitted work stays in the checkout');
  assert.match(git(wt, 'log', '-1', '--format=%s'), /the first part/);

  e.round();
  assert.equal(agents(e).length, 1, 'nothing starts while the board is stopped');
  assert.match(e.state().board.stop.text, /^the board is stopped: nothing starts until .* start lets its agents go on$/);

  // a restart of the machine: no process of the board is left, and what the system keeps only in memory or in its temporary folder is gone
  const local = path.join(e.dir, '.minions', 'local', 'agents');
  for (const f of fs.readdirSync(local)) if (/\.(pid|json)$/.test(f)) fs.rmSync(path.join(local, f), { force: true });
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'engine.lock'), { recursive: true, force: true });
  const fresh = path.join(e.base, 'tmp-after-restart');
  fs.mkdirSync(fresh);
  const env = { TMPDIR: fresh, TMP: fresh, TEMP: fresh };
  e.round();
  assert.equal(agents(e).length, 1, 'the stop holds after the restart');

  assert.match(e.ok(['start', '--words', 'go on'], { env }), /^board started: B1 goes on where its agent stopped, with a new agent$/m);
  assert.match(e.round({ env }), /A2 worker w1 started on B1/);
  assert.equal(e.state().columns.doing[0].attempt, 1, 'the paused run used up no attempt');
  const again = path.join(e.base, 'again-B1.json');
  await until('the new agent has read its brief', () => fs.existsSync(again));
  const seen = JSON.parse(fs.readFileSync(again, 'utf8'));
  assert.equal(fs.realpathSync(seen.cwd), fs.realpathSync(wt), 'the batch goes on in the same checkout');
  assert.equal(seen.half, true, 'with the uncommitted work of the paused agent in it');
  assert.match(seen.brief, /## Where the previous worker stopped/);
  assert.match(seen.brief, /A1 worked on this batch until the board was paused/);
  assert.match(seen.brief, /Its last commit here: [0-9a-f]+ the first part/);
  assert.match(seen.brief, /Uncommitted changes it left: half\.txt/);
  const second = pidOf(e, 'A2');
  fs.writeFileSync(path.join(wt, 'go'), '');
  await until('the new agent has ended', () => !pidAlive(second));
}));

test('start: starting a board that is not stopped says so, a second stop stops nothing new, and pause and resume are unknown commands that name stop --hard and start', withEnv({}, (e) => {
  setup(e);
  for (const [gone, now] of [['pause', 'stop --hard'], ['resume', 'start']]) {
    const r = e.run([gone, '--words', 'w']);
    assert.equal(r.code, 2, r.all);
    assert.match(r.err, new RegExp(`^minions: unknown command ${gone}\\ntry: \\S+ ${now}\\n`));
  }
  assert.match(e.ok(['start', '--words', 'go']), /^the board is not stopped$/m);
  assert.match(e.ok(['stop', '--hard', '--words', 'stop']), /^board stopped: no agent of this machine was at work/m);
  assert.match(e.ok(['stop', '--hard', '--words', 'stop']), /^board stopped \(it was already\)/m);
  assert.equal(e.state().record.filter((x) => x.do === 'pause' && x.on !== false && !x.soft).length, 1);
  assert.match(e.ok(['start', '--words', 'go']), /^board started$/m);
  assert.doesNotMatch(e.state().board.stop?.text ?? '', /stopped/);
}));
