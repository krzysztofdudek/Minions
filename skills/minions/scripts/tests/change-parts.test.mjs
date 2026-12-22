import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, probeScript, git, commitFile } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${check}`]);
}

const task = (e, title) => e.ok(['add', title, '--plain', `${title}.`, '--c', '[see] ok', '--words', 'w']);
const requirement = (e, title, ...criteria) => e.ok(['add', title, '--kind', 'requirement', '--plain', `${title}.`, ...criteria.flatMap((c) => ['--c', c]), '--words', 'agreed']);
const card = (e, no) => fold(e.events()).find('card', no);
const rule = (e, no) => fold(e.events()).find('decision', no);
const pruning = (e, no) => fold(e.events()).find('pruning', no);
const ruleHolds = (e, no) => fold(e.events()).decisionInForce(rule(e, no));
const pruneHolds = (e, no) => fold(e.events()).pruningInForce(pruning(e, no));

function landHere(e, no, file) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, `${file}\n`, `work of ${file}`);
  return e.ok(['land', '--here', String(no), '--since', start]);
}

// requirement 1 (tax) gets a criterion, 2 (rounding) is narrowed, 3 (old totals screen) is retired into the new requirement 6,
// D1 is replaced, D2 ended, D3 replaced with a smaller reach, and a situation under 2 is pruned: all of it one change that card 4 builds
function bigChange(e) {
  board(e);
  requirement(e, 'invoices show the tax', '[see] an invoice shows the tax');
  requirement(e, 'amounts are rounded', '[see] amounts are rounded to cents', '[see] rounding is shown');
  requirement(e, 'the old totals screen', '[see] the old screen sums the invoices');
  task(e, 'the rate and the new totals');
  task(e, 'an unrelated card');
  e.ok(['decide', 'totals come from the old screen', '--scope', 'worker', '--words', 'tak']);
  e.ok(['decide', 'never round in the browser', '--scope', 'worker', '--words', 'tak']);
  e.ok(['decide', 'every amount carries its currency', '--scope', 'worker', '--scope', 'reviewer', '--words', 'tak']);
  assert.match(e.ok(['edit', '1', '--add-c', '[see] an invoice shows the rate', '--with', '4']), /^C1 filed: /m);
  const added = e.ok(['add', 'totals are on the wall', '--kind', 'requirement', '--plain', 'Totals on the wall.', '--c', '[see] the wall sums the invoices', '--in', 'C1', '--words', 'nowe sumy']);
  assert.match(added, /^C1 takes a part: requirement 6 is new; it holds nothing until C1 comes into force, and then all 2 of its parts turn in that one write$/m);
  assert.equal(card(e, 6).accepted, null, 'a requirement brought as a part waits for the yes on the change, whatever words it was filed with');
  assert.match(e.ok(['edit', '2', '--replace-c', '[see] amounts are rounded to cents', '--in', 'C1']), /^C1 takes a part: the criteria of requirement 2 change;/m);
  assert.match(e.ok(['retire', '3', '--in', 'C1', '--into', '6']), /^C1 takes a part: requirement 3 is retired, replaced by requirement 6;/m);
  const replaced = e.ok(['decide', 'totals come from the wall', '--scope', 'worker', '--replaces', 'D1', '--in', 'C1']);
  assert.match(replaced, /^C1 takes a part: D1 is replaced by D4: "totals come from the wall";/m);
  assert.match(replaced, /^until then D1 holds as written for every other card; the workers of cards 4 are told the rule as it will be$/m);
  assert.match(e.ok(['overturn', 'D2', '--in', 'C1']), /^C1 takes a part: D2 ends;/m);
  assert.match(e.ok(['decide', 'every amount carries its currency', '--scope', 'worker', '--replaces', 'D3', '--in', 'C1']), /^C1 takes a part: D3 is replaced by D6: "every amount carries its currency";/m);
  assert.match(e.ok(['prune', '2', 'rounding in old exports', '--why', 'the old exports go with the old screen', '--in', 'C1']), /^C1 takes a part: X1 prunes: rounding in old exports;/m);
}

test('one yes agrees a change with parts across several requirements and rules, and nothing of it holds before it comes into force', withEnv({}, (e) => {
  bigChange(e);
  const ch = e.json(['show', 'C1']);
  assert.deepEqual(ch.parts.map((p) => p.what), ['edit', 'new', 'edit', 'retire', 'rule', 'rule', 'rule', 'prune']);
  assert.match(e.ok(['show', 'C1']), /^its 8 parts, which turn together in the write that brings it into force:\n {2}1\. the criteria of requirement 1 change\n {2}2\. requirement 6 is new\n {2}3\. the criteria of requirement 2 change\n {2}4\. requirement 3 is retired, replaced by requirement 6\n {2}5\. D1 is replaced by D4: "totals come from the wall"\n {2}6\. D2 ends\n {2}7\. D3 is replaced by D6: "every amount carries its currency"\n {2}8\. X1 prunes: rounding in old exports$/m);
  assert.ok(ruleHolds(e, 1) && ruleHolds(e, 2) && !ruleHolds(e, 4) && !ruleHolds(e, 5), 'a rule part holds nothing, and ends nothing, before the change comes into force');
  assert.ok(ruleHolds(e, 3) && !ruleHolds(e, 6));
  assert.equal(pruneHolds(e, 1), false);
  assert.match(e.ok(['list', 'prunings']), /^X1 · .* · a part of C1: it prunes nothing until that change comes into force, and then holds with all its parts/m, 'a pruning that is a part waits in the change, not on its own');
  const alone = e.run(['prune', 'X1', '--words', 'tak']);
  assert.equal(alone.code, 1, alone.all);
  assert.match(alone.err, /X1 is a part of C1: it comes into force with that change, in the write that brings it in, and never alone/);

  const before = e.events().length;
  const agreed = e.ok(['change', 'agree', 'C1', '--words', 'tak, całość']);
  assert.match(agreed, /^C1 agreed, all 8 of its parts with one yes: on its way: 0 of 1 card landed \(waits for 4\), cutting finished;/m);
  const written = e.events().slice(before);
  assert.deepEqual(written.map((x) => x.do), ['change.agree'], 'one yes, one write');
  assert.equal(card(e, 6).accepted.rule, 'change', 'the new requirement is agreed by the yes on its change');
  assert.equal(card(e, 6).accepted.words, 'tak, całość');
  assert.match(e.ok(['show', '6']), /^requirement: agreed · on its way with C1: no text in force until it comes in/m);
  assert.match(e.ok(['show', '3']), /to be retired by C1, replaced by requirement 6, 0 of 1 cards landed: its text holds until then/);
  assert.ok(ruleHolds(e, 1) && !ruleHolds(e, 4), 'agreed is not in force: the rule as written holds for every other card');
  assert.ok(fold(e.events()).decisionsFor('worker', [card(e, 5)]).rules.some((d) => d.no === 1), 'an unrelated card is still under D1');

  e.ok(['dispatch', '4']);
  e.ok(['dispatch', '5']);
  const own = e.ok(['brief', 'B1']);
  assert.match(own, /^## Rules as your change will make them\n- C1, which cards 4 build: D1 is replaced by D4: "totals come from the wall"\. Build to it as it will be; it holds for every other card only once C1 comes into force$/m);
  assert.match(own, /^- C1, which cards 4 build: X1 prunes: rounding in old exports\./m);
  const other = e.ok(['brief', 'B2']);
  assert.doesNotMatch(other, /Rules as your change will make them/);
  assert.match(other, /totals come from the old screen/, 'every other card reads the rule as written');
  assert.doesNotMatch(other, /totals come from the wall/);
}));

test('all parts turn in the one write that lands the last card, a retired requirement stays in the record pointing at its change, and a revert turns every part back', withEnv({}, (e) => {
  bigChange(e);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
  const before = e.events().length;
  const out = landHere(e, 4, 'rate.txt');
  assert.match(out, /^C1 in force now: all 8 of its parts hold: the criteria of requirement 1 change; requirement 6 is new; .*, and it is proven as a requirement is delivered$/m);
  const written = e.events().slice(before);
  assert.deepEqual(written.filter((x) => x.do.startsWith('change') || ['card.edit', 'card.mark', 'decision', 'prune.accept'].includes(x.do)), [], 'no write of its own turns a part: the landing does');
  assert.deepEqual(card(e, 1).criteria.map((c) => c.text), ['an invoice shows the tax', 'an invoice shows the rate']);
  assert.deepEqual(card(e, 2).criteria.map((c) => c.text), ['amounts are rounded to cents']);
  const retired = card(e, 3);
  assert.equal(retired.mark, 'dropped');
  assert.equal(retired.retired.change, fold(e.events()).find('change', 1).id);
  assert.match(e.ok(['show', '3']), /^retired by C1 on \d{4}-\d{2}-\d{2}, replaced by requirement 6: it promises nothing, nobody judges work against it, and it stays in the record with that change/m);
  assert.ok(!ruleHolds(e, 1) && !ruleHolds(e, 2) && ruleHolds(e, 4) && !ruleHolds(e, 5), 'D5 ends D2 with nothing in its place, so it holds no rule');
  assert.ok(!ruleHolds(e, 3) && ruleHolds(e, 6));
  assert.deepEqual(rule(e, 6).scope, ['worker']);
  assert.match(e.ok(['show', 'D4']), /^D4 \(owner: "tak"\): totals come from the wall$/m, 'the rule stands on his yes to the change');
  assert.equal(pruneHolds(e, 1), true);
  assert.equal(e.json(['show', 'C1']).state, 'in force');

  assert.match(e.ok(['revert', 'B1', '--why', 'not yet']), /^B1 reverted at/m);
  assert.deepEqual(card(e, 1).criteria.map((c) => c.text), ['an invoice shows the tax']);
  assert.deepEqual(card(e, 2).criteria.map((c) => c.text), ['amounts are rounded to cents', 'rounding is shown']);
  assert.equal(card(e, 3).mark, null, 'the retired requirement returns');
  assert.equal(card(e, 3).retired, null);
  assert.ok(ruleHolds(e, 1) && ruleHolds(e, 2) && !ruleHolds(e, 4) && !ruleHolds(e, 5));
  assert.ok(ruleHolds(e, 3) && !ruleHolds(e, 6));
  assert.equal(pruneHolds(e, 1), false);
  assert.equal(e.json(['show', 'C1']).state, 'on its way');
}));

test('dropping a change with parts drops its rule and its pruning with it', withEnv({}, (e) => {
  bigChange(e);
  e.ok(['change', 'drop', 'C1', '--why', 'not now']);
  assert.ok(ruleHolds(e, 1) && !ruleHolds(e, 4));
  assert.ok(rule(e, 4).ended, 'the rule it brought never comes into force');
  assert.ok(pruning(e, 1).dropped);
  assert.equal(pruneHolds(e, 1), false);
}));

test('a part that joins a change the owner agreed needs his words, which agree it too', withEnv({}, (e) => {
  board(e);
  requirement(e, 'invoices show the tax', '[see] an invoice shows the tax');
  requirement(e, 'amounts are rounded', '[see] amounts are rounded');
  task(e, 'the rate');
  e.ok(['edit', '1', '--add-c', '[see] an invoice shows the rate', '--with', '3', '--words', 'stawka']);
  const late = e.run(['edit', '2', '--replace-c', '[see] amounts are rounded to cents', '--in', 'C1']);
  assert.equal(late.code, 1, late.all);
  assert.match(late.err, /adding a part to C1, which he agreed: his words agree the part too/);
  e.ok(['edit', '2', '--replace-c', '[see] amounts are rounded to cents', '--in', 'C1', '--words', 'i zaokrąglenie']);
  assert.equal(e.json(['show', 'C1']).state, 'on its way');
}));

function splitBoard(e) {
  const suite = script(e, 'suite.mjs', `import fs from 'node:fs';
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s"><testcase classname="s" name="lines"/><testcase classname="s" name="totals"/></testsuite>');
`);
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${suite}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  requirement(e, 'invoices show the tax', '[see] an invoice shows the tax');
  requirement(e, 'invoices add up', '[run] the lines are listed', '[run] the totals add up');
  e.ok(['probe', '2', '--test', 'lines', '--criterion', '1']);
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '2']);
  task(e, 'the rate');
  e.ok(['add', 'the totals line', '--from', '2', '--plain', 'Line.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['edit', '1', '--add-c', '[see] an invoice shows the rate', '--with', '3']);
  e.ok(['add', 'invoices list their lines', '--kind', 'requirement', '--plain', 'Lines.', '--c', '[run] the lines are listed', '--in', 'C1']);
  e.ok(['add', 'invoices total up', '--kind', 'requirement', '--plain', 'Totals.', '--c', '[run] the totals add up', '--in', 'C1']);
}

test('a split is refused while an open card under the old requirement has no place under a new one, and its named tests move with their criteria', withEnv({}, (e) => {
  splitBoard(e);
  const bare = e.run(['retire', '2', '--in', 'C1', '--into', '5', '--into', '6']);
  assert.equal(bare.code, 1, bare.all);
  assert.match(bare.err, /a split of requirement 2 into requirement 5 6 would leave card 4, still to land, under a requirement that promises nothing: each is placed under the requirement that carries its work on; nothing is recorded/);
  assert.match(bare.err, /minions retire 2 --in C1 --into 5 --into 6 --place 4:<5 or 6>/);
  assert.equal(e.json(['show', 'C1']).parts.length, 3, 'nothing is recorded');

  const split = e.ok(['retire', '2', '--in', 'C1', '--into', '5', '--into', '6', '--place', '4:6']);
  assert.match(split, /^the tests of criterion 1 of requirement 2 \(lines\) go with it to criterion 1 of requirement 5 when C1 comes into force$/m);
  assert.match(split, /^the tests of criterion 2 of requirement 2 \(totals\) go with it to criterion 1 of requirement 6 when C1 comes into force$/m);

  e.ok(['add', 'the lines view', '--from', '2', '--plain', 'View.', '--c', '[see] ok', '--words', 'w']);
  const agree = e.run(['change', 'agree', 'C1', '--words', 'tak']);
  assert.equal(agree.code, 1, agree.all);
  assert.match(agree.err, /would leave card 7, still to land, under a requirement that promises nothing/);
  e.ok(['retire', '2', '--in', 'C1', '--place', '7:5']);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
  landHere(e, 3, 'rate.txt');

  assert.equal(card(e, 2).mark, 'dropped');
  assert.deepEqual(card(e, 2).retired.into, [card(e, 5).id, card(e, 6).id]);
  assert.deepEqual(card(e, 4).from_cards, [card(e, 6).id], 'the open card stands under the new requirement it was placed under');
  assert.deepEqual(card(e, 7).from_cards, [card(e, 5).id]);
  assert.deepEqual(card(e, 5).named?.[0]?.tests, ['lines']);
  assert.deepEqual(card(e, 6).named?.[0]?.tests, ['totals']);
  assert.equal(card(e, 2).named?.[0], undefined, 'the test left with its criterion');

  e.ok(['revert', 'B1', '--why', 'not yet']);
  assert.deepEqual(card(e, 4).from_cards, [card(e, 2).id]);
  assert.deepEqual(card(e, 2).named?.[1]?.tests, ['totals']);
  assert.equal(card(e, 6).named?.[0], undefined);
}));

test('a merge places the open cards under the one requirement that replaces them, and a probe of a criterion moves with it', withEnv({}, (e) => {
  board(e);
  requirement(e, 'invoices show the tax', '[see] an invoice shows the tax');
  requirement(e, 'invoices add up', '[run] the totals add up');
  e.ok(['probe', '2', probeScript(e, 'totals.test.mjs', 'process.exit(0)\n'), '--criterion', '1']);
  task(e, 'the rate');
  e.ok(['add', 'the totals line', '--from', '2', '--plain', 'Line.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['edit', '1', '--add-c', '[see] an invoice shows the rate', '--with', '3']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--plain', 'Right.', '--c', '[run] the totals add up', '--c', '[see] the tax is right', '--in', 'C1']);
  const merged = e.ok(['retire', '2', '--in', 'C1', '--into', '5']);
  assert.match(merged, /^card 4, still to land under requirement 2, go under requirement 5 when C1 comes into force$/m);
  assert.match(merged, /^the tests of criterion 1 of requirement 2 \(P1\) go with it to criterion 1 of requirement 5/m);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
  landHere(e, 3, 'rate.txt');
  assert.deepEqual(card(e, 4).from_cards, [card(e, 5).id]);
  const b = fold(e.events());
  const p = b.find('probe', 1);
  assert.equal(p.card, card(e, 5).id);
  assert.equal(p.criterion, 0);
  assert.ok(card(e, 5).probes.includes(p.id) && !card(e, 2).probes.includes(p.id));
}));
