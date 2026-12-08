import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, commitFile, wtOf, git, until, waitForGo, SCRIPT, PATIENCE, explainFailure } from './helpers.mjs';
import { of, settle, runner } from './engine-kit.mjs';

const IDLE = 'process.exit(0)\n';

// red until go.txt is on the target's tip, and holds its sweep open once go2.txt is there, until the test writes the release file
const HOLD_SWEEP = `import fs from 'node:fs';
const [release, started] = process.argv.slice(2);
if (!fs.existsSync('go.txt')) process.exit(1);
if (!fs.existsSync('go2.txt') || fs.existsSync(release)) process.exit(0);
fs.writeFileSync(started, 'started');
for (let i = 0; i < 600 && !fs.existsSync(release); i++) await new Promise((r) => setTimeout(r, 100));
process.exit(fs.existsSync(release) ? 0 : 1);
`;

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

test('engine: a standing probe sweep runs beside the rounds, so a batch reported while it runs lands at once', withEnv({}, explainFailure(async (e) => {
  board(e);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'hold.mjs'), HOLD_SWEEP);
  const release = path.join(e.base, 'release');
  const started = path.join(e.base, 'started');
  const reportGo = reported(e, 1, 'go');
  e.ok(['probe', '1', `node {probes}/x/hold.mjs "${release}" "${started}"`]);
  const reportGo2 = reported(e, 2, 'go2');
  const reportThree = reported(e, 3, 'three');
  reportGo();
  e.ok(['set', 'land.auto', 'true', '--words', 'land']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const engine = startEngine(e);
  const batch = (no) => of(e, 'batch.open').find((x) => x.no === no)?.id;
  const landed = (no) => of(e, 'batch.land').some((x) => x.batch === batch(no));
  const during = (what, cond, ms) => until(() => `${what}. The engine said:\n${engine.said()}\nthe record ends with ${JSON.stringify(e.events().slice(-10))}`, cond, ms);
  let sweeps = 0;
  try {
    await during('B1 lands', () => landed(1));
    reportGo2();
    await during('B2 lands', () => landed(2));
    await during('the sweep of B2 holds its probe', () => fs.existsSync(started));
    sweeps = of(e, 'gate').length;
    reportThree();
    await during('B3 lands while the sweep of B2 still runs', () => landed(3), 60000);
    assert.equal(of(e, 'gate').length, sweeps, 'the sweep of B2 has not ended when B3 lands');
  } finally {
    fs.writeFileSync(release, '');
    // the gate is recorded when the sweep ends, and on Windows a stopped engine ends at once: the sweep must end while the engine runs
    try {
      if (fs.existsSync(started)) await during('the sweep of B2 records its gate', () => of(e, 'gate').length > sweeps);
    } finally {
      await engine.stop();
      await settle(e);
    }
  }
  const gate = of(e, 'gate')[sweeps];
  assert.equal(gate.state, 'green');
  assert.equal(gate.runs.length, 1, 'the sweep records the run of its probe');
  assert.equal(of(e, 'run').find((r) => r.id === gate.runs[0])?.exit, 0);
})));

test('engine: a standing probe sweep beside the rounds records its run and files the probe it finds red', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  e.ok(['set', 'land.auto', 'false', '--words', 'wait']);
  e.ok(['set', 'wip', '9', '--words', 'nine']);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'idle.mjs', IDLE), '--words', 'an idle worker']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'keep.mjs'), "import fs from 'node:fs';\nif (!fs.existsSync('go.txt')) process.exit(1);\nprocess.exit(fs.existsSync('break.txt') ? 1 : 0);\n");
  const reportGo = reported(e, 1, 'go');
  e.ok(['probe', '1', 'node {probes}/x/keep.mjs']);
  const reportBreak = reported(e, 2, 'break');
  reportGo();
  e.ok(['set', 'land.auto', 'true', '--words', 'land']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const engine = startEngine(e);
  const during = (what, cond) => until(() => `${what}. The engine said:\n${engine.said()}\nthe record ends with ${JSON.stringify(e.events().slice(-10))}`, cond);
  try {
    await during('the sweep of B1 records its green gate', () => of(e, 'gate').length === 1);
    reportBreak();
    await during('the sweep of B2 records its red gate', () => of(e, 'gate').some((g) => g.state === 'red'));
  } finally {
    await engine.stop();
    await settle(e);
  }
  const red = of(e, 'gate').find((g) => g.state === 'red');
  assert.equal(red.red.length, 1, 'the sweep names the probe it found red');
  assert.equal(red.filed.length, 1, 'the sweep files a card for it');
  assert.equal(of(e, 'run').find((r) => r.id === red.runs[0])?.exit, 1, 'the sweep records the red run');
}));
