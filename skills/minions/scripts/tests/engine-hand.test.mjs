import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, codeOf, explainFailure } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';
import { HEAD, MARKERS, runner, setup, tick, of, settle, coming, started, LEAD_SEES, stallReview } from './engine-kit.mjs';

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
