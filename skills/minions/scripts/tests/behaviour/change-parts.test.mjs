import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, git, commitFile } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('g', ['--check', `fast=${check}`]);
  top(e);
}

const under = (e, ...criteria) => e.ok(['add', ...criteria.flatMap((c) => ['--under', c]), '--again', '--words', 'w']);
const top = (e) => e.ok(['add', 'the product', '--kind', 'requirement', '--plain', 'The product works.', '--words', 'agreed']);
const requirement = (e, title, ...criteria) => e.ok(['add', title, '--kind', 'requirement', '--from', '1', '--plain', `${title}.`, ...criteria.flatMap((c) => ['--c', c]), '--words', 'agreed']);
const read = (e) => engineCtx(e.dir, e.env()).board();
const card = (e, no) => read(e).find('card', no);
const rule = (e, no) => read(e).find('decision', no);
const pruning = (e, no) => read(e).find('pruning', no);
const ruleHolds = (e, no) => {
  const b = read(e);
  const d = b.find('decision', no);
  return !!d && b.decisionInForce(d);
};
const pruneHolds = (e, no) => {
  const b = read(e);
  return b.pruningInForce(b.find('pruning', no));
};
const record = (e) => e.state().record;

function landHere(e, no, file) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, `${file}\n`, `work of ${file}`);
  return e.ok(['land', '--here', String(no), '--since', start]);
}

// requirement 2 (tax) gets a criterion, 3 (rounding) is narrowed, 4 (old totals screen) is retired into the new requirement 7,
// D1 is replaced, D2 ended, D3 replaced with a smaller reach, and a situation under 3 is pruned: all of it one change that card 5 builds
function bigChange(e) {
  board(e);
  requirement(e, 'invoices show the tax', '[see] an invoice shows the tax');
  requirement(e, 'amounts are rounded', '[see] amounts are rounded to cents', '[see] rounding is shown');
  requirement(e, 'the old totals screen', '[see] the old screen sums the invoices');
  under(e, '2.1');
  under(e, '3.1');
  e.ok(['decide', 'totals come from the old screen', '--scope', 'worker', '--words', 'tak']);
  e.ok(['decide', 'never round in the browser', '--scope', 'worker', '--words', 'tak']);
  e.ok(['decide', 'every amount carries its currency', '--scope', 'worker', '--scope', 'reviewer', '--words', 'tak']);
  assert.match(e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--with', '5']), /^C1 filed: /m);
  const added = e.ok(['add', 'totals are on the wall', '--kind', 'requirement', '--plain', 'Totals on the wall.', '--c', '[see] the wall sums the invoices', '--in', 'C1', '--words', 'nowe sumy']);
  assert.match(added, /^C1 takes a part: requirement 7 is new; it holds nothing until C1 comes into force, and then all 2 of its parts turn in that one write$/m);
  assert.equal(card(e, 7).accepted, null, 'a requirement brought as a part waits for the yes on the change, whatever words it was filed with');
  assert.match(e.ok(['edit', '3', '--replace-c', '[see] amounts are rounded to cents', '--in', 'C1']), /^C1 takes a part: the criteria of requirement 3 change;/m);
  assert.match(e.ok(['retire', '4', '--in', 'C1', '--into', '7']), /^C1 takes a part: requirement 4 is retired, replaced by requirement 7;/m);
  const replaced = e.ok(['decide', 'totals come from the wall', '--scope', 'worker', '--replaces', 'D1', '--in', 'C1']);
  assert.match(replaced, /^C1 takes a part: D1 is replaced by D4: "totals come from the wall";/m);
  assert.match(replaced, /^until then D1 holds as written for every other card; the workers of cards 5 are told the rule as it will be$/m);
  assert.match(e.ok(['overturn', 'D2', '--in', 'C1']), /^C1 takes a part: D2 ends;/m);
  assert.match(e.ok(['decide', 'every amount carries its currency', '--scope', 'worker', '--replaces', 'D3', '--in', 'C1']), /^C1 takes a part: D3 is replaced by D6: "every amount carries its currency";/m);
  assert.match(e.ok(['prune', '3', 'rounding in old exports', '--why', 'the old exports go with the old screen', '--in', 'C1']), /^C1 takes a part: X1 prunes: rounding in old exports;/m);
  e.ok(['edit', '5', '--under', '2.2', '--under', '7.1']);
}

test('one yes agrees a change with parts across several requirements and rules, and nothing of it holds before it comes into force', withEnv({}, (e) => {
  bigChange(e);
  const ch = e.json(['show', 'C1']);
  assert.deepEqual(ch.parts.map((p) => p.what), ['edit', 'new', 'edit', 'retire', 'rule', 'rule', 'rule', 'prune']);
  assert.match(e.ok(['show', 'C1']), /^its 8 parts, which turn together in the write that brings it into force:\n {2}1\. the criteria of requirement 2 change\n {2}2\. requirement 7 is new\n {2}3\. the criteria of requirement 3 change\n {2}4\. requirement 4 is retired, replaced by requirement 7\n {2}5\. D1 is replaced by D4: "totals come from the wall"\n {2}6\. D2 ends\n {2}7\. D3 is replaced by D6: "every amount carries its currency"\n {2}8\. X1 prunes: rounding in old exports$/m);
  assert.ok(ruleHolds(e, 1) && ruleHolds(e, 2) && !ruleHolds(e, 4) && !ruleHolds(e, 5), 'a rule part holds nothing, and ends nothing, before the change comes into force');
  assert.ok(ruleHolds(e, 3) && !ruleHolds(e, 6));
  assert.equal(pruneHolds(e, 1), false);
  assert.match(e.ok(['list', 'prunings']), /^X1 · .* · a part of C1: it prunes nothing until that change comes into force, and then holds with all its parts/m, 'a pruning that is a part waits in the change, not on its own');
  const alone = e.run(['prune', 'X1', '--words', 'tak']);
  assert.equal(alone.code, 1, alone.all);
  assert.match(alone.err, /X1 is a part of C1: it comes into force with that change, in the write that brings it in, and never alone/);

  const before = record(e).length;
  const agreed = e.ok(['change', 'agree', 'C1', '--words', 'tak, całość']);
  assert.match(agreed, /^C1 agreed, all 8 of its parts with one yes: on its way: 0 of 1 card landed \(waits for 5\);/m);
  const written = record(e).slice(before);
  assert.deepEqual(written.map((x) => x.do), ['change.agree'], 'one yes, one write');
  assert.equal(card(e, 7).accepted.rule, 'change', 'the new requirement is agreed by the yes on its change');
  assert.equal(card(e, 7).accepted.words, 'tak, całość');
  assert.match(e.ok(['show', '7']), /^requirement: agreed · on its way with C1: no text in force until it comes in/m);
  assert.match(e.ok(['show', '4']), /to be retired by C1, replaced by requirement 7, 0 of 1 cards landed: its text holds until then/);
  assert.ok(ruleHolds(e, 1) && !ruleHolds(e, 4), 'agreed is not in force: the rule as written holds for every other card');
  assert.ok(((b) => b.decisionsFor('worker', [b.find('card', 6)]))(read(e)).rules.some((d) => d.no === 1), 'an unrelated card is still under D1');

  e.ok(['dispatch', '5']);
  e.ok(['dispatch', '6']);
  const own = e.ok(['brief', 'B1']);
  assert.match(own, /^## Rules as your change will make them\n- C1, which cards 5 build: D1 is replaced by D4: "totals come from the wall"\. Build to it as it will be; it holds for every other card only once C1 comes into force$/m);
  assert.match(own, /^- C1, which cards 5 build: X1 prunes: rounding in old exports\./m);
  const other = e.ok(['brief', 'B2']);
  assert.doesNotMatch(other, /Rules as your change will make them/);
  assert.match(other, /totals come from the old screen/, 'every other card reads the rule as written');
  assert.doesNotMatch(other, /totals come from the wall/);
}));

test('all parts turn in the one write that lands the last card, a retired requirement stays in the record pointing at its change, and a revert turns every part back', withEnv({}, (e) => {
  bigChange(e);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
  const before = record(e).length;
  const out = landHere(e, 5, 'rate.txt');
  assert.match(out, /^C1 in force now: all 8 of its parts hold: the criteria of requirement 2 change; requirement 7 is new; .*, and it is proven as a requirement is delivered$/m);
  const written = record(e).slice(before);
  assert.deepEqual(written.filter((x) => x.do.startsWith('change') || ['card.edit', 'card.mark', 'decision', 'prune.accept'].includes(x.do)), [], 'no write of its own turns a part: the landing does');
  assert.deepEqual(card(e, 2).criteria.map((c) => c.text), ['an invoice shows the tax', 'an invoice shows the rate']);
  assert.deepEqual(card(e, 3).criteria.map((c) => c.text), ['amounts are rounded to cents']);
  const retired = card(e, 4);
  assert.equal(retired.mark, 'dropped');
  assert.equal(retired.retired.change, read(e).find('change', 1).id);
  assert.match(e.ok(['show', '4']), /^retired by C1 on \d{4}-\d{2}-\d{2}, replaced by requirement 7: it promises nothing, nobody judges work against it, and it stays in the record with that change/m);
  assert.ok(!ruleHolds(e, 1) && !ruleHolds(e, 2) && ruleHolds(e, 4) && !ruleHolds(e, 5), 'D5 ends D2 with nothing in its place, so it holds no rule');
  assert.ok(!ruleHolds(e, 3) && ruleHolds(e, 6));
  assert.deepEqual(rule(e, 6).scope, ['worker']);
  assert.match(e.ok(['show', 'D4']), /^D4 \(owner: "tak"\): totals come from the wall$/m, 'the rule stands on his yes to the change');
  assert.equal(pruneHolds(e, 1), true);
  assert.equal(e.json(['show', 'C1']).state, 'in force');

  assert.match(e.ok(['revert', 'B1', '--why', 'not yet']), /^B1 reverted at/m);
  assert.deepEqual(card(e, 2).criteria.map((c) => c.text), ['an invoice shows the tax']);
  assert.deepEqual(card(e, 3).criteria.map((c) => c.text), ['amounts are rounded to cents', 'rounding is shown']);
  assert.equal(card(e, 4).mark, null, 'the retired requirement returns');
  assert.equal(card(e, 4).retired, null);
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
  under(e, '2.1');
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'stawka']);
  const late = e.run(['edit', '3', '--replace-c', '[see] amounts are rounded to cents', '--in', 'C1']);
  assert.equal(late.code, 1, late.all);
  assert.match(late.err, /adding a part to C1, which he agreed: his words agree the part too/);
  e.ok(['edit', '3', '--replace-c', '[see] amounts are rounded to cents', '--in', 'C1', '--words', 'i zaokrąglenie']);
  assert.equal(e.json(['show', 'C1']).state, 'on its way');
}));

function splitBoard(e) {
  const suite = script(e, 'suite.mjs', `import fs from 'node:fs';
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s"><testcase classname="s" name="lines"/><testcase classname="s" name="totals"/></testsuite>');
`);
  e.board('g', ['--check', `fast=${suite}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  top(e);
  requirement(e, 'invoices show the tax', '[see] an invoice shows the tax');
  requirement(e, 'invoices add up', '[run] the lines are listed', '[run] the totals add up');
  e.ok(['probe', '3', '--test', 'lines', '--criterion', '1']);
  e.ok(['probe', '3', '--test', 'totals', '--criterion', '2']);
  under(e, '2.1');
  under(e, '3.1');
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--with', '4']);
  e.ok(['edit', '4', '--under', '2.2']);
  e.ok(['add', 'invoices list their lines', '--kind', 'requirement', '--plain', 'Lines.', '--c', '[run] the lines are listed', '--in', 'C1']);
  e.ok(['add', 'invoices total up', '--kind', 'requirement', '--plain', 'Totals.', '--c', '[run] the totals add up', '--in', 'C1']);
}

test('a split is refused while an open card under the old requirement has no place under a new one, and its named tests move with their criteria', withEnv({}, (e) => {
  splitBoard(e);
  const bare = e.run(['retire', '3', '--in', 'C1', '--into', '6', '--into', '7']);
  assert.equal(bare.code, 1, bare.all);
  assert.match(bare.err, /a split of requirement 3 into requirement 6 7 would leave card 5, still to land, under a requirement that promises nothing: each is placed under the requirement that carries its work on; nothing is recorded/);
  assert.match(bare.err, /minions retire 3 --in C1 --into 6 --into 7 --place 5:<6 or 7>/);
  assert.equal(e.json(['show', 'C1']).parts.length, 3, 'nothing is recorded');

  const split = e.ok(['retire', '3', '--in', 'C1', '--into', '6', '--into', '7', '--place', '5:7']);
  assert.match(split, /^the tests of criterion 1 of requirement 3 \(lines\) go with it to criterion 1 of requirement 6 when C1 comes into force$/m);
  assert.match(split, /^the tests of criterion 2 of requirement 3 \(totals\) go with it to criterion 1 of requirement 7 when C1 comes into force$/m);

  under(e, '3.2');
  const agree = e.run(['change', 'agree', 'C1', '--words', 'tak']);
  assert.equal(agree.code, 1, agree.all);
  assert.match(agree.err, /would leave card 8, still to land, under a requirement that promises nothing/);
  e.ok(['retire', '3', '--in', 'C1', '--place', '8:6']);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
  landHere(e, 4, 'rate.txt');

  assert.equal(card(e, 3).mark, 'dropped');
  assert.deepEqual(card(e, 3).retired.into, [card(e, 6).id, card(e, 7).id]);
  assert.deepEqual(card(e, 5).from_cards, [card(e, 7).id], 'the open card stands under the new requirement it was placed under');
  assert.deepEqual(card(e, 8).from_cards, [card(e, 6).id]);
  assert.deepEqual(card(e, 6).named?.[0]?.tests, ['lines']);
  assert.deepEqual(card(e, 7).named?.[0]?.tests, ['totals']);
  assert.equal(card(e, 3).named?.[0], undefined, 'the test left with its criterion');

  e.ok(['revert', 'B1', '--why', 'not yet']);
  assert.deepEqual(card(e, 5).from_cards, [card(e, 3).id]);
  assert.deepEqual(card(e, 3).named?.[1]?.tests, ['totals']);
  assert.equal(card(e, 7).named?.[0], undefined);
}));

test('a merge places the open cards under the one requirement that replaces them, and the results named on a criterion move with it', withEnv({}, (e) => {
  board(e);
  requirement(e, 'invoices show the tax', '[see] an invoice shows the tax');
  requirement(e, 'invoices add up', '[run] the totals add up');
  e.ok(['probe', '3', '--test', 'fast', '--criterion', '1']);
  under(e, '2.1');
  under(e, '3.1');
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--with', '4']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--plain', 'Right.', '--c', '[run] the totals add up', '--c', '[see] the tax is right', '--in', 'C1']);
  e.ok(['edit', '4', '--under', '2.2', '--under', '6.2']);
  const merged = e.ok(['retire', '3', '--in', 'C1', '--into', '6']);
  assert.match(merged, /^card 5, still to land under requirement 3, go under requirement 6 when C1 comes into force$/m);
  assert.match(merged, /^the tests of criterion 1 of requirement 3 \(fast\) go with it to criterion 1 of requirement 6/m);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
  landHere(e, 4, 'rate.txt');
  assert.deepEqual(card(e, 5).from_cards, [card(e, 6).id]);
  assert.deepEqual(card(e, 6).named?.[0]?.tests, ['fast']);
  assert.equal(card(e, 3).named?.[0], undefined);
}));
