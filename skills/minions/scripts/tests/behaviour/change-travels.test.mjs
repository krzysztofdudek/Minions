import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listsResults, withEnv, script, git, commitFile } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';
import { breaksOf } from '../../lib/breaks.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('g', ['--check', `fast=${check}`]);
  top(e);
}

const requirement = (e, title) => e.ok(['add', title, '--kind', 'requirement', '--from', '1', '--plain', `${title}.`, '--c', '[see] ok', '--words', 'agreed']);
const top = (e) => e.ok(['add', 'the product', '--kind', 'requirement', '--plain', 'The product works.', '--words', 'agreed']);

// a requirement delivered on its earlier text: one criterion, one card done and looked at
function delivered(e) {
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice shows the tax.', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  under(e, '2.1');
  e.ok(['done', '3', '--note', 'built']);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  e.ok(['see', '2', '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.json(['show', '2']).column, 'delivered');
}

const under = (e, ...criteria) => e.ok(['add', ...criteria.flatMap((c) => ['--under', c]), '--again', '--words', 'w']);
// a card of a change names the criteria the change brings
const names = (e, no, ...criteria) => e.ok(['edit', String(no), ...criteria.flatMap((c) => ['--under', c])]);
const read = (e) => engineCtx(e.dir, e.env()).board();
const record = (e) => e.state().record;
const criteria = (e, no) => read(e).find('card', no).criteria.map((c) => c.text);

function landHere(e, card, file) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, `${file}\n`, `work of ${file}`);
  return e.ok(['land', '--here', String(card), '--since', start]);
}

test('edit <requirement> --with <card> files a change with its card: until it comes into force the earlier text is what reviewers, proofs and findings read', withEnv({}, (e) => {
  board(e);
  delivered(e);
  under(e, '2.1');
  const filed = e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--with', '4']);
  assert.match(filed, /^C1 filed: the criteria of requirement 2 \(invoices show the tax\), travelling with card 4\. It comes into force by itself, in the write that lands the last card that names a criterion it adds or rewords, once each of them is named by a landed card or met on the target already; the earlier text holds meanwhile, and it is what reviewers, proofs and findings read$/m);
  assert.match(filed, /^next: one question to the owner with what it changes; his yes agrees it: minions change agree C1 --words "<his exact words>"; or minions change drop C1 --why "…"$/m);
  names(e, 4, '2.2');
  assert.deepEqual(e.json(['show', '4']).links.from, [2], 'the card stands under the requirement it changes');
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax']);
  assert.equal(e.json(['show', '2']).column, 'delivered', 'the text in force stays proven while a change waits');
  assert.match(e.ok(['show', '2']), /^requirement: delivered · C1 waits for the owner's yes, travelling with card 4 · /m);

  const applied = e.run(['change', 'apply', 'C1', '--words', 'tak']);
  assert.equal(applied.code, 1, applied.all);
  assert.match(applied.err, /C1 travels with cards and is never applied: it comes into force by itself, in the write that lands the last card that names a criterion it adds or rewords, once each of them is named by a landed card or met on the target already; on its way: 0 of 1 card landed \(waits for 4\), waits for the owner's yes; nothing is recorded/);
  assert.match(applied.err, /minions change agree C1 --words "<his exact words>"/);

  assert.match(e.ok(['change', 'agree', 'C1', '--words', 'tak, stawka też']), /^C1 agreed: on its way: 0 of 1 card landed \(waits for 4\); it comes into force by itself/m);
  assert.match(e.ok(['show', '2']), /^requirement: delivered · a change on its way: C1, 0 of 1 cards landed: the earlier text holds · /m);
  assert.match(e.ok(['show', '4']), /^builds C1, on its way: the criteria of requirement 2/m);

  const b = read(e);
  assert.match(breaksOf(b, { breaks: { requirement: 2, quote: 'an invoice shows the rate' } }).problem, /^requirement 2: its quote is in C1, a change on its way, not in the text in force: until it comes into force the earlier text is what a finding breaks$/);
  assert.ok(breaksOf(b, { breaks: { requirement: 2, quote: 'an invoice shows the tax' } }).breaks, 'the earlier text is what a finding breaks');
  assert.equal(e.json(['show', '2']).column, 'delivered', 'the card of the change is no card of the text in force');
}));

test('the change comes into force in the landing write of its last card that names a criterion it brings, and "proven" keeps its own moment', withEnv({}, (e) => {
  board(e);
  delivered(e);
  under(e, '2.1');
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'stawka też']);
  names(e, 4, '2.2');
  const before = record(e).length;
  const out = landHere(e, 4, 'rate.txt');
  assert.match(out, /^B1 landed at/m);
  assert.match(out, /^C1 in force now: requirement 2 reads its text, and it is proven as a requirement is delivered$/m);
  const written = record(e).slice(before);
  assert.deepEqual(written.filter((x) => x.do === 'card.edit' || x.do.startsWith('change')), [], 'no write of its own turns the text: the landing does');
  const land = written.find((x) => x.do === 'batch.land');
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax', 'an invoice shows the rate']);
  const ch = e.json(['show', 'C1']);
  assert.equal(ch.state, 'in force');
  assert.equal(ch.travels.inForce.at, land.at);
  assert.match(e.ok(['show', 'C1']), /^in force since \d{4}-\d{2}-\d{2}: requirement 2 reads its text, and it is proven as a requirement is delivered$/m);
  assert.equal(e.json(['show', '2']).column, 'agreed', 'in force, not proven yet: its new criterion waits for a look after the landing');
  e.ok(['see', '4', '--note', 'the rate is there', '--by', 'tester']);
  e.ok(['see', '2', '--note', 'tax and rate on an invoice', '--by', 'tester']);
  assert.equal(e.json(['show', '2']).column, 'delivered');
}));

test('a card that joins the change holds it on its way until that card lands too', withEnv({}, (e) => {
  board(e);
  delivered(e);
  under(e, '2.1');
  under(e, '2.1');
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'stawka']);
  names(e, 4, '2.2');
  assert.match(e.ok(['edit', '2', '--with', '5']), /^cards? 5 joins C1, travelling with cards 4 5; on its way: 0 of 2 cards landed \(waits for 4\)$/m);
  names(e, 5, '2.2');
  assert.match(e.ok(['show', 'C1']), /^on its way: 0 of 2 cards landed \(waits for 4 5\)$/m);
  e.ok(['done', '4', '--note', 'built']);
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax'], 'a card that names its criterion is still to land');
  assert.match(e.ok(['show', '2']), /being changed, 1 of 2 cards of C1 landed: the earlier text holds/);
  e.ok(['done', '5', '--note', 'built']);
  assert.equal(record(e).at(-1).do, 'card.done', 'no hand mark turns the text');
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax', 'an invoice shows the rate']);
}));

test('while some of its cards have landed the requirement reads being changed, k of n, and a criterion the change touches does not read not met', withEnv({}, (e) => {
  const suite = script(e, 'suite.mjs', `import fs from 'node:fs';
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => l.split(' ')) : [];
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + all.map(([n, o]) => '<testcase classname="s" name="' + n + '">' + (o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = all.some(([, o]) => o === 'failed') ? 1 : 0;
`);
  e.board('g', ['--check', `fast=${suite}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  commitFile(e.dir, 'results.txt', 'tax passed\nrate passed\n', 'results');
  top(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--plain', 'Tax.', '--c', '[run] the tax shows', '--c', '[run] the rate shows', '--words', 'agreed']);
  e.ok(['probe', '2', '--test', 'tax', '--criterion', '1']);
  e.ok(['probe', '2', '--test', 'rate', '--criterion', '2']);
  under(e, '2.1');
  under(e, '2.1');
  e.ok(['edit', '2', '--replace-c', '[run] the tax shows in every currency', '--replace-c', '[run] the rate shows', '--with', '3', '--with', '4', '--words', 'każda waluta']);
  commitFile(e.dir, 'results.txt', 'tax failed\nrate failed\n', 'results');
  e.run(['run', 'fast']);
  let show = e.ok(['show', '2']);
  assert.match(show, /^ {2}1\. pending: \[run\] the tax shows: .*"tax" failed .* · not met while defect \d+ is open on it$/m, 'with nothing of the change landed the text in force is judged as it is');
  e.ok(['done', '3', '--note', 'euro']);
  e.run(['run', 'fast']);
  show = e.ok(['show', '2']);
  assert.match(show, /^requirement: agreed · being changed, 1 of 2 cards of C1 landed: the earlier text holds · /m);
  assert.match(show, /^ {2}1\. pending: \[run\] the tax shows: .* · being changed by C1, 1 of 2 cards landed: not read as not met until it comes into force$/m);
  assert.match(show, /^ {2}2\. pending: \[run\] the rate shows: .*"rate" failed .* · not met while defect \d+ is open on it$/m, 'a criterion the change keeps is judged as before');
  assert.match(show, /^being changed, 1 of 2: C1, the criteria of requirement 2/m);
}));

test('a revert of the landing that brought a card of a change in force takes it out of force in its own write; one not yet in force counts back and keeps the card', withEnv({}, (e) => {
  board(e);
  delivered(e);
  under(e, '2.1');
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--with', '4', '--words', 'stawka']);
  names(e, 4, '2.2');
  landHere(e, 4, 'rate.txt');
  assert.equal(e.json(['show', 'C1']).state, 'in force');
  const before = record(e).length;
  assert.match(e.ok(['revert', 'B1', '--why', 'not wanted']), /^B1 reverted at/m);
  const written = record(e).slice(before);
  assert.deepEqual(written.filter((x) => x.do === 'card.edit' || x.do.startsWith('change')), [], 'the revert itself turns the text back');
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax']);
  assert.equal(e.json(['show', '2']).column, 'delivered', 'the earlier text judges again, on its earlier proof');
  const ch = e.json(['show', 'C1']);
  assert.equal(ch.state, 'on its way');
  assert.deepEqual(ch.travels.cards, [4]);
  assert.equal(ch.travels.outs.length, 1);
  assert.match(e.ok(['show', 'C1']), /^in force from \d{4}-\d{2}-\d{2}, out of force on \d{4}-\d{2}-\d{2}: B1 that brought a card of it was reverted$/m);
  assert.equal(e.json(['show', '4']).column, 'ready');

  under(e, '2.1');
  e.ok(['edit', '2', '--with', '5']);
  names(e, 5, '2.2');
  assert.match(landHere(e, 4, 'rate2.txt'), /^C1 on its way: 1 of 2 cards landed; the earlier text of requirement 2 holds$/m);
  assert.match(e.ok(['show', '2']), /being changed, 1 of 2 cards of C1 landed/);
  e.ok(['revert', 'B2', '--why', 'not yet']);
  assert.match(e.ok(['show', '2']), /a change on its way: C1, 0 of 2 cards landed/);
  assert.deepEqual(e.json(['show', 'C1']).travels.cards, [4, 5], 'the card returns with its change');
  assert.equal(e.json(['show', '4']).column, 'ready');
}));

test('dropping the last card drops the change only when none of its cards has landed', withEnv({}, (e) => {
  board(e);
  delivered(e);
  under(e, '2.1');
  under(e, '2.1');
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--with', '4', '--with', '5', '--words', 'stawka']);
  names(e, 4, '2.2');
  names(e, 5, '2.2');
  assert.match(e.ok(['drop', '5', '--why', 'not needed', '--words', 'bez sum']), /^C1 on its way: 0 of 1 card landed \(waits for 4\)$/m);
  const last = e.ok(['drop', '4', '--why', 'no rate after all', '--words', 'bez stawki']);
  assert.match(last, /^C1 dropped with it: its last card 4 was dropped while none of its cards had landed; the earlier text of requirement 2 holds$/m);
  assert.equal(e.json(['show', 'C1']).state, 'dropped');
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax']);
}));

test('the owner\'s drop of a card of a partly landed change is refused unless his words choose to narrow the text to what landed or to revert what landed', withEnv({}, (e) => {
  board(e);
  delivered(e);
  under(e, '2.1');
  under(e, '2.1');
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--add-c', '[see] the totals show the rate', '--with', '4', '--with', '5', '--words', 'stawka']);
  names(e, 4, '2.2');
  names(e, 5, '2.3');
  landHere(e, 4, 'rate.txt');
  const bare = e.run(['drop', '5', '--why', 'not needed', '--words', 'bez sum']);
  assert.equal(bare.code, 1, bare.all);
  assert.match(bare.err, /card 5 builds C1, a change to requirement 2, and 1 of its 2 cards landed \(4\): that part is in the product, so the change does not go with the card, and the owner's words choose one of two ways; nothing is recorded/);
  assert.match(bare.err, /narrow the promise to what landed, .*minions drop 5 --why "not needed" --words "<his exact words>" --narrow --replace-c "<each criterion as it reads with what landed>"; or revert what landed: the earlier text holds, and the change drops once minions revert B1 --why "…": minions drop 5 --why "not needed" --words "<his exact words>" --revert/);
  assert.equal(e.json(['show', '5']).column, 'ready');
  const dropC = e.run(['change', 'drop', 'C1', '--why', 'x', '--words', 'w']);
  assert.equal(dropC.code, 1, dropC.all);
  assert.match(dropC.err, /C1 is partly in the product: 1 of 2 of its cards landed \(4\)/);

  const narrowed = e.ok(['drop', '5', '--why', 'not needed', '--words', 'zawęź do tego, co weszło', '--narrow', '--replace-c', '[see] an invoice shows the tax', '--replace-c', '[see] an invoice shows the rate']);
  assert.match(narrowed, /^C1 in force now, narrowed to what landed: requirement 2 reads its text$/m);
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax', 'an invoice shows the rate']);
}));

test('the owner chooses to revert what landed: the change never comes into force and drops once its landed parts are reverted', withEnv({}, (e) => {
  board(e);
  delivered(e);
  under(e, '2.1');
  under(e, '2.1');
  e.ok(['edit', '2', '--add-c', '[see] an invoice shows the rate', '--with', '4', '--with', '5', '--words', 'stawka']);
  names(e, 4, '2.2');
  names(e, 5, '2.2');
  landHere(e, 4, 'rate.txt');
  const out = e.ok(['drop', '5', '--why', 'not needed', '--words', 'cofnij to', '--revert']);
  assert.match(out, /^C1 never comes into force: it drops once what landed of it is reverted: minions revert B1 --why "…"$/m);
  assert.deepEqual(criteria(e, 2), ['an invoice shows the tax']);
  e.ok(['revert', 'B1', '--why', 'the owner chose to revert it']);
  assert.equal(e.json(['show', 'C1']).state, 'dropped');
  assert.match(e.ok(['show', 'C1']), /^dropped by \S+ on \S.*: its landed parts were reverted, as the owner chose when he dropped its card: the earlier text holds$/m);
}));

test('add --kind requirement --with <card> files a new requirement that holds no text in force until its card lands', withEnv({}, (e) => {
  board(e);
  requirement(e, 'invoices add up');
  under(e, '2.1');
  const out = e.ok(['add', 'invoices show the rate', '--kind', 'requirement', '--from', '1', '--plain', 'The rate shows.', '--c', '[see] an invoice shows the rate', '--with', '3', '--words', 'stawka']);
  assert.match(out, /^C1 filed: requirement 4 is new, travelling with card 3: it holds no text in force until it comes into force\. It comes into force by itself/m);
  assert.deepEqual(e.json(['show', '3']).links.from, [2, 4]);
  names(e, 3, '4.1');
  assert.deepEqual(e.json(['show', '3']).links.from, [4]);
  assert.match(e.ok(['show', '4']), /^requirement: agreed · on its way with C1: no text in force until it comes in, 0 of 1 cards landed/m);
  assert.match(breaksOf(read(e), { breaks: { requirement: 4, quote: 'an invoice shows the rate' } }).problem, /^requirement 4 is on its way with C1: it holds no text in force until the last of its cards lands, and nothing breaks it meanwhile/);
  landHere(e, 3, 'rate.txt');
  assert.equal(e.json(['show', 'C1']).state, 'in force');
  assert.match(e.ok(['show', '4']), /^requirement: agreed · 1 card came from it/m);
  e.ok(['see', '3', '--note', 'rate there', '--by', 'tester']);
  e.ok(['see', '4', '--note', 'an invoice shows the rate', '--by', 'tester']);
  assert.equal(e.json(['show', '4']).column, 'delivered');
}));

test('the release gate does not read a criterion a partly landed change touches as no longer proven, and a reviewer of its landed card reads the earlier text', withEnv({}, (e) => {
  board(e);
  listsResults(e);
  commitFile(e.dir, 'results.txt', 'passed the tax\n', 'the tax line');
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--plain', 'Tax.', '--c', '[run] the tax test passes', '--words', 'agreed']);
  e.ok(['probe', '2', '--test', 'the tax', '--criterion', '1']);
  under(e, '2.1');
  e.ok(['done', '3', '--note', 'built']);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  e.run(['gate']);
  assert.equal(e.json(['show', '2']).column, 'delivered');
  under(e, '2.1');
  under(e, '2.1');
  e.ok(['edit', '2', '--replace-c', '[run] the tax test passes in every currency', '--add-c', '[see] the receipt shows it', '--with', '4', '--with', '5', '--words', 'każda waluta']);
  names(e, 4, '2.2');
  commitFile(e.dir, 'other.txt', 'x\n', 'another commit');
  const runs = () => record(e).filter((x) => x.do === 'run' && x.asked).length;
  const ran = runs();
  const before = e.run(['gate']);
  assert.doesNotMatch(before.out, /no longer proven/, before.out);
  assert.equal(runs(), ran, 'the gate runs no test of a delivered requirement again');
  landHere(e, 4, 'euro.txt');
  commitFile(e.dir, 'results.txt', 'failed the tax\n', 'the tax line in euro');
  const gate = e.run(['gate']);
  assert.match(gate.out, /^fast .*: green at /m, 'the check ran at the tip and lists the result as failed');
  assert.doesNotMatch(gate.out, /no longer proven/, gate.out);

  const review = e.ok(['review', '--debt', '--by', 'console']);
  const label = review.match(/^(V\d+) open/m)[1];
  const brief = e.ok(['brief', label]);
  assert.match(brief, /^- requirement 2 · invoices show the tax {3}\[delivered\] · cards here: 4\n {3}1\. \[run:fast\] the tax test passes$/m);
  assert.doesNotMatch(brief, /every currency/);
}));
