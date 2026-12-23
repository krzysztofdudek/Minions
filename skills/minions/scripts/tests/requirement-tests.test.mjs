import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { listsResults, withEnv, script, commitFile, git } from './helpers.mjs';

function cutAndFinish(e, req, card) {
  e.ok(['add', `a card of requirement ${req}`, '--from', String(req), '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', String(card), '--note', 'built']);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
}

test("a requirement's [run] criterion is proven only by the results named on it: a green run of the whole suite does not deliver it, the named result does once it passes on the target", withEnv({}, (e) => {
  const whole = script(e, 'suite.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${whole}`]);
  listsResults(e);
  const added = e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax test passes', '--words', 'agreed']);
  assert.match(added, /^\[run\] 1 of requirement 1 has no test of its own: only the results named on it prove it, and a green run proves no criterion that does not name it; name one: minions probe 1 --test "<test name>" --criterion 1$/m);

  for (const cmd of [whole, 'node -e 0']) {
    const kept = e.run(['probe', '1', cmd]);
    assert.equal(kept.code, 1, kept.all);
    assert.match(kept.err, /a command kept in the board's record proves no criterion of requirement 1: only a named result of a check of the product does/);
  }

  e.ok(['probe', '1', '--test', 'tax']);
  cutAndFinish(e, 1, 2);
  e.ok(['run', 'fast']);
  const show = e.json(['show', '1']);
  assert.equal(show.column, 'agreed', 'a green run of the whole suite alone does not deliver it');
  assert.deepEqual(show.delivery.tests.map((t) => [t.criterion, t.named.tests, t.proven, t.wholeSuiteOnly]), [[1, ['tax'], false, false]]);
  assert.match(e.ok(['show', '1']), /^ {2}1\. pending: \[run\] the tax test passes: its tests "tax" of fast: no run of fast has listed them yet$/m);

  commitFile(e.dir, 'results.txt', 'passed tax\n', 'the tax line');
  e.run(['gate']);
  const after = e.json(['show', '1']);
  assert.equal(after.column, 'delivered', 'the result named on it, passed on the target, delivers it');
  assert.deepEqual(after.delivery.tests.map((t) => [t.criterion, t.named.tests, t.proven, t.wholeSuiteOnly]), [[1, ['tax'], true, false]]);
  assert.match(e.ok(['show', '1']), /^ {2}1\. seen: \[run\] the tax test passes: its tests "tax" of fast passed in R\d+ on the target at [0-9a-f]{7}$/m);
  assert.doesNotMatch(e.ok(['show', '1']), /no test of its own/);
}));

test('requirements and show name each [run] criterion with no test of its own, and the release gate lists a requirement with no test of its own, runs no test of a delivered one again, and holds on the one whose named result fails at the tip and not on the one with no test', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'suite.mjs', 'process.exit(0)\n')}`]);
  listsResults(e);
  e.ok(['set', 'checks.fast.only', 'node -e 0 {tests}', '--words', 'chosen tests']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax test passes', '--c', '[run] the rounding test passes', '--words', 'agreed']);
  e.ok(['add', 'the app starts', '--kind', 'requirement', '--c', '[run] the start test passes', '--words', 'agreed']);

  assert.match(e.ok(['show', '1']), /^requirement: agreed · .* · no test of its own: \[run\] 1, \[run\] 2$/m);
  assert.match(e.ok(['show', '1']), /^ {2}2\. pending: \[run\] the rounding test passes: no test of its own: minions probe 1 --test "<test name>" --criterion 2$/m);
  const many = e.run(['probe', '1', '--test', 'tax']);
  assert.equal(many.code, 2, many.all);
  assert.match(many.err, /requirement 1 has 2 \[run\] criteria \(1, 2\): name the one these tests stand for/);
  e.ok(['probe', '1', '--test', 'tax', '--criterion', '1']);
  assert.match(e.ok(['show', '1']), /^requirement: agreed · .* · no test of its own: \[run\] 2$/m);
  assert.match(e.ok(['requirements']), /^1 · invoices show the tax · requirement, agreed · no test of its own: \[run\] 2$/m);
  assert.match(e.ok(['requirements']), /^2 · the app starts · requirement, agreed · no test of its own: \[run\] 1$/m);
  assert.deepEqual(e.json(['requirements']).tree.find((n) => n.card === 1).delivery.tests.map((t) => t.named?.tests ?? []), [['tax'], []]);

  e.ok(['probe', '1', '--test', 'rounding', '--criterion', '2']);
  e.ok(['probe', '2', '--test', 'start']);
  commitFile(e.dir, 'results.txt', 'passed tax\npassed rounding\npassed start\n', 'the tax line');
  cutAndFinish(e, 1, 3);
  cutAndFinish(e, 2, 4);
  e.run(['gate']);
  assert.deepEqual(['1', '2'].map((no) => e.json(['show', no]).column), ['delivered', 'delivered']);

  e.ok(['add', 'the totals add up', '--kind', 'requirement', '--c', '[run] the totals test passes', '--words', 'agreed']);
  commitFile(e.dir, 'results.txt', 'failed tax\npassed rounding\npassed start\n', 'the tax breaks');
  const gate = e.run(['gate']);
  assert.equal(gate.code, 1, gate.all);
  const tip = git(e.dir, 'rev-parse', 'main').trim();
  assert.ok(!e.events().some((x) => x.do === 'run' && x.asked && x.commit === tip), 'no test of a delivered requirement runs again at the tip');
  assert.match(gate.out, /^requirements with a \[run\] criterion that has no test of its own: 1 \(minions probe <requirement> --test "<test name>" --criterion <n>\)$/m);
  assert.match(gate.out, /^ {2}5 · the totals add up · \[run\] 1$/m);
  assert.match(gate.out, /^not ready: 1 requirement built and not proven$/m, 'the one with no test has no work in the product, so it holds nothing');
  assert.match(gate.out, /^no longer proven at [0-9a-f]{7}: 1, a test or check of their own red there$/m);
  assert.match(gate.out, /^ {2}1 · invoices show the tax · \[run\] 1: "tax" failed \(R\d+\)$/m);
}));

test('a requirement delivered by a green run of the whole suite before tests of their own is still delivered, and shows it is proven by the whole suite only until a test of its own is attached', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'suite.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax tests pass', '--words', 'agreed']);
  cutAndFinish(e, 1, 2);
  e.ok(['run', 'fast']);
  assert.equal(e.json(['show', '1']).column, 'agreed');

  const events = path.join(e.dir, '.minions', 'events');
  for (const f of fs.readdirSync(events)) {
    const file = path.join(events, f);
    const lines = fs.readFileSync(file, 'utf8').split('\n').map((l) => {
      if (!l) return l;
      const ev = JSON.parse(l);
      delete ev.tests;
      return JSON.stringify(ev);
    });
    fs.writeFileSync(file, lines.join('\n'));
  }

  const show = e.json(['show', '1']);
  assert.equal(show.column, 'delivered', 'a requirement proven by the whole suite before the change is not taken back');
  assert.equal(show.delivery.by, 'proof');
  assert.deepEqual(show.delivery.tests, [{ criterion: 1, tests: [], proven: true, wholeSuiteOnly: true }]);
  const text = e.ok(['show', '1']);
  assert.match(text, /^requirement: delivered · its own criteria proven on the target .* · no test of its own: \[run\] 1 · proven by the whole suite only: \[run\] 1$/m);
  assert.match(text, /^ {2}1\. seen: \[run\] the tax tests pass: R\d+ fast green on the target at [0-9a-f]{7}, proven by the whole suite only: no test of its own \(minions probe 1 --test "<test name>" --criterion 1\)$/m);
  assert.match(e.ok(['requirements']), /^1 · invoices show the tax · requirement, delivered on .* · no test of its own: \[run\] 1 \(proven by the whole suite only: \[run\] 1\)$/m);
  assert.match(e.run(['gate']).out, /^ {2}1 · invoices show the tax · \[run\] 1 · proven by the whole suite only: \[run\] 1$/m);

  commitFile(e.dir, 'tax.txt', 'ok\n', 'the tax line');
  e.ok(['probe', '1', '--test', 'fast']);
  e.ok(['run', 'fast']);
  const tested = e.json(['show', '1']);
  assert.equal(tested.column, 'delivered');
  assert.deepEqual(tested.delivery.tests.map((t) => [t.criterion, t.named.tests, t.proven, t.wholeSuiteOnly]), [[1, ['fast'], true, false]]);
  assert.doesNotMatch(e.ok(['show', '1']), /whole suite only|no test of its own/);
}));
