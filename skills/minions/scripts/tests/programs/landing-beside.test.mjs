import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, commitFile, wtOf, git, until, waitForGo, SCRIPT, PATIENCE } from '../board.mjs';
import { settle, runner } from '../engine-kit.mjs';
import { card, agents } from '../engine-tree-kit.mjs';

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

const numbers = (e) => e.json(['list', 'batches']).batches.map((x) => Number(x.label.slice(1))).sort((a, b) => a - b);
const lands = (e) => numbers(e).map((no) => ({ batch: `B${no}`, ...e.json(['show', `B${no}`]).landed })).filter((x) => x.commit).sort((a, b) => a.n - b.n);
const landingRuns = (e) => e.json(['list', 'runs']).runs.map((r) => ({ ...r, said: e.ok(['show', r.label]) })).filter((r) => /^where landing\b/m.test(r.said));
const startedOn = (e, role, ref) => agents(e).some((a) => a.role === role && (!ref || a.on === ref));
const batch = (e, no) => numbers(e).includes(no) && `B${no}`;
const feed = (e) => e.state().record.slice().reverse();
const landingSteps = (e) => JSON.stringify(e.state().said);

function board(e) {
  e.board('the goal', e.passing(script(e, 'check.mjs', IDLE)));
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', waitForGo(path.join(e.base, 'go'))), '--words', 'a worker that takes its time']);
  e.ok(['set', 'land.auto', 'false', '--words', 'wait']);
  e.ok(['set', 'wip', '9', '--words', 'nine']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

function reported(e, no, area) {
  const made = card(e, `card ${no}`, '[run] green', ['--area', area]);
  const wt = wtOf(e.ok(['dispatch', String(made)]));
  commitFile(wt, `${area}.txt`, `${area}\n`, `${no}: ${area}`);
  return () => e.ok(['report', `B${no}`, '--done', 'all', '--note', `see ${area}.txt`], { cwd: wt });
}

// a batch dispatched by hand is the engine's only once it is taken over with the engine on
function stuck(e, no, filed, cwd) {
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['takeover', `B${no}`, '--worker', `t${no}`, '--why', 'the engine carries it']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `B${no}.json`), JSON.stringify({ cards: { [filed]: { state: 'stuck', note: 'which colour, blue or red?' } } }));
  e.ok(['report', `B${no}`], { cwd });
}

test('engine: while a landing is checked it starts a ready card and the worker of an answered batch; the landing keeps its proofs, and the next one waits for it', withEnv({}, async (e) => {
  board(e);
  reported(e, 1, 'a')();
  const reportSecond = reported(e, 2, 'b');
  const third = card(e, 'card 3', 'it works', ['--area', 'c']);
  stuck(e, 3, third, wtOf(e.ok(['dispatch', String(third)])));
  const check = heldCheck(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'land']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const engine = startEngine(e);
  const during = (what, cond) => until(() => `${what} while B1 is checked; the check wrote ${JSON.stringify(check.lines())}. The engine said:\n${engine.said()}\nthe landing steps: ${landingSteps(e)}`, cond);
  try {
    await during('the check runs', () => check.lines().length === 1);
    assert.ok(!startedOn(e, 'worker', batch(e, 3)), 'B3 waits for its answer');
    assert.ok(!startedOn(e, 'lead'), 'no agent is raised on the question of B3');
    e.ok(['answer', 'Q1', 'blue', '--read', 'rule', '--words', 'blue']);
    await during('the worker of B3 starts', () => startedOn(e, 'worker', batch(e, 3)));
    card(e, 'card 4', 'it works', ['--area', 'd']);
    await during('card 4 starts', () => batch(e, 4) && startedOn(e, 'worker', batch(e, 4)));
    reportSecond();
    card(e, 'card 5', 'it works', ['--area', 'e']);
    await during('a round after the report of B2 starts card 5', () => batch(e, 5) && startedOn(e, 'worker', batch(e, 5)));

    assert.deepEqual(check.lines(), ['start'], 'one landing at a time');
    assert.deepEqual(lands(e), []);
    check.go();
    await until(() => `B1 and B2 land; the check wrote ${JSON.stringify(check.lines())}. The engine said:\n${engine.said()}\nthe landing steps: ${landingSteps(e)}`, () => lands(e).length === 2);
  } finally {
    check.go();
    await engine.stop();
    await settle(e);
  }
  assert.deepEqual(lands(e).map((x) => x.batch), ['B1', 'B2']);
  assert.deepEqual(check.lines(), ['start', 'end', 'start', 'end']);
  for (const l of lands(e)) {
    const run = landingRuns(e).find((r) => r.said.includes(`where landing (${l.batch}) `));
    assert.equal(run.exit, 0);
    assert.equal(run.commit, l.commit, 'the commit that landed is the one that was checked');
  }
  assert.equal(git(e.dir, 'show', 'HEAD:a.txt').trim(), 'a');
  assert.equal(git(e.dir, 'show', 'HEAD:b.txt').trim(), 'b');
}));

test('engine: a reported batch that waits behind a landing being checked raises no lead for its wait', withEnv({}, async (e) => {
  board(e);
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  reported(e, 1, 'a')();
  const check = heldCheck(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'land']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const engine = startEngine(e);
  try {
    await until(() => `the check runs; the check wrote ${JSON.stringify(check.lines())}. The engine said:\n${engine.said()}\nthe landing steps: ${landingSteps(e)}`, () => check.lines().length === 1);
    card(e, 'card 2', 'it works', ['--area', 'b']);
    await until(() => `card 2 starts; the check wrote ${JSON.stringify(check.lines())}. The engine said:\n${engine.said()}\nthe landing steps: ${landingSteps(e)}`, () => agents(e).length > 0);
    assert.deepEqual(e.state().matters.filter((x) => x.kind === 'wait'), []);
  } finally {
    check.go();
    await engine.stop();
    await settle(e);
  }
}));

test('engine: while a landing is checked no worker starts on a batch worked in the target\'s own checkout', withEnv({}, async (e) => {
  board(e);
  reported(e, 1, 'a')();
  const second = card(e, 'card 2', 'it works', ['--area', 'b']);
  e.ok(['dispatch', String(second), '--here']);
  stuck(e, 2, second, e.dir);
  e.ok(['answer', 'Q1', 'blue', '--read', 'rule', '--words', 'blue']);
  card(e, 'card 3', 'it works', ['--area', 'c']);
  const check = heldCheck(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'land']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const engine = startEngine(e);
  const state = (no) => `${batch(e, no) ? 'open' : 'not open'}, its worker ${startedOn(e, 'worker', `B${no}`) ? 'started' : 'did not start'}`;
  const told = (what) => () => `${what}. B2: ${state(2)}. B3: ${state(3)}. The check wrote ${JSON.stringify(check.lines())}. The record ends with ${JSON.stringify(feed(e).slice(0, 12))}. The landing steps: ${landingSteps(e)}. The engine said:\n${engine.said() || 'nothing'}`;
  try {
    await until(told('card 3 starts'), () => batch(e, 3) && startedOn(e, 'worker', 'B3'));
    await until(told('the check runs'), () => check.lines().length === 1);
    assert.ok(!startedOn(e, 'worker', 'B2'));
    check.go();
    await until(told('the worker of B2 starts'), () => startedOn(e, 'worker', 'B2'));
  } finally {
    check.go();
    await engine.stop();
    await settle(e);
  }
}));
