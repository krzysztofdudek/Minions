import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, codeOf, commitFile, git, until, midday, explainFailure } from './helpers.mjs';
import { engineCtx, Tick } from '../lib/engine.mjs';
import { Refusal } from '../lib/util.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';
import { watchEvents } from '../lib/watch.mjs';
import { HEAD, WORKER, MARKERS, GO, go, DIES, runner, setup, tick, of, settle, coming, started, LEAD_SEES, stallReview } from './engine-kit.mjs';

test('engine: a review whose reviewer ends as often as attempts allows with no verdict stays with the console when there is no lead runner: the owner is asked nothing; next, owner and health show it stalled', withEnv({}, async (e) => {
  setup(e);
  await stallReview(e);
  const t = tick(e);
  assert.doesNotMatch(t, /L1|Q1/);
  tick(e);
  assert.equal(of(e, 'question').length, 0);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.deepEqual(started(e), ['worker', 'reviewer', 'reviewer']);
  assert.deepEqual(coming(e), [['lead', 'V1', 'whoever leads the board']]);
  const next = e.ok(['next']);
  assert.match(next, /^review open: V1 of B1 · cards 1 · reviewer r1 · stalled: its reviewer ended 2 times without a verdict \(last: failed, A3\)$/m);
  assert.match(next, /^1\. V1 of B1 is stalled: its reviewer ended 2 times .*→ minions review B1$/m);
  assert.match(next, /· stale 1 ·/);
  const owner = e.ok(['owner']);
  assert.match(owner, /^waiting on you: nothing$/m);
  assert.match(owner, /^- V1 of B1 · cards 1 · reviewer r1 · stalled: /m);
  const h = e.json(['health']).stalled;
  assert.deepEqual([h.value, h.level, h.detail], [1, 'warn', 'V1']);
  const view = e.json(['board']);
  assert.equal(view.board.engine.waitsOnOwner, 0);
  assert.deepEqual(view.waiting, []);
  assert.deepEqual(view.settle.map((x) => [x.kind, x.cards, x.lead, x.console]), [['stalled', [1], null, true]]);
  assert.equal(view.titles['1'], view.columns.doing[0].cards[0].title);
  assert.deepEqual(view.agents.map((a) => a.cards), view.agents.map(() => [1]));
  assert.deepEqual(view.agents.map((a) => [a.role, a.name]).slice(0, 2), [['worker', 'w1'], ['reviewer', 'r1']]);
  assert.equal(view.roles.w1, 'worker');
  assert.ok(view.feed.some((f) => /^worker A1 started on B1$/.test(f.text) && f.cards[0] === 1));
  e.ok(['set', 'attempts', '3', '--words', 'one more try']);
  assert.match(tick(e), /A4 reviewer r1 started on V1/);
}));

test('engine: a review whose reviewer never hands in a verdict opens a lead call that a lead runner takes; once its leads are used up it waits for whoever leads the board, and the owner is not asked', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_SEES), '--words', 'use the script']);
  await stallReview(e);
  assert.deepEqual(coming(e), [['lead', 'V1', null]]);
  const t = tick(e);
  assert.match(t, /L1 stalled on V1\n.*A4 lead lead started on L1/);
  await settle(e);
  const brief = fs.readFileSync(path.join(e.dir, '..', 'brief-L1.txt'), 'utf8');
  assert.match(brief, /Review V1 of batch B1 \(cards 1\) is stalled: its reviewer ended 2 times without a verdict/);
  assert.match(brief, /read what the last reviewer printed: minions log A3/);
  assert.equal(e.json(['show', 'L1']).state, 'open', 'a note alone moves nothing: the call does not close');
  tick(e);
  await settle(e);
  assert.doesNotMatch(tick(e), /to the owner|lead lead started/, 'two leads, as attempts allows, left the review where it was');
  tick(e);
  assert.deepEqual([of(e, 'lead.open').length, of(e, 'question').length], [1, 0]);
  assert.equal(e.json(['health']).stalled.value, 1);
}));

test('engine: a lead call the engine raises is titled as a lead call', withEnv({}, async (e) => {
  setup(e);
  const seen = path.join(e.base, 'title-seen.txt');
  const titled = `${HEAD}fs.writeFileSync(${JSON.stringify(seen)}, process.argv[3]);\nm('lead', label, '--note', 'asked the owner');\n`;
  e.ok(['set', 'runner.lead.cmd', `${script(e, 'lead.mjs', titled)} {prompt} {title}`, '--words', 'use the script']);
  await stallReview(e);
  assert.match(tick(e), /L1 stalled on V1\n.*A4 lead lead started on L1/);
  await settle(e);
  assert.equal(fs.readFileSync(seen, 'utf8'), 'L1 - lead call');
}));

test('a lead on a stalled review that gives it a fresh reviewer names that review as what it made', withEnv({}, explainFailure(async (e) => {
  setup(e);
  await stallReview(e);
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  const lead = openLead(ctx, 'stalled', of(e, 'review.open')[0].id);
  assert.match(e.ok(['brief', `L${lead.no}`]), /--made <D\|Q\|card\|B\|V>/);
  assert.match(e.run(['lead', `L${lead.no}`, '--made', 'V1', '--note', 'early']).err, /V1 was not written or changed since L1 opened/);
  e.ok(['review', 'B1']);
  assert.match(e.ok(['lead', `L${lead.no}`, '--made', 'V1', '--note', 'a fresh reviewer finishes it']), /^L1 closed: made V1 · a fresh reviewer/m);
  assert.deepEqual(of(e, 'lead.close')[0].outcome, { made: of(e, 'review.open')[0].id });
})));

const drifts = async (e) => {
  setup(e);
  await stallReview(e);
  const code = codeOf(e.ok(['review', 'B1']));
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], drift: [{ question: 'A page changed: keep it?', context: 'The work needs this settled.', options: ['leave it => it stays', 'undo it => it goes back'], recommend: 1, because: 'nothing broke', meanwhile: 1 }] }));
  e.ok(['verdict', 'V1', '--code', code]);
};

test('engine: with no lead runner a drift entry waits as a move of the console, and the engine asks the owner nothing', withEnv({}, async (e) => {
  await drifts(e);
  assert.doesNotMatch(tick(e), /to the owner/);
  tick(e);
  assert.equal(of(e, 'question').length, 0);
  assert.equal(e.json(['show', 'L1']).state, 'open');
  assert.deepEqual(coming(e).filter((x) => x[1] === 'L1'), [['lead', 'L1', 'the session']]);
  assert.match(e.ok(['next']), /V1 saw drift: .*you decide as the lead \(L1\) +→ minions brief L1$/m);
}));

test('engine: a lead runner takes a drift entry, and the move leaves the console', withEnv({}, async (e) => {
  await drifts(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}m('lead', label, '--left', '--note', 'nobody sees it');\n`), '--words', 'use the script']);
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const driven = e.ok(['next']);
  fs.rmSync(server);
  assert.doesNotMatch(driven, /saw drift/);
  assert.match(tick(e), /A\d+ lead lead started on L1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.equal(of(e, 'question').length, 0);
}));

test('engine: a batch sent back for conflict markers gets no new worker until the owner has cleared them; then it lands', withEnv({}, async (e) => {
  setup(e, { worker: MARKERS });
  e.ok(['add', '--tag', 'feature:work', 'merge fixture', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.deepEqual(coming(e), [['worker', 'B1', 'a word on its conflict markers, from whoever leads the board']]);
  const t = tick(e);
  assert.doesNotMatch(t, /started|escalated/);
  tick(e);
  assert.deepEqual(started(e), ['worker']);
  assert.equal(of(e, 'lead.open').length, 0);
  const next = e.ok(['next']);
  assert.match(next, /^1\. B1 came back for conflict markers in fixture\.txt:1, fixture\.txt:3, fixture\.txt:5: settle it, or write it up for the owner → minions ask .* --blocks 1$/m);
  assert.equal(e.json(['board']).board.engine.waitsOnOwner, 0);
  e.ok(['fine', 'B1', '--words', 'the fixture keeps them']);
  assert.match(tick(e), /A2 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('engine: a batch dispatched by hand to a carrier gets no agent from the engine over several rounds while it is not stale, and once stale none until a lead takes it over', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'by hand']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'other', '--c', 'it works', '--area', 'b', '--words', 'w']);
  e.ok(['dispatch', '1', '--carrier', 't3-thread-7']);
  assert.equal(of(e, 'batch.open')[0].carrier, 't3-thread-7');
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.match(tick(e), /B2 dispatched/);
  for (let i = 0; i < 3; i++) {
    assert.doesNotMatch(tick(e), /started on B1/);
    await settle(e);
  }
  assert.deepEqual(of(e, 'agent.start').map((a) => a.ref), [of(e, 'batch.open')[1].id]);
  const coming = e.json(['board']).next.find((x) => x.label === 'B1');
  assert.match(coming.waits, /^the worker lead handed it to by hand, until it reports or goes stale \(\d+ min with no commit or event\); t3-thread-7 carries it$/);
  e.ok(['set', 'stale', '0']);
  for (let i = 0; i < 2; i++) assert.doesNotMatch(tick(e), /started on B1/, 'stale, it waits for a lead to take it over');
  assert.equal(of(e, 'agent.start').length, 1);
  assert.match(e.ok(['next']), /B1 is stale: no agent, commit or event for 0 min; it was handed out by hand to t3-thread-7, so the engine starts no worker of its own on it until a lead takes it over/);
  e.ok(['takeover', 'B1', '--why', 'the lead gives it to the engine']);
  assert.match(tick(e), /A2 worker w1-2 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: a stale batch handed out by hand opens a lead call when a lead runner is set, and the lead brief says who carries it', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_SEES), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1', '--carrier', 't3-thread-7']);
  assert.doesNotMatch(tick(e), /started on B1/);
  e.ok(['set', 'stale', '0']);
  const t = tick(e);
  assert.match(t, /L1 escalated on B1/);
  assert.doesNotMatch(t, /worker \S+ started on B1/);
  await settle(e);
  const brief = fs.readFileSync(path.join(e.dir, '..', 'brief-L1.txt'), 'utf8');
  assert.match(brief, /Batch B1 \(cards 1\) was handed out by hand to t3-thread-7, and for 0 min nothing came from it/);
  assert.match(brief, /see whether t3-thread-7 still works on it/);
  assert.equal(of(e, 'agent.start').filter((a) => a.role === 'worker').length, 0);
}));

test('engine: a batch handed out by hand and then taken over is the engine\'s to start', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  assert.doesNotMatch(tick(e), /started on B1/);
  e.ok(['takeover', 'B1', '--why', 'the session lets the engine have it']);
  assert.match(tick(e), /A1 worker w1-2 started on B1/);
  await settle(e);
}));

test('engine: a batch a session handed out by hand that came back stays the session\'s: the engine starts no worker on it until it goes stale', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('bad.txt') ? 1 : 0);\n")}`]);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', WORKER), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'bad.txt', 'x\n', '1: bad');
  e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', 'B1']).state, 'back');
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.doesNotMatch(tick(e), /started on B1/);
  assert.equal(of(e, 'agent.start').length, 0);
  assert.match(e.ok(['next']), /^1\. B1 came back: .*; it stays with the session lead: its worker fixes it and reports again +→ minions show B1$/m);
  assert.match(e.ok(['next']), /^running: B1 · cards 1 · worker w1 · came back: its worker fixes it and reports again · led by the session lead, which handed it out$/m);
  const coming = e.json(['board']).next.find((x) => x.label === 'B1');
  assert.match(coming.text, /^worker w1 again on B1/);
  assert.match(coming.waits, /^the worker lead handed it to by hand, until it reports or goes stale/);
  assert.equal(e.json(['board']).columns.doing[0].session, 'lead');
  git(wt, 'rm', '-q', 'bad.txt');
  git(wt, 'commit', '-q', '-m', '1: fixed');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed/m);
  assert.equal(of(e, 'agent.start').length, 0);
}));

test('engine: a batch that came back to a session goes to the engine once it is stale and a lead takes it over', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('bad.txt') ? 1 : 0);\n")}`]);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', `${HEAD}git('rm', '-q', 'bad.txt');\n${WORKER.slice(HEAD.length)}`), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'bad.txt', 'x\n', '1: bad');
  e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'stale', '0']);
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const driven = e.ok(['next']);
  fs.rmSync(server);
  assert.doesNotMatch(driven, /B1 came back/);
  assert.doesNotMatch(tick(e), /started on B1/, 'stale, it waits for a lead');
  e.ok(['takeover', 'B1', '--why', 'the lead gives it to the engine']);
  assert.match(tick(e), /A1 worker w1-2 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: a takeover with --hand keeps the batch with the session that took it over, also after an engine worker; a plain takeover gives it to the engine', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  const hand = e.ok(['takeover', 'B1', '--worker', 'mine', '--hand', '--why', 'a helper of the session takes it']);
  assert.match(hand, /^B1 taken over by mine/m);
  assert.match(hand, /^Raise a fresh agent with exactly this prompt:$/m);
  assert.doesNotMatch(tick(e), /started on B1/);
  assert.equal(of(e, 'agent.start').length, 1);
  const coming = e.json(['board']).next.find((x) => x.label === 'B1');
  assert.match(coming.text, /^worker mine on B1/);
  assert.equal(coming.hand, true);
  assert.equal(e.json(['board']).columns.doing[0].session, 'lead');
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'server.json'), JSON.stringify({ pid: process.pid }));
  const plain = e.ok(['takeover', 'B1', '--why', 'the session lets the engine have it']);
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'server.json'));
  assert.match(plain, /^B1 taken over by w1-3 · cards 1 · /m);
  assert.match(plain, /^the engine starts its worker w1-3 on its next round: raise no agent for it yourself; to keep it with this session, take it over with --hand instead$/m);
  assert.doesNotMatch(plain, /Raise a fresh agent/);
  assert.match(tick(e), /A2 worker w1-3 started on B1/);
  await settle(e);
}));

const STANDS = `${HEAD}${GO}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note: 'another worker is at work in this checkout, so I changed nothing here' } } }));
m('report', label);
`;

test('engine: an agent of the engine that hands in no work on a batch another worker carries by hand leaves the batch open with its cards, and the engine starts no other', withEnv({}, async (e) => {
  setup(e, { worker: STANDS });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  e.ok(['takeover', 'B1', '--worker', 'mine', '--hand', '--carrier', 't3-thread-9', '--why', 'the session carries it']);
  go(e, 'B1');
  await settle(e);
  const x = e.json(['show', 'B1']);
  assert.equal(x.state, 'open', 'not cancelled');
  assert.equal(of(e, 'batch.cancel').length, 0);
  assert.equal(of(e, 'batch.report').length, 0, 'the empty report is not the batch\'s report');
  const [stand] = of(e, 'batch.stand');
  assert.equal(stand.carrier, 't3-thread-9');
  assert.match(stand.note, /another worker is at work/);
  assert.equal(e.json(['show', '1']).column, 'doing');
  for (let i = 0; i < 2; i++) assert.doesNotMatch(tick(e), /started on B1/);
  assert.equal(of(e, 'agent.start').length, 1);
  assert.match(e.json(['board']).next.find((n) => n.label === 'B1').waits, /; t3-thread-9 carries it$/);
}));

const SILENT = `${HEAD}${GO}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ cards: {}, not_covered: 'another worker is at work in this checkout' }));
m('report', label);
`;

test('engine: an agent of the engine whose report names no card, on a batch another worker carries by hand, cancels nothing; on a batch nobody carries it ends the batch as before', withEnv({}, async (e) => {
  setup(e, { worker: SILENT });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'other', '--c', 'it works', '--area', 'b', '--words', 'w']);
  const t = tick(e);
  assert.match(t, /A1 worker w1 started on B1/);
  assert.match(t, /A2 worker w2 started on B2/);
  e.ok(['takeover', 'B1', '--worker', 'mine', '--hand', '--carrier', 't3-thread-9', '--why', 'the session carries it']);
  go(e, 'B1');
  go(e, 'B2');
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  assert.equal(e.json(['show', '1']).column, 'doing');
  assert.equal(e.json(['show', 'B2']).state, 'cancelled', 'nobody carries B2 by hand');
}));

test('engine: on a batch nobody carries by hand, a report of the engine\'s own agent that hands in no work is the batch\'s report as before', withEnv({}, async (e) => {
  setup(e, { worker: STANDS });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  go(e, 'B1');
  await settle(e);
  assert.equal(of(e, 'batch.report').length, 1);
  assert.equal(of(e, 'batch.stand').length, 0);
  assert.equal(of(e, 'question').length, 1, 'its stop goes to the lead');
}));

test('engine: a takeover with the engine on and nothing driving it says so and names how to start one', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  const out = e.ok(['takeover', 'B1', '--why', 'the server stopped']);
  assert.match(out, /^the engine is on, but no server or hub drives it now: its worker w1-2 starts only once one does \(.+ serve, or .+ hub\): raise no agent for it yourself; to keep it with this session, take it over with --hand instead$/m);
  assert.doesNotMatch(out, /on its next round/);
}));

test('engine: a takeover of a reported batch reopens it: the engine starts its new worker, and nothing lands the batch until that worker reports', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'nothing lands on its own']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const out = e.ok(['takeover', 'B1', '--why', 'the ruling: it does not land as it is']);
  fs.rmSync(server);
  assert.match(out, /^the engine starts its worker w1-2 on its next round/m);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  e.ok(['set', 'land.auto', 'true', '--words', 'land it once it is reported again']);
  assert.match(tick(e), /A2 worker w1-2 started on B1/);
  await settle(e);
  tick(e);
  const reports = of(e, 'batch.report');
  const [landed] = of(e, 'batch.land');
  assert.equal(reports.length, 2, 'the new worker reported');
  assert.ok(landed, 'the batch landed');
  assert.ok(landed.n > reports[1].n, 'it landed only after the new worker reported');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: next says the engine waits for a server or hub when nothing drives it, and names how to start one', withEnv({}, async (e) => {
  setup(e);
  const undriven = e.ok(['next']);
  assert.match(undriven, /^the engine is on, but no server or hub drives it now: it makes the other moves only once one does \(.+ serve, or .+ hub\)$/m);
  assert.doesNotMatch(undriven, /it makes the other moves itself/);
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.mkdirSync(path.dirname(server), { recursive: true });
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const driven = e.ok(['next']);
  fs.rmSync(server);
  assert.match(driven, /^the engine is on: it makes the other moves itself$/m);
}));

test('engine: with nothing driving it, next lists the moves the engine would make; a server or hub leaves them to the engine', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const undriven = e.ok(['next']);
  assert.match(undriven, /^1\. 1 ready card in area a .* dispatch 1$/m);
  assert.doesNotMatch(undriven, /nothing needs a move/);
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.mkdirSync(path.dirname(server), { recursive: true });
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const driven = e.ok(['next']);
  fs.rmSync(server);
  assert.match(driven, /^the engine is on: it makes the other moves itself$/m);
  assert.doesNotMatch(driven, /dispatch 1$/m);
}));

test('engine: a stalled review the engine opened is taken over by hand: review gives it a new code, the verdict lands the batch, the engine starts no more reviewers on it', withEnv({}, async (e) => {
  setup(e);
  await stallReview(e);
  tick(e);
  assert.match(e.ok(['next']), /V1 of B1 is stalled: .*→ minions review B1$/m);
  const noCode = e.run(['verdict', 'V1', '--code', 'nope']);
  assert.notEqual(noCode.code, 0);
  assert.match(noCode.all, /minions review B1 takes V1 over with a new code/);
  const out = e.ok(['review', 'B1']);
  assert.match(out, /^V1 open: batch B1 · reviewer r1 · .* · a new code · taken over from the engine, which starts it no more$/m);
  const code = codeOf(out);
  assert.ok(code);
  e.ok(['set', 'attempts', '5', '--words', 'more tries']);
  assert.doesNotMatch(tick(e), /reviewer r1 started/);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'everything' }));
  e.ok(['verdict', 'V1', '--code', code]);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.deepEqual(started(e), ['worker', 'reviewer', 'reviewer']);
}));

test('engine: review refuses to take over a review whose engine reviewer is still at work', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'slow.mjs', `${HEAD}${GO}`), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A2 reviewer r1 started on V1/);
  const r = e.run(['review', 'B1']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /V1 is open on B1 and its reviewer A2 is at work/);
  go(e, 'V1');
  await settle(e);
}));

test('engine: no call is opened only to write the line of a card for the owner, rewrite a question in his language, write the phrases of the tool or read an answer, and phrase is no command', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}m('brief', label);\n`), '--words', 'Bitte macht die Rechnungsseite schneller']);
  e.ok(['add', 'faster invoices', '--kind', 'idea', '--why', 'slow', '--plain', 'Die Rechnungsseite lädt schneller.']);
  e.ok(['ask', 'Should the footer change? It changed without a request.', '--default', 'zostawić jak jest', '--words', 'ask me']);
  e.ok(['answer', 'Q1', 'niech tak zostanie', '--words', 'niech tak zostanie']);
  for (let i = 0; i < 2; i++) {
    tick(e);
    await settle(e);
  }
  assert.deepEqual(of(e, 'lead.open').map((l) => l.situation).filter((x) => ['plain', 'word', 'phrase', 'keeps'].includes(x)), []);
  assert.equal(of(e, 'question').length, 1, 'the engine asks nothing of its own');
  const idea = e.json(['owner']).waiting.find((w) => w.kind === 'idea');
  assert.deepEqual(idea.told.slice(0, 2), ['A new idea, not agreed yet: Die Rechnungsseite lädt schneller.', 'Nobody works on it until you take it.'], 'what waits on him is told in English at once, not held back for a phrase');
  assert.match(e.ok(['next']), /Q1 was answered in words the tool does not read against its default/, 'whoever leads the board reads the answer');
  assert.doesNotMatch(e.ok(['help']), /\bphrase\b/);
  assert.notEqual(e.run(['phrase']).code, 0);
}));

test('engine: a call of a kind the engine no longer makes, still open from before, is closed at its next round', withEnv({ env: midday() }, (e) => {
  setup(e);
  e.ok(['ask', 'Should the footer change? It changed without a request.', '--default', 'leave it', '--words', 'ask me']);
  const ctx = engineCtx(e.dir, e.env());
  openLead(ctx, 'word', ctx.board().find('question', 1).id);
  assert.match(e.ok(['brief', 'L1']), /The engine no longer makes this kind of call/);
  assert.match(tick(e), /L1 closed: the engine no longer makes this kind of call/);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.deepEqual(started(e), []);
}));

test('engine: an answer in words the tool does not read keeps the default in force and sends nothing back until a lead reads it', withEnv({ env: midday() }, (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_SEES), '--words', 'use the script']);
  e.ok(['ask', 'Should the footer change? It changed without a request.', '--default', 'zostawić jak jest', '--words', 'ask me']);
  e.ok(['answer', 'Q1', 'niech tak zostanie', '--words', 'niech tak zostanie']);
  const waits = e.ok(['next']);
  assert.doesNotMatch(waits, /answered against its default/);
  assert.match(waits, /Q1 was answered in words the tool does not read against its default/);
  tick(e);
  assert.deepEqual(of(e, 'lead.open'), [], 'no call is opened to read it');
  assert.equal(e.json(['show', 'Q1']).answer.ruled, undefined, 'nothing is read meanwhile');
  e.ok(['answer', 'Q1', '--read', 'keeps', '--note', 'niech tak zostanie means leave it as it is']);
  assert.equal(e.json(['show', 'Q1']).answer.ruled.keeps, true);
  assert.doesNotMatch(e.ok(['next']), /answered against its default|does not read against its default/);
}));

const wtOf =(out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('engine: a defect the tool files into work carries its title as its line for the owner, and no call is opened to write one', withEnv({ env: midday() }, async (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(e.dir, 'broken.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt, 'menu.txt', 'menu\n', '1: menu');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const defect = e.json(['show', '2']);
  assert.deepEqual([defect.kind, defect.column, defect.plain], ['defect', 'ready', defect.title]);
  assert.deepEqual(of(e, 'lead.open').map((l) => l.situation), []);
  assert.equal(of(e, 'question').length, 0);
}));

test('engine: a runner that cannot start asks the owner nothing: next and the watch name the wait with its cause, recorded once, until a runner setting changes', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', 'it is safe', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  const ctx = engineCtx(e.dir, e.env());
  const refused = () => {
    throw new Refusal("the record's path /a b holds a character that a runner prompt cannot carry", 'do: move it');
  };
  for (let i = 0; i < 2; i++) new Tick(ctx).start('reviewer', ctx.board().find('batch', 1).id, { cards: ctx.board().cardsOf([...ctx.board().cards.keys()]), prompt: refused });
  assert.equal(of(e, 'question').length, 0);
  assert.deepEqual(of(e, 'runner.fail').map((x) => [x.role, x.said]), [['reviewer', "the record's path /a b holds a character that a runner prompt cannot carry"]], 'recorded once');
  assert.match(e.ok(['next']), /^the reviewer runner could not start on B1 at .+ \("the record's path \/a b holds a character that a runner prompt cannot carry"\): the engine tries it again each round, and the wait ends once an agent of it starts or runner\.reviewer is changed$/m);
  assert.deepEqual(watchEvents(engineCtx(e.dir, e.env())).filter((x) => x.event === 'stuck').map((x) => x.line.split(' at ')[0]), ['the engine waits: the reviewer runner could not start on B1']);
  e.ok(['set', 'runner.reviewer.cmd', '', '--words', 'no reviewer']);
  assert.doesNotMatch(e.ok(['next']), /could not start/);
}));
