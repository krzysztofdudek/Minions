import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, codeOf } from './helpers.mjs';
import { watchEvents } from '../lib/watch.mjs';
import { MARKERS, setup, tick, of, settle, coming, started, stallReview, libCtx } from './engine-kit.mjs';

const drifts = async (e) => {
  setup(e);
  await stallReview(e);
  const code = codeOf(e.ok(['review', 'B1']));
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], drift: [{ question: 'A page changed: keep it?', context: 'The work needs this settled.', options: ['leave it => it stays', 'undo it => it goes back'], recommend: 1, because: 'nothing broke', meanwhile: 1 }] }));
  e.ok(['verdict', 'V1', '--code', code]);
};

test('engine: a drift entry waits for the lead as a move of the console and goes to its thread, and the engine asks the owner nothing', withEnv({}, async (e) => {
  await drifts(e);
  assert.doesNotMatch(tick(e), /to the owner/);
  tick(e);
  assert.equal(of(e, 'question').length, 0);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.match(e.ok(['next']), /V1 saw work that went beyond what was asked \(V1 drift 1\): "A page changed: keep it\?" +→ minions drift V1 1 --left\|--card <n> --note "<why, one line>" {3}or {3}when it goes against his words or changes what he sees or gets: minions ask "A page changed: keep it\?" .*, then minions drift V1 1 --asked <Q> --note "<why, one line>"$/m);
  const [d] = watchEvents(libCtx(e)).filter((x) => x.event === 'decide');
  assert.match(d.line, /^drift · V1 saw work that went beyond what was asked \(V1 drift 1\)/);
}));

test('engine: the session settles a drift entry with drift, and the move leaves the console', withEnv({}, async (e) => {
  await drifts(e);
  assert.match(e.run(['drift', 'V1', '1', '--note', 'nobody sees it']).err, /a drift entry is settled with one of --left, --card, --asked/);
  assert.match(e.ok(['drift', 'V1', '1', '--left', '--note', 'nobody sees it']), /^V1 drift 1 settled: left as it is, recorded as D\d+ · nobody sees it$/m);
  assert.doesNotMatch(e.ok(['next']), /saw work that went beyond/);
  assert.match(e.ok(['show', 'V1']), /^drift: A page changed: keep it\? → left as it is \(D\d+, V1 drift 1\): nobody sees it$/m);
  assert.match(e.run(['drift', 'V1', '1', '--left', '--note', 'again']).err, /V1 drift 1 is settled already/);
  assert.equal(of(e, 'question').length, 0);
  assert.equal(of(e, 'lead.open').length, 0);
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
  assert.match(next, /^\d+\. B1 came back for conflict markers in fixture\.txt:1, fixture\.txt:3, fixture\.txt:5: settle it, or write it up for the owner → minions ask .* --blocks 1$/m);
  assert.equal(e.json(['board']).board.engine.waitsOnOwner, 0);
  e.ok(['fine', 'B1', '--words', 'the fixture keeps them']);
  assert.match(tick(e), /A2 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'done');
}));
