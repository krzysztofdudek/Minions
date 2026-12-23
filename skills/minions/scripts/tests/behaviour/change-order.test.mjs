import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, git, commitFile } from '../board.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('g', ['--check', `fast=${check}`]);
}

// requirement 2 promises two things, each of its own criterion; card 3 built it
function requirement(e) {
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', '--words', 'agreed']);
  e.ok(['add', 'invoices are complete', '--kind', 'requirement', '--from', '1', '--plain', 'Invoices show the tax and the rate.', '--c', '[see] an invoice shows the tax', '--c', '[see] an invoice shows the rate', '--words', 'agreed']);
  e.ok(['add', '--under', '2.1', '--words', 'w']);
  e.ok(['done', '3', '--note', 'built']);
}

// a card that names no criterion takes those its change brings
const task = (e) => e.ok(['add', '--under', '2', '--again', '--words', 'w']);
const criteria = (e, no) => e.thing(no).evidence.map((c) => c.text.replace(/^\[[\w:]+\] /, '').replace(/: .*$/, ''));

function landHere(e, card, file) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, `${file}\n`, `work of ${file}`);
  return e.ok(['land', '--here', String(card), '--since', start]);
}

test('a change on a criterion another change is on its way to is refused unless written onto the text that one leaves, and the refusal names it', withEnv({}, (e) => {
  board(e);
  requirement(e);
  task(e);
  task(e);
  assert.match(e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro', '--replace-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'euro']), /^C1 filed: /m);
  let refused;
  const wrote = e.wrote(() => { refused = e.run(['edit', '2', '--replace-c', '[see] an invoice shows the tax in every currency', '--replace-c', '[see] an invoice shows the rate', '--with', '5', '--words', 'każda waluta']); });
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /C1 is on its way to requirement 2 and changes the criterion "\[see\] an invoice shows the tax" too: a change on the same criterion is written onto the text C1 will leave, and comes into force after it; nothing is recorded/);
  assert.match(refused.err, /do: minions edit 2 .*--onto C1; minions show C1 gives the text it leaves/);
  assert.equal(wrote, false, 'nothing is recorded');

  const filed = e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in every currency', '--replace-c', '[see] an invoice shows the rate', '--with', '5', '--onto', 'C1', '--words', 'każda waluta']);
  assert.match(filed, /^C2 filed: /m);
  assert.match(filed, /^it is written onto the text C1 leaves, and comes into force after it; if C1 is dropped or taken out of force, it is rewritten on the text in force when that is clean, and otherwise it is to be read again$/m);
  assert.match(e.ok(['show', 'C2']), /^written onto the text of requirement 2 that C1 leaves: it comes into force after C1;/m);
  assert.match(e.ok(['show', 'C1']), /^written onto the text of requirement 2 it leaves: C2, which comes into force after it$/m);
  assert.match(e.ok(['show', '2']), /a change on its way: C2, 0 of 1 cards landed, after C1: the earlier text holds/);
  assert.deepEqual(e.json(['show', 'C2']).travels.after, ['C1']);

  const own = landHere(e, 5, 'every.txt');
  assert.match(own, /^C2 on its way: 1 of 1 cards landed; the earlier text of requirement 2 holds$/m, 'its own cards are in, and it still waits for the change it is written onto');
  assert.match(e.ok(['show', 'C2']), /^on its way: 1 of 1 card landed, comes into force after C1$/m);
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax', 'an invoice shows the rate']);

  const both = landHere(e, 4, 'euro.txt');
  assert.match(both, /^C1 in force now: /m);
  assert.equal(e.json(['show', 'C2']).state, 'in force', 'the one written onto it comes into force in the same write, after it');
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax in every currency', 'an invoice shows the rate']);

  task(e);
  const onRetired = e.run(['edit', '2', '--add-c', '[see] x', '--with', '6', '--onto', 'C1']);
  assert.equal(onRetired.code, 1, onRetired.all);
  assert.match(onRetired.err, /C1 is no change on its way to the text of requirement 2/);
}));

for (const first of ['rate', 'tax']) {
  test(`changes to different criteria of one requirement come into force in either order (the ${first} change first), the tool rewriting the other on the new text and recording it`, withEnv({}, (e) => {
    board(e);
    requirement(e);
    task(e);
    task(e);
    e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro', '--replace-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'euro']);
    assert.match(e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax', '--replace-c', '[see] an invoice shows the rate per line', '--with', '5', '--words', 'stawka na linii']), /^C2 filed: /m, 'a change to another criterion passes');
    const [early, late, earlyCard, lateCard] = first === 'rate' ? ['C2', 'C1', 5, 4] : ['C1', 'C2', 4, 5];
    const out = landHere(e, earlyCard, `${first}.txt`);
    assert.match(out, new RegExp(`^${early} in force now: `, 'm'));
    assert.match(out, new RegExp(`^${late} rewritten on the text in force of requirement 2, as ${early} came into force first: it changes what it changed before, and nothing else$`, 'm'));
    const show = e.ok(['show', late]);
    assert.match(show, new RegExp(`^rewritten on \\d{4}-\\d{2}-\\d{2} on the text of requirement 2 it then stood on, as ${early} came into force first$`, 'm'));
    assert.match(show, /^ {2}[-+] criterion: \[see\] /m, 'the rewrite shows what moved');
    const rewrites = e.json(['show', late]).travels.rewrites;
    assert.deepEqual(rewrites.map((r) => [r.requirement, r.cause, r.by]), [[2, 'force', early]]);
    landHere(e, lateCard, 'other.txt');
    assert.equal(e.json(['show', late]).state, 'in force');
    assert.deepEqual(criteria(e, 2), ['an invoice shows the tax in euro', 'an invoice shows the rate per line'], 'neither change undoes the other');
  }));
}

test('two changes that each add a criterion meet nothing, and both come into force with their criteria', withEnv({}, (e) => {
  board(e);
  requirement(e);
  task(e);
  task(e);
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows its date', '--with', '4', '--words', 'data']);
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows its number', '--with', '5', '--words', 'numer']);
  landHere(e, 5, 'number.txt');
  landHere(e, 4, 'date.txt');
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax', 'an invoice shows the rate', 'an invoice shows its number', 'an invoice shows its date']);
}));

test('a dropped earlier change rewrites the later one on the text in force when that is clean', withEnv({}, (e) => {
  board(e);
  requirement(e);
  task(e);
  task(e);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro', '--replace-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'euro']);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro', '--replace-c', '[see] an invoice shows the rate per line', '--with', '5', '--onto', 'C1', '--words', 'stawka']);
  const out = e.ok(['change', 'drop', 'C1', '--why', 'no euro', '--words', 'bez euro']);
  assert.match(out, /^C1 dropped: the earlier text holds$/m);
  assert.match(out, /^C2 rewritten on the text in force of requirement 2, as C1, which it was written onto, was dropped: it changes what it changed before, and nothing else$/m);
  const ch = e.json(['show', 'C2']);
  assert.deepEqual(ch.travels.after, [], 'it no longer waits for the dropped one');
  assert.deepEqual(ch.travels.rewrites.map((r) => [r.cause, r.by]), [['drop', 'C1']]);
  assert.deepEqual(ch.travels.readAgain, []);
  landHere(e, 5, 'rate.txt');
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax', 'an invoice shows the rate per line'], 'the rate change comes in without the dropped tax change');
}));

test('a dropped earlier change that does not go cleanly leaves the later one to be read again: its cards not started are held, those in work are told, and writing it again frees them', withEnv({}, (e) => {
  board(e);
  requirement(e);
  task(e);
  task(e);
  task(e);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro', '--replace-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'euro']);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro and pounds', '--replace-c', '[see] an invoice shows the rate', '--with', '5', '--with', '6', '--onto', 'C1', '--words', 'funty']);
  e.ok(['dispatch', '5']);
  const out = e.ok(['change', 'drop', 'C1', '--why', 'no euro', '--words', 'bez euro']);
  assert.match(out, /^C2 is to be read again: on requirement 2, C1, which it was written onto, was dropped, and its text does not go cleanly onto the text it now stands on; it does not come into force until it is written again, and its cards not started are held \(6\); the workers of cards 5 are told, and their batches go back to them; /m);
  assert.equal(e.thing('B1').fails.filter((x) => x.kind === 'readagain').length, 1);
  assert.match(e.ok(['brief', 'B1']), /^- C2, which card 5 builds, is to be read again: on requirement 2, C1, which it was written onto, was dropped/m);
  assert.match(e.ok(['show', '6']), /blocked by: C2, to be read again: on requirement 2, C1, which it was written onto, was dropped/);
  const ch = e.json(['show', 'C2']);
  assert.deepEqual(ch.travels.readAgain.map((x) => [x.requirement, x.cause, x.by]), [[2, 'drop', 'C1']]);
  assert.match(e.ok(['show', 'C2']), /^to be read again: on requirement 2, C1, which it was written onto, was dropped, .*minions edit 2 --replace-c "<each criterion as it will read>" --in C2/m);

  const again = e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in pounds', '--replace-c', '[see] an invoice shows the rate', '--in', 'C2', '--by', 'console']);
  assert.match(again, /^C2 written again on the text in force of requirement 2: it is no longer to be read again, and its cards are no longer held$/m);
  assert.match(again, /^its text changed after the owner agreed it: it waits for his yes again: minions change agree C2 --words "<his exact words>"$/m);
  assert.doesNotMatch(e.ok(['show', '6']), /to be read again/);
  e.ok(['change', 'agree', 'C2', '--words', 'tak, tylko funty']);
  assert.equal(e.json(['show', 'C2']).state, 'on its way');
}));

test('a revert that takes an earlier change out of force rewrites the later one on the text in force when clean, and otherwise leaves it to be read again', withEnv({}, (e) => {
  board(e);
  requirement(e);
  task(e);
  task(e);
  task(e);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro', '--replace-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'euro']);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax', '--replace-c', '[see] an invoice shows the rate per line', '--with', '5', '--words', 'stawka']);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro and pounds', '--replace-c', '[see] an invoice shows the rate', '--with', '6', '--onto', 'C1', '--words', 'funty']);
  landHere(e, 4, 'euro.txt');
  assert.equal(e.json(['show', 'C1']).state, 'in force');
  const out = e.ok(['revert', 'B1', '--why', 'not yet']);
  assert.match(out, /^C2 rewritten on the text in force of requirement 2, as C1 was taken out of force: it changes what it changed before, and nothing else$/m);
  assert.match(out, /^C3 is to be read again: on requirement 2, C1, which it was written onto, was taken out of force by a revert, /m);
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax', 'an invoice shows the rate']);
  landHere(e, 5, 'rate.txt');
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax', 'an invoice shows the rate per line'], 'the rate change comes in without the reverted tax change');
}));

test('a revert of an earlier change in force keeps what a later change in force brought on other criteria', withEnv({}, (e) => {
  board(e);
  requirement(e);
  task(e);
  task(e);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro', '--replace-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'euro']);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax', '--replace-c', '[see] an invoice shows the rate per line', '--with', '5', '--words', 'stawka']);
  landHere(e, 4, 'euro.txt');
  landHere(e, 5, 'rate.txt');
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax in euro', 'an invoice shows the rate per line']);
  e.ok(['revert', 'B1', '--why', 'not yet']);
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax', 'an invoice shows the rate per line'], 'only what the reverted change brought is taken out');
}));

test('the brief of a card that builds a change holds the text in force, the changes on their way ahead of its own, and its own', withEnv({}, (e) => {
  board(e);
  requirement(e);
  task(e);
  task(e);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro', '--replace-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'euro']);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro and pounds', '--replace-c', '[see] an invoice shows the rate', '--with', '5', '--onto', 'C1', '--words', 'funty']);
  e.ok(['dispatch', '5']);
  const brief = e.ok(['brief', 'B1']);
  const part = brief.slice(brief.indexOf('## Texts of the requirements your change changes'));
  assert.match(part, /^- requirement 2 · invoices are complete: C2, which cards 5 build, changes it\.$/m);
  assert.match(part, /^ {2}In force now, and what reviewers, proofs and findings read until your change comes into force:\n {4}title: invoices are complete\n {4}for the owner: Invoices show the tax and the rate\.\n {4}1\. \[see\] an invoice shows the tax\n {4}2\. \[see\] an invoice shows the rate$/m);
  assert.match(part, /^ {2}Changes on their way ahead of yours:\n {4}C1 takes away or rewrites "an invoice shows the tax"; adds "an invoice shows the tax in euro"; yours is written onto the text it leaves, and comes into force after it\.$/m);
  assert.match(part, /^ {2}Yours leaves, written onto the text C1 leaves:\n {4}title: invoices are complete\n {4}for the owner: Invoices show the tax and the rate\.\n {4}1\. \[see\] an invoice shows the tax in euro and pounds\n {4}2\. \[see\] an invoice shows the rate$/m);
}));

test('the brief of a card that names requirements leaves the other parts of its change out of the change texts', withEnv({}, (e) => {
  board(e);
  requirement(e);
  task(e);
  e.ok(['edit', '2', '--replace-c', '[see] an invoice shows the tax in euro', '--replace-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'euro']);
  e.ok(['add', 'receipts are printed', '--kind', 'requirement', '--from', '1', '--plain', 'Receipts come out.', '--c', '[see] a receipt is printed', '--in', 'C1', '--words', 'agreed']);
  assert.match(e.ok(['show', 'C1']), /requirement 5 is new/, 'the change holds both parts');
  e.ok(['dispatch', '4']);
  const brief = e.ok(['brief', 'B1']);
  const part = brief.slice(brief.indexOf('## Texts of the requirements your change changes'));
  assert.match(part, /^- requirement 2 · invoices are complete: C1, which cards 4 build, changes it\.$/m);
  assert.doesNotMatch(brief, /receipts are printed/);
}));
