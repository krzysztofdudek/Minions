import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile, wtOf, script } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';
import { proposals } from '../../lib/moves.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const column = (e, no) => e.thing(no).column;
const lastNo = (e) => e.json(['list', 'cards']).cards.at(-1).no;

const HELD = /blocked by:? no agreed requirement behind it/;
const behind = new Map();

function early(e, title) {
  const leaf = e.leaf(title);
  const no = Number(e.ok(['add', '--under', `${leaf}.1`, '--area', title.split(' ')[0], '--tag', 'rel', ...words]).match(/^(\d+) /m)[1]);
  behind.set(no, leaf);
  return no;
}

// the requirement is dropped while its card is ready, which leaves the card with none behind it
function unback(e, nos) {
  for (const no of nos) owner(e, ['drop', String(behind.get(no)), '--why', 'no longer promised']);
}

function refused(e, args, re) {
  let r;
  assert.equal(e.wrote(() => { r = e.run(args); }), false, `${args.join(' ')} records nothing`);
  assert.notEqual(r.code, 0, `${args.join(' ')} is refused`);
  assert.match(r.all, re, args.join(' '));
  return r.all;
}

const ctxOf = (e) => engineCtx(e.dir, e.env());

test('a card with no agreed requirement behind it is held at the hand-out, whoever accepted it: dispatch refuses it and the engine reads it held; it is still closed like any other, cards in work finish as they are, and requirements counts both as worked without one', withEnv({}, (e) => {
  e.board('a shop that sells');
  owner(e, ['set', 'engine.tags', 'rel']);
  const held = early(e, 'held card');
  const working = early(e, 'working card');
  const out = e.ok(['dispatch', String(working)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  unback(e, [held, working]);

  assert.equal(column(e, held), 'ready');
  assert.match(e.ok(['show', String(held)]), HELD);
  const b = ctxOf(e).board();
  assert.ok(b.blocked(b.cardOf(String(held))), 'the lead and the engine read it held');
  assert.ok(!proposals(b, { every: true }).some((x) => x.cards.some((c) => c.no === held)), 'the engine proposes no batch with it');
  refused(e, ['dispatch', String(held)], new RegExp(`card ${held} has no agreed requirement behind it.*: .*the owner's words alone take no card there: it stays in Ready; nothing is recorded`));
  assert.doesNotMatch(e.ok(['owner']), /waits for a requirement before anyone works it/);
  assert.equal(e.json(['owner']).unbacked, undefined);
  refused(e, ['add', 'a thing already done', '--done', '--note', 'made', ...words], /a card that changes the product holds no text of its own/);

  const wt = wtOf(out);
  commitFile(wt, 'working.txt', 'working\n', 'working');
  assert.match(e.run(['report', batch, '--done', 'all'], { cwd: wt }).all, new RegExp(`^${batch} landed at `, 'm'), 'a card in work when the rule arrived lands as it is');
  assert.equal(column(e, working), 'checking');
  assert.doesNotMatch(e.ok(['show', String(working)]), /requirement behind it/, 'nothing holds it for a requirement: it waits only for its look');

  e.ok(['done', String(held), '--note', 'by hand']);
  assert.equal(column(e, held), 'checking', 'closing it done is not refused');
  assert.match(e.ok(['requirements']), new RegExp(`^worked with no requirement behind them: 2 cards \\(${held} ${working}\\)$`, 'm'), 'his words that took them in back neither');
}));

test('every way back brings a card to Ready, where it meets the blocker of a card with no agreed requirement behind it until a requirement backs it: reopen, return, cancel, revert, a sync from an older tool, take and requirements import; and the last backing is not taken back', withEnv({}, (e) => {
  e.board('a shop that sells');
  const dropped = early(e, 'dropped card');
  const returned = early(e, 'returned card');
  const cancelled = early(e, 'cancelled card');
  const reverted = early(e, 'reverted card');
  owner(e, ['drop', String(dropped), '--why', 'not now']);
  e.ok(['done', String(returned), '--note', 'by hand']);
  const opened = e.ok(['dispatch', String(cancelled)]).match(/^(B\d+) open: /m)[1];
  const landing = e.ok(['dispatch', String(reverted)]);
  const rb = landing.match(/^(B\d+) open: /m)[1];
  commitFile(wtOf(landing), 'reverted.txt', 'reverted\n', 'reverted');
  assert.match(e.run(['report', rb, '--done', 'all'], { cwd: wtOf(landing) }).all, new RegExp(`^${rb} landed at `, 'm'));
  unback(e, [dropped, returned, cancelled, reverted]);
  const wall = (no, how) => {
    assert.equal(column(e, no), 'ready', `${how} brings it back to Ready`);
    const b = ctxOf(e).board();
    assert.ok(b.blockers(b.cardOf(String(no))).some((x) => x.kind === 'unbacked'), `${how} brings it to the blocker until a requirement backs it`);
  };

  owner(e, ['reopen', String(dropped), '--why', 'wanted after all']);
  wall(dropped, 'reopen');
  owner(e, ['return', String(returned)]);
  wall(returned, 'return');
  e.ok(['cancel', opened, '--why', 'start again']);
  wall(cancelled, 'cancel');
  e.ok(['revert', rb, '--why', 'take it out']);
  wall(reverted, 'revert');

}));

test('a fix for a check red on the target is handed out at once with nothing behind it, lands and closes', withEnv({}, (e) => {
  e.board('a shop that sells', e.passing('node -e "process.exit(require(\'fs\').existsSync(\'broken\')?1:0)"'));
  owner(e, ['set', 'runner.worker.cmd', 'node -e 0 {prompt}']);
  owner(e, ['engine', 'on']);
  owner(e, ['engine', 'off']);
  const menu = e.card('the menu', '[run] green', ['--area', 'menu']);
  commitFile(e.dir, 'broken', 'x\n', 'break it');
  const first = e.ok(['dispatch', String(menu)]);
  commitFile(wtOf(first), 'menu.txt', 'menu\n', 'menu');
  assert.match(e.run(['report', first.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wtOf(first) }).all, /red on main by itself/);
  const filed = e.json(['list', 'cards']).cards.filter((x) => /is red by itself/.test(x.title)).at(-1);
  assert.ok(filed, 'the red check on the target filed a card');
  const no = filed.no;
  assert.deepEqual(e.thing(no).links.from, [], 'the record gives it nothing to stand under');
  assert.equal(column(e, no), 'ready', 'it goes to work at once');
  const out = e.ok(['dispatch', String(no)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  const wt = wtOf(out);
  git(wt, 'rm', '-q', 'broken');
  git(wt, 'commit', '-q', '-m', 'mend it');
  assert.match(e.run(['report', batch, '--done', 'all'], { cwd: wt }).all, new RegExp(`^${batch} landed at `, 'm'));
  assert.equal(column(e, no), 'done', 'it closes with nothing behind it');
  assert.match(e.ok(['requirements']), new RegExp(`^worked with no requirement behind them: 1 card \\(${no}\\)$`, 'm'));
}));

// a suite that writes a JUnit report: each line of results.txt in the folder it runs in is a test and its outcome; given names, it runs only those it has
const SUITE = `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
const cases = named.length ? all.filter((c) => named.includes(c.n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = cases.some((c) => c.o === 'failed') ? 1 : 0;
`;

function suiteBoard(e) {
  const cmd = script(e, 'suite.mjs', SUITE);
  e.board('a shop that sells', ['--check', `fast=${cmd}`]);
  owner(e, ['set', 'checks.fast.outcomes', 'junit out/junit.xml']);
  owner(e, ['set', 'checks.fast.only', `${cmd} {tests}`]);
  owner(e, ['set', 'runner.worker.cmd', 'node -e 0 {prompt}']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
}

function named(e, title, from, tests) {
  owner(e, ['add', title, '--kind', 'requirement', '--from', String(from), '--plain', `${title}.`, '--c', `[run] ${title}`]);
  const no = lastNo(e);
  if (tests) e.ok(['probe', String(no), ...tests.flatMap((t) => ['--test', t]), '--criterion', '1']);
  return no;
}

test('at the first start under the rule, a requirement agreed before with every named test green at the tip and no open card is in force, and the others are listed for the lead a branch at a time', withEnv({}, (e) => {
  suiteBoard(e);
  commitFile(e.dir, 'results.txt', 'tax passed\nrounding failed\nfooter passed\n', 'results');
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  const top = lastNo(e);
  owner(e, ['add', 'invoices', '--kind', 'requirement', '--from', String(top), '--plain', 'Invoices.']);
  const invoices = lastNo(e);
  const proven = named(e, 'invoices show the tax', invoices, ['tax']);
  const red = named(e, 'invoices round each line', invoices, ['rounding']);
  const untested = named(e, 'invoices carry a number', invoices, null);
  owner(e, ['add', 'receipts', '--kind', 'requirement', '--from', String(top), '--plain', 'Receipts.']);
  const receipts = lastNo(e);
  const busy = named(e, 'receipts carry a footer', receipts, ['footer']);
  const bold = Number(e.ok(['add', '--under', `${busy}.1`, ...words]).match(/^(\d+) /m)[1]);
  e.run(['run', 'fast']);
  assert.equal(e.thing(proven).first_day, null, 'nothing marks the rule before the first start');

  const on = owner(e, ['engine', 'on']);
  assert.match(on, /^the rule that work stands under an agreed requirement holds from now \(main at [0-9a-f]{7}\): cards in work finish as they are; 1 requirement agreed before it is in force, with every named test green at the tip and no open card; 3 others are listed for the lead, 2 branches, one at a time$/m);
  const marked = e.ok(['requirements', '--first-day']);
  owner(e, ['engine', 'off']);
  assert.doesNotMatch(owner(e, ['engine', 'on']), /the rule that work stands under an agreed requirement holds from now/);
  assert.equal(e.ok(['requirements', '--first-day']), marked, 'the first start is marked once');

  assert.match(e.ok(['show', String(proven)]), /^first day: agreed before the rule took hold, and in force: every named test green at the tip, no open card$/m);
  assert.match(e.ok(['show', String(red)]), /^first day: agreed before the rule took hold, and listed for the lead: the tests of criterion 1 are red at the tip \(R\d+\)$/m);
  assert.match(e.ok(['show', String(untested)]), /^first day: .*listed for the lead: criterion 1 names no test$/m);
  assert.match(e.ok(['show', String(busy)]), new RegExp(`^first day: .*listed for the lead: card ${lastNo(e)} cut from it is open$`, 'm'));

  const list = e.ok(['requirements', '--first-day']);
  assert.match(list, /^agreed before the rule took hold on \d{4}-\d\d-\d\d: 1 requirement in force, 3 others for the lead in 2 branches; the owner is asked nothing$/m);
  assert.match(list, new RegExp(`^branch ${invoices} \\(invoices\\): 2 requirements$`, 'm'));
  assert.match(list, new RegExp(`^${red} · invoices round each line · the tests of criterion 1 are red at the tip`, 'm'));
  assert.match(list, new RegExp(`^then: ${receipts} \\(1\\)$`, 'm'));
  assert.doesNotMatch(list, new RegExp(`^${busy} · `, 'm'), 'one branch at a time');
  assert.doesNotMatch(e.ok(['next']), /agreed before the rule/, 'the list of the first day stays in requirements --first-day, out of next');
  assert.deepEqual(e.json(['requirements', '--first-day', String(receipts)]).listed.map((x) => x.requirements.map((r) => r.card)), [[busy]]);

  owner(e, ['add', 'invoices show the date', '--kind', 'requirement', '--from', String(invoices), '--plain', 'Dates.', '--c', '[run] dated']);
  assert.equal(e.json(['show', String(lastNo(e))]).first_day, null, 'a requirement agreed after the rule took hold is not read for the first day');
}));

test('commits on the target that no card brought, and a pull request merged outside, read not integrated at the next landing and at the gate, and a backed card that adopts them mends it', withEnv({}, (e) => {
  e.board('a shop that sells');
  owner(e, ['set', 'runner.worker.cmd', 'node -e 0 {prompt}']);
  commitFile(e.dir, 'before.txt', 'before\n', 'made before the rule');
  owner(e, ['engine', 'on']);
  assert.doesNotMatch(e.run(['gate']).all, /not integrated/, 'commits from before the rule are not counted');

  commitFile(e.dir, 'hand.txt', 'by hand\n', 'made by hand');
  git(e.dir, 'checkout', '-q', '-b', 'outside');
  commitFile(e.dir, 'pr.txt', 'from a pull request\n', 'a pull request');
  git(e.dir, 'checkout', '-q', 'main');
  git(e.dir, 'merge', '-q', '--no-ff', '-m', 'merge the pull request', 'outside');
  const gate = e.run(['gate']).all;
  assert.match(gate, /2 commits not integrated/);
  assert.match(gate, /^not integrated: 2 commits on main that no card brought, since the rule that work stands under a requirement took hold \([0-9a-f]{7} [0-9a-f]{7}\)$/m);

  const out = e.ok(['dispatch', String(e.card('the menu', '[see] a menu', ['--area', 'menu']))]);
  commitFile(wtOf(out), 'menu.txt', 'menu\n', 'menu');
  const landed = e.run(['report', out.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wtOf(out) }).all;
  assert.match(landed, /^not integrated: 2 commits on main that no card brought/m, 'the next landing names them');

  const since = landed.match(/--since ([0-9a-f]{12})$/m)[1];
  const adopt = e.card('adopt the hand work', '[see] adopted');
  e.ok(['land', '--here', String(adopt), '--since', since]);
  assert.doesNotMatch(e.run(['gate']).all, /not integrated/, 'once a backed card adopts them, nothing is left outside');
}));

const numberOf = (out) => out.match(/^(\d+) /m)[1];
const fileCard = (e, ...args) => numberOf(e.ok(['add', ...args]));

// requirement 1 the shop holds 2 invoices and 3 receipts, each with one criterion
function shop(e) {
  e.board('a shop that sells');
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up']);
  owner(e, ['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints for each sale']);
}

test('the lead\'s accept refuses a task or an idea with no agreed requirement behind it, prints the offers and the three ways to mend, and records nothing; in a set the backed cards go in and the others are named; the owner\'s words back no card with nothing behind it', withEnv({}, (e) => {
  shop(e);
  const req = fileCard(e, 'refunds are paid', '--kind', 'requirement', '--from', '1', '--plain', 'Money comes back.', '--c', '[see] a refund is paid');
  const filed = e.ok(['add', '--under', `${req}.1`]);
  const card = numberOf(filed);
  assert.match(filed, new RegExp(`^it waits in Ideas: card ${card} has no agreed requirement behind it`, 'm'), 'a card with no agreed requirement behind it waits in Ideas');
  let r;
  assert.equal(e.wrote(() => { r = e.run(['accept', card, '--note', 'n', '--line', 'l']); }), false, 'a refusal records nothing');
  assert.equal(r.code, 1);
  assert.match(r.all, new RegExp(`card ${card} has no agreed requirement behind it \\(requirement ${req} is proposed, not agreed\\): work enters Ready only under a requirement it builds or keeps; nothing is recorded`));
  assert.match(r.all, new RegExp(`it reads as what requirement ${req} would promise: .* accept ${req} ${card} `));
  assert.match(r.all, new RegExp(`it stands under what it names: .* edit ${card} --under 2\\.<criterion>`));
  assert.equal(column(e, card), 'ideas');
  const backed = fileCard(e, '--under', '3.1', '--words', 'tak');
  assert.equal(column(e, backed), 'ready', 'a card cut from an agreed requirement is backed, so his words at filing take it in');
  const colour = fileCard(e, '--kind', 'idea', '--under', '3.1', '--again');
  const widget = fileCard(e, '--kind', 'idea', '--under', `${req}.1`, '--again');
  const set = owner(e, ['accept', colour, widget]);
  assert.match(set, new RegExp(`^accepted ${colour}: ready`, 'm'));
  assert.match(set, new RegExp(`^${colour} was an idea and is a task now: an idea is never work$`, 'm'));
  assert.match(set, new RegExp(`^not accepted, with no agreed requirement behind it: ${widget}$`, 'm'));
  assert.equal(e.json(['show', colour]).kind, 'task');
  assert.equal(column(e, widget), 'ideas');
  e.ok(['edit', card, '--under', '2.1']);
  assert.match(e.ok(['accept', card, '--note', 'n', '--line', 'l']), new RegExp(`^accepted ${card}: ready`, 'm'));
}));

test('one yes of the owner agrees a card and the new requirement it brings, or the change of a requirement it builds; the lead cannot take such a card in', withEnv({}, (e) => {
  shop(e);
  e.ok(['add', '--under', '1']);
  e.ok(['add', 'refunds are paid back', '--kind', 'requirement', '--from', '1', '--plain', 'Money comes back.', '--c', '[see] a refund is paid back', '--with', '4']);
  const both = owner(e, ['accept', '4']);
  assert.match(both, /^accepted 4 5: ready, agreed/m);
  assert.match(both, /^requirement 5 agreed with the same words, with the card that builds it$/m);
  assert.equal(column(e, 5), 'agreed');
  e.ok(['add', '--under', '2']);
  e.ok(['edit', '2', '--add-c', '[see] a half cent rounds up', '--with', '6']);
  const r = e.run(['accept', '6', '--note', 'x']);
  assert.notEqual(r.code, 0);
  const change = owner(e, ['accept', '6']);
  assert.match(change, /^accepted 6: ready/m);
  assert.match(change, /^C\d+ agreed with the same words: on its way/m);
}));

test('change apply and adding a criterion to an agreed requirement without the owner\'s words are refused: the lead only proposes the change, and his words apply it', withEnv({}, (e) => {
  shop(e);
  owner(e, ['add', '--under', '2.1']);
  assert.match(e.ok(['edit', '2', '--add-c', '[see] a half cent rounds half up']), /^C1 proposed: the criteria of requirement 2 \(invoices add up\)\. Nothing of it holds until it is applied/m);
  assert.equal(e.json(['show', '2']).evidence.length, 1);
  const told = ['--about', 'a', '--decided', 'b', '--means', 'c'];
  assert.match(e.run(['change', 'apply', 'C1', ...told]).all, /^minions: change has no option --about, --decided, --means; nothing is recorded$/m);
  const shut = e.run(['change', 'apply', 'C1']);
  assert.equal(shut.code, 1, shut.all);
  assert.match(shut.all, /^minions: C1 is the owner's: it changes the text of an agreed requirement; nothing is recorded$/m);
  assert.equal(e.json(['show', '2']).evidence.length, 1);
  e.ok(['edit', '3', '--add-c', '[see] a receipt names the shop']);
  assert.match(e.ok(['show', '3']), /^requirement: agreed · changed since agreed/m);
  assert.match(e.run(['accept', '3']).all, /only proposes a requirement: agreeing requirement 3 takes the owner's words; nothing is recorded/);
  assert.match(e.ok(['show', '3']), /^requirement: agreed · changed since agreed/m);
  assert.match(owner(e, ['change', 'apply', 'C1']), /^C1 applied$/m);
  assert.equal(e.json(['show', '2']).evidence.length, 2);
  assert.match(e.ok(['add', '--kind', 'defect', '--under', '2.2', '--test', 'a half cent is lost']), /^5 ready \(defect under criterion 2 of requirement 2/m);
  e.ok(['add', 'gift cards', '--kind', 'requirement', '--from', '1', '--plain', 'Karty podarunkowe działają.', '--c', '[see] a gift card pays']);
  const agreed = e.run(['accept', '6', '--note', 'a buyer with a gift card meets it']);
  assert.equal(agreed.code, 1, agreed.all);
  assert.match(agreed.all, /only proposes a requirement: agreeing requirement 6 takes the owner's words; nothing is recorded/);
  assert.match(e.run(['accept', '6', '--note', 'x', '--line', 'l', ...told]).all, /^minions: accept has no option --about, --decided, --means; nothing is recorded$/m);
  assert.doesNotMatch(e.ok(['owner']), /written in your place/);
  assert.deepEqual(e.json(['requirements']).agreed, { words: 3, intake: { requirements: 0, criteria: 0 }, session: 0 });
  assert.doesNotMatch(e.ok(['requirements']), /brought by the intake in his place/);
}));

test('acceptance at filing takes in only a card already backed: his words, a rule that accepts and an open intake leave an unbacked card in Ideas', withEnv({}, (e) => {
  shop(e);
  const req = fileCard(e, 'refunds', '--kind', 'requirement', '--from', '1', '--plain', 'M.', '--c', '[see] refunds exact');
  owner(e, ['decide', 'every task goes in', '--scope', 'all', '--accepts', 'kind:task']);
  const a = fileCard(e, '--under', `${req}.1`, '--by', 'w9');
  assert.equal(column(e, a), 'ideas');
  owner(e, ['set', 'intake', 'open']);
  const b = fileCard(e, '--under', `${req}.1`, '--again');
  assert.equal(column(e, b), 'ideas');
  assert.equal(column(e, fileCard(e, '--under', '3.1')), 'ready');
}));

test('an idea with no agreed requirement behind it waits in Ideas, and the owner\'s list offers him only to put it away, while a backed idea waits for the lead and stands on no list of his', withEnv({}, (e) => {
  shop(e);
  const req = fileCard(e, 'refunds', '--kind', 'requirement', '--from', '1', '--plain', 'M.', '--c', '[see] refunds exact');
  const filed = e.ok(['add', '--kind', 'idea', '--under', `${req}.1`]);
  assert.match(filed, /^it waits in Ideas: idea 5 has no agreed requirement behind it/m);
  e.ok(['add', '--kind', 'idea', '--under', '3.1']);
  const waiting = (no) => e.json(['owner']).waiting.find((x) => String(x.name) === String(no));
  assert.match(waiting(5).cmd, /drop 5 --why "…" --words/);
  assert.equal(waiting(6), undefined);
  assert.match(e.ok(['next']), /in Ideas wait.* → .* accept 6 --note/);
}));

test('his own task and work that is shown or recorded pass the door, and making an accepted card his own or shown is an act of the console, refused to anyone else', withEnv({}, (e) => {
  shop(e);
  owner(e, ['add', 'call the supplier', '--for', 'owner', '--plain', 'Zadzwoń.']);
  assert.equal(column(e, 4), 'owner');
  owner(e, ['add', 'a mock of the till', '--result', 'show', '--c', '[see] shown', '--plain', 'Makieta.']);
  assert.equal(column(e, 5), 'ready');
  owner(e, ['add', 'a note of prices', '--result', 'record', '--c', '[see] written', '--plain', 'Notatka.']);
  assert.equal(column(e, 6), 'ready');
  assert.match(e.run(['edit', '6', '--result', 'show', '--by', 'agentA']).all, /changing where the result of card 6 goes is the console's: this call comes from agentA/);
  assert.match(e.run(['edit', '6', '--for', 'owner', '--by', 'agentA']).all, /making card 6 the owner's own task is the console's: this call comes from agentA/);
  assert.match(e.ok(['edit', '6', '--result', 'show']), /^6 edited: result/m);
  const cut = fileCard(e, '--under', '3.1', '--words', 'tak');
  refused(e, ['edit', cut, '--result', 'show'], new RegExp(`card ${cut} brings the code to a requirement and holds no text: a matter has words of its own, so file it as one and drop this card; nothing is recorded`));
}));

test('a board that traces from init refuses his trace start, since it traces already; its tree grows from the requirements he agrees, and a card goes under one of them', withEnv({}, (e) => {
  e.board('a shop that sells');
  assert.match(e.run(['trace', 'start', ...words]).all, /^minions: this board traces its work already, since \d{4}-\d{2}-\d{2}; nothing is recorded$/m);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', '--c', '[see] the shop works']);
  e.ok(['add', 'the till takes cash', '--kind', 'requirement', '--from', '1', '--plain', 'Kasa przyjmuje gotówkę.', '--c', '[see] cash is taken']);
  e.ok(['add', '--under', '2.1']);
  assert.equal(column(e, 3), 'ideas');
  owner(e, ['accept', '2']);
  assert.match(owner(e, ['accept', '3']), /^accepted 3: ready/m);
  assert.equal(e.json(['trace']).state, 'on');
}));

test('a card with no agreed requirement behind it is taken into work by nobody, the owner\'s words included, and goes out to nobody; the requirement he files with it lets his one yes take both in', withEnv({}, (e) => {
  shop(e);
  const early = fileCard(e, '--under', '3.1', '--words', 'tak');
  assert.equal(column(e, early), 'ready');
  owner(e, ['drop', '3', '--why', 'no receipts']);
  const req0 = fileCard(e, 'time', '--kind', 'requirement', '--from', '1', '--plain', 'T.', '--c', '[see] time');
  let refusedAdd;
  assert.equal(e.wrote(() => { refusedAdd = e.run(['add', '--under', `${req0}.1`, '--words', 'tak']); }), false);
  assert.equal(refusedAdd.code, 1, refusedAdd.all);
  assert.match(refusedAdd.all, /a task with no agreed requirement behind it is taken in by nobody, the owner's words included: work enters Ready only under a requirement it builds or keeps; nothing is recorded/);
  const filed = e.ok(['add', '--under', `${req0}.1`]);
  const clock = numberOf(filed);
  assert.match(filed, new RegExp(`^${clock} ideas, held: the owner's accept is refused until an agreed requirement stands behind it$`, 'm'));
  const refused = e.run(['accept', clock, ...words]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, new RegExp(`card ${clock} has no agreed requirement behind it .*: work enters Ready only under a requirement it builds or keeps; nothing is recorded`));
  assert.equal(column(e, clock), 'ideas');
  const out = e.run(['dispatch', early]);
  assert.equal(out.code, 1, out.all);
  assert.match(out.all, new RegExp(`card ${early} has no agreed requirement behind it.*; the owner's words alone take no card there: it stays in Ready; nothing is recorded`));
  assert.match(e.ok(['show', early]), /^blocked by: no agreed requirement behind it$/m);
  assert.doesNotMatch(e.json(['next']).moves.map((m) => m.cmd ?? '').join('\n'), new RegExp(`dispatch ${early}\\b`));
  const req = fileCard(e, 'the corner shows the time', '--kind', 'requirement', '--from', '1', '--plain', 'The time shows.', '--c', '[see] a clock shows the time', '--with', clock);
  const both = owner(e, ['accept', clock]);
  assert.match(both, new RegExp(`^accepted ${clock} ${req}: ready, agreed`, 'm'));
  e.ok(['edit', early, '--under', '2.1', ...words]);
  assert.doesNotMatch(e.ok(['show', early]), /^blocked by:/m);
}));

test('a card that travels with an agreed change giving its requirement its first criteria enters Ready on the owner\'s accept, and is no longer held', withEnv({}, (e) => {
  e.board();
  owner(e, ['add', 'the goal', '--kind', 'requirement', '--plain', 'P.']);
  owner(e, ['add', 'the requirement', '--kind', 'requirement', '--from', '1', '--plain', 'The product does it.']);
  e.ok(['add', '--under', '2']);
  e.ok(['edit', '2', '--add-c', '[see] The first criterion holds.', '--with', '3']);
  e.ok(['change', 'agree', 'C1', ...words]);
  assert.match(e.ok(['accept', '3', ...words]), /^accepted 3: ready/m);
  assert.equal(column(e, 3), 'ready');
  assert.doesNotMatch(e.ok(['show', '3']), /blocked by/);
}));
