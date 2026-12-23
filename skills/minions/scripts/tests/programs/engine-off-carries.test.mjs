import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, wtOf, explainFailure } from '../board.mjs';
import { makeDriver } from '../../lib/hub.mjs';
import { engineDriver } from '../../lib/engine.mjs';
import { followCi, pushesHere } from '../../lib/pushes.mjs';
import { dirLock } from '../../lib/util.mjs';
import { libCtx } from '../engine-kit.mjs';
import { setup } from '../engine-tree-kit.mjs';
import { fakeCi, bareRemote } from '../push-kit.mjs';
import { until } from '../hub-drive-kit.mjs';

const short = (sha) => sha.slice(0, 7);
const tip = (e) => git(e.dir, 'rev-parse', 'HEAD');
const of = (e, kind) => e.state().record.filter((x) => x.do === kind);
const WHOLE = 'the whole suite';

// a board led by hand: the engine is off, the target is pushed to next, and the check full reads the CI run of next
function board(e) {
  setup(e);
  e.ok(['engine', 'off', '--words', 'I lead by hand']);
  const remote = bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.full.cmd', script(e, 'full.mjs', 'process.exit(0)\n'), '--words', 'the whole suite']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'this check reads the CI result of the push']);
  e.ok(['set', 'checks.full.outcomes', `command ${script(e, 'full names.mjs', `process.stdout.write('passed ${WHOLE}\\n');\n`)}`, '--words', 'the whole suite names its tests']);
  return { ci, next: () => remote.at('next') };
}

function fileCard(e, title, criterion = '[run] it works') {
  const leaf = e.leaf(title, criterion);
  if (criterion.startsWith('[run:full]')) e.ok(['probe', String(leaf), '--test', WHOLE, '--check', 'full', '--criterion', '1']);
  return e.ok(['add', '--under', `${leaf}.1`, '--tag', 'feature:work', '--area', `area-${title.split(' ').pop()}`, '--words', 'w']).match(/^(\d+) /m)[1];
}

function handOut(e, title, criterion) {
  const no = fileCard(e, title, criterion);
  const out = e.ok(['dispatch', no]);
  const wt = wtOf(out);
  commitFile(wt, `work-${no}.txt`, 'x\n', `work of ${title}`);
  return { no, batch: out.match(/\bB\d+\b/)[0], wt };
}

function landByHand(e, title, criterion) {
  const x = handOut(e, title, criterion);
  e.ok(['report', x.batch, '--done', 'all'], { cwd: x.wt });
  assert.equal(of(e, 'batch.land').length > 0, true, 'the report lands the batch');
  return x;
}

// the hub's driver, looking at the board again and again as the hub does, with no minute between two passes
function hubDriver(e, env) {
  const said = [];
  const driver = makeDriver({ env: e.env(env), log: (l) => said.push(l), carryEvery: 0 });
  driver.begin('http://127.0.0.1:1/');
  return {
    said,
    driver: () => engineDriver(e.dir),
    until: (what, cond) => until(() => `${what}; the hub said:\n${said.join('\n')}`, () => {
      driver.pass([e.dir]);
      return cond();
    }),
    pause: () => driver.pause(),
    close: () => driver.close(),
  };
}

test('engine off: a landing is pushed to the CI branch once the CI run of the push before it has ended, and the finished run is read into the full check, with no command of the lead', withEnv({}, explainFailure(async (e) => {
  const { ci, next } = board(e);
  const hub = hubDriver(e, ci.env);
  try {
    const { no } = landByHand(e, 'make one', '[run:full] the whole suite is green');
    const one = tip(e);
    ci.going(one, 11);
    await hub.until('the first landing reaches next', () => next() === one);
    assert.equal(e.json(['show', no]).column, 'checking', 'the card waits for the run of the full check');

    landByHand(e, 'make two');
    const two = tip(e);
    ci.going(two, 12);
    assert.notEqual(two, one);
    await hub.until('a pass sees that the second landing waits', () => hub.said.some((l) => l.includes(`at ${short(two)} waits for the CI run of ${short(one)}`)));
    const asked = ci.calls();
    await hub.until('more passes ask the CI', () => ci.calls() >= asked + 4);
    assert.equal(next(), one, 'nothing is pushed while the run of the first push goes');
    assert.equal(hub.said.filter((l) => l.includes(`at ${short(two)} waits for the CI run`)).length, 1, 'the wait is said once, over all passes');

    ci.run(one, 11, 'success', [{ name: 'test', conclusion: 'success' }]);
    await hub.until('the second landing reaches next', () => next() === two);
    assert.deepEqual(of(e, 'ci').map((c) => [c.commit, c.state]), [[one, 'green']]);
    const runs = of(e, 'run').filter((r) => r.check === 'full');
    assert.deepEqual(runs.map((r) => r.commit), [one], 'the full check read the finished run, once');
    assert.equal(e.json(['show', no]).column, 'done', 'the full check closes the card');

    ci.run(two, 12, 'success', [{ name: 'test', conclusion: 'success' }]);
    await hub.until('the run of the second push is read too', () => of(e, 'run').some((r) => r.check === 'full' && r.commit === two));
    assert.equal(hub.driver(), null, 'no engine ran for it');
  } finally {
    await hub.close();
  }
})));

test('engine off: the tool starts no batch, review or agent by itself while it pushes landed work and reads its CI run', withEnv({}, explainFailure(async (e) => {
  const { ci, next } = board(e);
  fileCard(e, 'ready work');
  landByHand(e, 'make one');
  e.ok(['set', 'review.standard', 'before', '--words', 'a review before each landing']);
  const waits = handOut(e, 'make two');
  e.ok(['report', waits.batch, '--done', 'all'], { cwd: waits.wt });
  const one = tip(e);
  ci.run(one, 11, 'success', [{ name: 'test', conclusion: 'success' }]);
  const before = e.state().record.length;
  const hub = hubDriver(e, ci.env);
  try {
    await hub.until('the landing is pushed, its run read and the full check run', () => next() === one && of(e, 'run').some((r) => r.check === 'full' && r.exit === 0));
  } finally {
    await hub.close();
  }
  const by = e.state().record.slice(before).map((x) => x.do);
  assert.deepEqual([...new Set(by)].sort(), ['ci', 'push', 'run'], 'the push, the CI result and the check that reads it are all that was recorded');
  assert.equal(of(e, 'agent.start').length, 0);
  assert.equal(of(e, 'review').length, 0);
  assert.equal(hub.driver(), null);
})));

test('engine off: an engine process of the board carries the push and the CI run in its rounds, and a stopped board carries nothing', withEnv({}, async (e) => {
  const { ci, next } = board(e);
  landByHand(e, 'make one');
  const one = tip(e);
  e.ok(['stop', '--words', 'stop everything']);
  assert.doesNotMatch(e.ok(['_engine', '--once'], { env: ci.env }), /pushed/);
  e.ok(['_engine', '--carry'], { env: ci.env });
  assert.equal(next(), null, 'a stopped board pushes nothing');
  e.ok(['start', '--words', 'go on']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`at ${short(one)} pushed to origin/next`));
  ci.run(one, 11, 'success', [{ name: 'test', conclusion: 'success' }]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${short(one)} on origin/next is green`));
}));

test('engine off: what lands is pushed also while the hub waits to start again on new code', withEnv({}, explainFailure(async (e) => {
  const { ci, next } = board(e);
  const hub = hubDriver(e, ci.env);
  hub.pause();
  try {
    landByHand(e, 'make one');
    await hub.until('the landing reaches next', () => next() === tip(e));
  } finally {
    await hub.close();
  }
})));

test('engine off: a pass says by its exit whether a later one may find more to do, and a push that failed is tried again only after its pause', withEnv({}, async (e) => {
  const { ci, next } = board(e);
  landByHand(e, 'make one');
  const one = tip(e);
  const pass = () => e.run(['_engine', '--carry'], { env: ci.env });
  const url = git(e.dir, 'remote', 'get-url', 'origin');
  git(e.dir, 'remote', 'set-url', 'origin', path.join(e.base, 'gone.git'));
  assert.match(pass().all, /not pushed to origin\/next/);
  git(e.dir, 'remote', 'set-url', 'origin', url);
  assert.equal(pass().code, 3);
  assert.equal(next(), null, 'the pause of remote.pause minutes holds over the passes');
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'push-tries.json'));
  ci.going(one, 11);
  assert.equal(pass().code, 3, 'the CI run still goes');
  assert.equal(next(), one);
  ci.run(one, 11, 'success', [{ name: 'test', conclusion: 'success' }]);
  assert.equal(pass().code, 0, 'nothing is left to wait for');
}));

test('engine off: the CI is read by one process at a time, and one whose board is older than the last answer reads the record again', withEnv({}, async (e) => {
  const { ci } = board(e);
  e.ok(['set', 'checks.full.ci', 'false', '--words', 'no check reads the CI']);
  landByHand(e, 'make one');
  const one = tip(e);
  e.run(['_engine', '--carry'], { env: ci.env });
  ci.red(one, 11, ['test'], []);
  const late = libCtx(e);
  late.board();
  const release = dirLock(path.join(e.dir, '.minions', 'local', 'ci.lock'));
  assert.doesNotMatch(e.ok(['next'], { env: ci.env }), /CI of/, 'another process reads the CI now');
  release();
  assert.match(e.ok(['next'], { env: ci.env }), new RegExp(`CI of ${short(one)} on origin/next is red: filed card`));
  assert.equal(followCi(late, null), null);
  assert.equal(of(e, 'ci').length, 1);
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1);
}));

test('engine off: on a shared board the machine that recorded the newest landing or push carries it, and no other clone pushes an older tip', withEnv({}, (e) => {
  board(e);
  landByHand(e, 'make one');
  const ctx = libCtx(e);
  const b = ctx.board();
  assert.equal(pushesHere(ctx, null), true);
  Object.defineProperty(b, 'mode', { value: 'shared' });
  assert.equal(pushesHere(ctx, null), true, 'this machine recorded the landing');
  const landing = e.state().record.findLast((x) => x.do === 'batch.land');
  const [mine] = landing.id.split('.');
  b.apply({ ...landing, do: 'push', state: 'pushed', remote: 'origin', branch: 'next', n: b.n + 1, id: `${mine === 'aaaaaaaa' ? 'bbbbbbbb' : 'aaaaaaaa'}.1` });
  assert.equal(pushesHere(ctx, null), false, 'another machine pushed since');
}));
