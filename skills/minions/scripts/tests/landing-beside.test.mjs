import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, commitFile, wtOf, git, until, waitForGo, SCRIPT, PATIENCE } from './helpers.mjs';
import { of, settle, runner } from './engine-kit.mjs';

const IDLE = 'process.exit(0)\n';

function startEngine(e) {
  const child = spawn(process.execPath, [SCRIPT, '_engine', '--root', e.dir], { cwd: e.dir, env: e.env() });
  let said = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (said += d));
  const closed = new Promise((r) => child.once('close', r));
  return {
    said: () => said,
    async stop() {
      child.kill('SIGTERM');
      await closed;
    },
  };
}

// each run of the check leaves its start and its end in the log and waits for the test's go
function heldCheck(e) {
  const log = path.join(e.base, 'checks.log');
  const go = path.join(e.base, 'go');
  fs.writeFileSync(log, '');
  script(e, 'check.mjs', `import fs from 'node:fs';
fs.appendFileSync(${JSON.stringify(log)}, 'start\\n');
for (const end = Date.now() + ${PATIENCE}; !fs.existsSync(${JSON.stringify(go)}) && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
fs.appendFileSync(${JSON.stringify(log)}, 'end\\n');
`);
  return { lines: () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean), go: () => fs.writeFileSync(go, '') };
}

const landingSteps = (e) => JSON.stringify(e.events().filter((x) => (x.do === 'run' && x.where === 'landing') || x.do === 'batch.land'));

function board(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', IDLE)}`]);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', waitForGo(path.join(e.base, 'go'))), '--words', 'a worker that takes its time']);
  e.ok(['set', 'land.auto', 'false', '--words', 'wait']);
  e.ok(['set', 'wip', '9', '--words', 'nine']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

function reported(e, no, area) {
  e.ok(['add', '--tag', 'feature:work', `card ${no}`, '--c', '[run] green', '--area', area, '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, `${area}.txt`, `${area}\n`, `${no}: ${area}`);
  return () => e.ok(['report', `B${no}`, '--done', 'all', '--note', `see ${area}.txt`], { cwd: wt });
}

// a batch dispatched by hand is the engine's only once it is taken over with the engine on
function stuck(e, no, cwd) {
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['takeover', `B${no}`, '--worker', `t${no}`, '--why', 'the engine carries it']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `B${no}.json`), JSON.stringify({ cards: { [no]: { state: 'stuck', note: 'which colour, blue or red?' } } }));
  e.ok(['report', `B${no}`], { cwd });
}

test('engine: while a landing is checked it starts a ready card, the worker of an answered batch and a lead; the landing keeps its proofs, and the next one waits for it', withEnv({}, async (e) => {
  board(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', waitForGo(path.join(e.base, 'go'))), '--words', 'a lead that takes its time']);
  reported(e, 1, 'a')();
  const reportSecond = reported(e, 2, 'b');
  e.ok(['add', '--tag', 'feature:work', 'card 3', '--c', 'it works', '--area', 'c', '--words', 'w']);
  stuck(e, 3, wtOf(e.ok(['dispatch', '3'])));
  const check = heldCheck(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'land']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const engine = startEngine(e);
  const startedOn = (role, ref) => of(e, 'agent.start').some((a) => a.role === role && (!ref || a.ref === ref));
  const batch = (no) => of(e, 'batch.open').find((x) => x.no === no)?.id;
  const during = (what, cond) => until(() => `${what} while B1 is checked; the check wrote ${JSON.stringify(check.lines())}. The engine said:\n${engine.said()}\nthe landing steps: ${landingSteps(e)}`, cond);
  try {
    await during('the check runs', () => check.lines().length === 1);
    await during('a lead starts on the question of B3', () => startedOn('lead'));
    assert.ok(!startedOn('worker', batch(3)), 'B3 waits for its answer');
    e.ok(['answer', 'Q1', 'blue', '--words', 'blue']);
    await during('the worker of B3 starts', () => startedOn('worker', batch(3)));
    e.ok(['add', '--tag', 'feature:work', 'card 4', '--c', 'it works', '--area', 'd', '--words', 'w']);
    await during('card 4 starts', () => batch(4) && startedOn('worker', batch(4)));
    reportSecond();
    e.ok(['add', '--tag', 'feature:work', 'card 5', '--c', 'it works', '--area', 'e', '--words', 'w']);
    await during('a round after the report of B2 starts card 5', () => batch(5) && startedOn('worker', batch(5)));

    assert.deepEqual(check.lines(), ['start'], 'one landing at a time');
    assert.deepEqual(of(e, 'batch.land'), []);
    check.go();
    await until(() => `B1 and B2 land; the check wrote ${JSON.stringify(check.lines())}. The engine said:\n${engine.said()}\nthe landing steps: ${landingSteps(e)}`, () => of(e, 'batch.land').length === 2);
  } finally {
    check.go();
    await engine.stop();
    await settle(e);
  }
  assert.deepEqual(of(e, 'batch.land').map((x) => x.batch), [batch(1), batch(2)]);
  assert.deepEqual(check.lines(), ['start', 'end', 'start', 'end']);
  for (const l of of(e, 'batch.land')) {
    const run = of(e, 'run').find((r) => r.batch === l.batch && r.where === 'landing');
    assert.equal(run.exit, 0);
    assert.equal(run.commit, l.commit, 'the commit that landed is the one that was checked');
  }
  assert.equal(git(e.dir, 'show', 'HEAD:a.txt').trim(), 'a');
  assert.equal(git(e.dir, 'show', 'HEAD:b.txt').trim(), 'b');
}));

test('engine: a reported batch that waits behind a landing being checked raises no lead for its wait', withEnv({}, async (e) => {
  board(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'idle.mjs', IDLE), '--words', 'an idle lead']);
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  reported(e, 1, 'a')();
  const check = heldCheck(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'land']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const engine = startEngine(e);
  try {
    await until(() => `the check runs; the check wrote ${JSON.stringify(check.lines())}. The engine said:\n${engine.said()}\nthe landing steps: ${landingSteps(e)}`, () => check.lines().length === 1);
    e.ok(['add', '--tag', 'feature:work', 'card 2', '--c', 'it works', '--area', 'b', '--words', 'w']);
    await until(() => `card 2 starts; the check wrote ${JSON.stringify(check.lines())}. The engine said:\n${engine.said()}\nthe landing steps: ${landingSteps(e)}`, () => of(e, 'agent.start').length > 0);
    assert.deepEqual(of(e, 'lead.open').filter((l) => l.situation === 'wait'), []);
  } finally {
    check.go();
    await engine.stop();
    await settle(e);
  }
}));

test('engine: while a landing is checked no worker starts on a batch worked in the target\'s own checkout', withEnv({}, async (e) => {
  board(e);
  reported(e, 1, 'a')();
  e.ok(['add', '--tag', 'feature:work', 'card 2', '--c', 'it works', '--area', 'b', '--words', 'w']);
  e.ok(['dispatch', '2', '--here']);
  stuck(e, 2, e.dir);
  e.ok(['answer', 'Q1', 'blue', '--words', 'blue']);
  e.ok(['add', '--tag', 'feature:work', 'card 3', '--c', 'it works', '--area', 'c', '--words', 'w']);
  const check = heldCheck(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'land']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const engine = startEngine(e);
  const refs = () => of(e, 'agent.start').map((a) => a.ref);
  const batch = (no) => of(e, 'batch.open').find((x) => x.no === no)?.id;
  const state = (no) => `${batch(no) ? 'open' : 'not open'}, its worker ${refs().includes(batch(no)) ? 'started' : 'did not start'}`;
  const told = (what) => () => `${what}. B2: ${state(2)}. B3: ${state(3)}. The check wrote ${JSON.stringify(check.lines())}. The record ends with ${JSON.stringify(e.events().slice(-12))}. The landing steps: ${landingSteps(e)}. The engine said:\n${engine.said() || 'nothing'}`;
  try {
    await until(told('card 3 starts'), () => batch(3) && refs().includes(batch(3)));
    await until(told('the check runs'), () => check.lines().length === 1);
    assert.ok(!refs().includes(batch(2)));
    check.go();
    await until(told('the worker of B2 starts'), () => refs().includes(batch(2)));
  } finally {
    check.go();
    await engine.stop();
    await settle(e);
  }
}));
