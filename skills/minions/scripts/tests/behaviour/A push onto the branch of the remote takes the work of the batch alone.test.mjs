import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commitFile, git, withEnv } from '../board.mjs';
import { POSIX, hook, unhook } from '../Say kit.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { builds, gitCalls, holds, lands, reports, shopsWithTwoCards, tipOf, twoShops } from '../Two shops kit.mjs';

const own = (m, file = 'mine.txt') => commitFile(m.shop, file, 'mine\n', `my own ${file}`);
// the git commands of a refusal, as they are printed, with a name put in for the branch that keeps the commits
const does = (all) => gitCalls(all).forEach((args) => git('.', ...args.map((a) => (a === '<name>' ? 'kept' : a))));

test('dispatch --here is refused while the target checkout holds commits the remote lacks, names them, and starts once they are on a branch apart', withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens] } = shopsWithTwoCards(e);
  const before = tipOf(code);
  own(one);
  const r = one.run('dispatch', '--here', String(opens));
  assert.notEqual(r.code, 0, r.all);
  assert.match(r.all, /holds 1 commit origin\/main lacks, and work done there would take it along to origin: [0-9a-f]+ my own mine\.txt; card \d+ stays in Ready/);
  assert.equal(one.card(opens).column, 'ready');
  assert.equal(tipOf(code), before);
  does(r.all);
  one.ok('dispatch', '--here', String(opens));
  assert.ok(holds(one.shop, 'mine.txt', 'kept'));
}));

test('land --here pushes nothing while nobody said which commits are the work, nor over a commit below the work, and lands the work alone', withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens] } = shopsWithTwoCards(e);
  const before = tipOf(code);
  const mine = own(one);
  commitFile(one.shop, 'opens.txt', 'it does\n', 'the door opens');
  const loose = one.run('land', String(opens), '--here');
  assert.notEqual(loose.code, 0, loose.all);
  assert.match(loose.all, /holds 2 commits origin\/main lacks, and nobody said which of them are this work: [0-9a-f]+ the door opens, [0-9a-f]+ my own mine\.txt/);
  const over = one.run('land', String(opens), '--here', '--since', mine);
  assert.notEqual(over.code, 0, over.all);
  assert.match(over.all, /holds 1 commit below [0-9a-f]{7} that origin\/main lacks, and the push would take it along: [0-9a-f]+ my own mine\.txt/);
  assert.equal(tipOf(code), before, 'nothing was pushed');
  assert.deepEqual(one.json('list', 'batches').batches, []);
  does(over.all);
  assert.match(one.ok('land', String(opens), '--here', '--since', 'origin/main'), /^B1 landed at/m);
  assert.ok(holds(code, 'opens.txt', 'main'));
  assert.ok(!holds(code, 'mine.txt', 'main'));
}));

test('a commit made in the target checkout after the report stops the landing before the push', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens] } = shopsWithTwoCards(e);
  one.ok('dispatch', '--here', String(opens));
  commitFile(one.shop, 'opens.txt', 'it does\n', 'the door opens');
  hook(code, 'pre-receive', 'exit 1');
  const report = () => e.run(['report', 'B1', '--done', 'all'], { cwd: one.shop, env: { MINIONS_ROOT: one.dir } });
  assert.doesNotMatch(report().all, /^B1 landed at/m);
  unhook(code, 'pre-receive');
  own(one);
  const r = one.run('land', 'B1');
  assert.match(r.all, /^B1 back to you: its landing would take 1 commit along to origin that is not its work: [0-9a-f]+ my own mine\.txt; nothing was pushed$/m);
  assert.ok(!holds(code, 'opens.txt', 'main'));
  does(r.all);
  assert.match(report().all, /^B1 landed at/m);
  assert.deepEqual([holds(code, 'opens.txt', 'main'), holds(code, 'mine.txt', 'main')], [true, false]);
}));

test('a batch started from the branch of this machine before its work went to the remote does not take the commits below it along', withEnv(ON_TRIAL, (e) => {
  let wt;
  const { one, code } = twoShops(e, {
    deliver: 'local',
    before: (m) => {
      own(m);
      wt = builds(m, e.card('The door opens', '[see] it opens', [], { cwd: m.dir }), 'opens.txt');
    },
  });
  one.ok('set', 'deliver.shop', 'push', ...WORDS);
  const r = reports(e, wt);
  assert.match(r.all, /^B1 back to you: its landing would take 1 commit along to origin that is not its work: [0-9a-f]+ my own mine\.txt; nothing was pushed$/m);
  assert.ok(!holds(code, 'opens.txt', 'main'));
  does(r.all);
  assert.match(reports(e, wt).all, /^B1 landed at/m);
  assert.deepEqual([holds(code, 'opens.txt', 'main'), holds(code, 'mine.txt', 'main')], [true, false]);
}));

test('the command that brings earlier landings to the remote names the commits no card brought that would go along', withEnv(ON_TRIAL, (e) => {
  const { one } = twoShops(e, {
    deliver: 'local',
    before: (m) => {
      own(m);
      lands(e, m, e.card('The door opens', '[see] it opens', [], { cwd: m.dir }), 'opens.txt');
    },
  });
  assert.match(one.ok('set', 'deliver.shop', 'push', ...WORDS), /then run the command again; with them go 1 commit no card of the board brought: [0-9a-f]+ my own mine\.txt$/m);
}));
