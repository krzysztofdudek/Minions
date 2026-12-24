import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from '../board.mjs';

// The decision model reads a criterion about the tax as contradicted by the change, however unsure, and everything else as unrelated.
// Its first steps, which offer the likeliest criteria, pick by the words a question shares with each option.
const MODEL = `
const fs = require('fs');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
const words = (t) => new Set(String(t).toLowerCase().split(/[^a-z.]+/).filter((w) => w.length > 2).map((w) => w.replace(/s$/, '')));
const answers = {};
for (const [id, q] of Object.entries(req.questions)) {
  if ('narrows' in q.criteria) {
    const choice = q.instructions.includes('the tax shows') ? 'contradicts' : 'unrelated';
    answers[id] = { choice, probabilities: { [choice]: choice === 'contradicts' ? 0.05 : 0.9 } };
    continue;
  }
  const asked = words(q.instructions);
  const probabilities = {};
  for (const [k, text] of Object.entries(q.criteria)) {
    const shared = [...words(text)].filter((w) => asked.has(w) && !['requirement', 'run', 'the'].includes(w)).length;
    probabilities[k] = k === 'none' ? 0.01 : Math.round((0.1 + 0.2 * shared) * 1000) / 1000;
  }
  answers[id] = { choice: Object.entries(probabilities).sort((x, y) => y[1] - x[1])[0][0], probabilities };
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 100, output_tokens: 1 } }));
`;

// requirement 1 is the top; 2, 3 and 4 its branches; 5 hangs under 3; card 6 is cut from 3; D1 stands on 3, D2 on 2
function tree(e, cmd = null) {
  e.board('g');
  if (cmd) e.ok(['set', 'sift.cmd', cmd, '--words', 'turn the decision model on']);
  e.ok(['add', 'invoices', '--kind', 'requirement', '--words', 'the shop sells with invoices']);
  e.ok(['add', 'invoice totals', '--kind', 'requirement', '--from', '1', '--plain', 'Totals add up.', '--c', '[run] the total adds up every line', '--c', '[run] the tax shows on every invoice', '--words', 'the totals must be right']);
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--from', '1', '--plain', 'Credit notes cancel invoices.', '--c', '[run] a credit note cancels an invoice', '--c', '[run] refunds follow the `refund.currency` setting', '--words', 'credit notes as the client asked']);
  e.ok(['add', 'e-mail delivery', '--kind', 'requirement', '--from', '1', '--plain', 'Invoices go by e-mail.', '--c', '[run] the e-mail names the `refund.currency` of a refund', '--words', 'e-mail it to the customers']);
  e.ok(['add', 'partial refunds', '--kind', 'requirement', '--from', '3', '--plain', 'A credit note can cancel part of an invoice.', '--c', '[run] a partial refund cancels some lines', '--words', 'partial refunds too please']);
  e.ok(['add', '--under', '3.1', '--words', 'w']);
  e.ok(['decide', 'refunds go back the way they came', '--scope', 'card:3', '--words', 'refund the same way']);
  e.ok(['decide', 'totals round per invoice', '--scope', 'card:2', '--words', 'round the invoice']);
}

// a card that names no criterion takes those its change brings; it reads as its requirement
const task = (e, requirement) => e.ok(['add', '--under', String(requirement)]);
const account = (e, label) => e.json(['show', label]).account;
const open = (e, label) => account(e, label).filter((x) => !x.answer).map((x) => x.candidate);
const stage = (e, no) => e.ok(['show', String(no)]).match(/^requirement: (\S+)/m)[1];

test('a change is not agreed while a candidate stands unanswered, and a pick of the decision model other than unrelated is one, however unsure', withEnv({}, (e) => {
  tree(e, script(e, 'model.cjs', MODEL));
  task(e, 4);
  const filed = e.ok(['edit', '4', '--add-c', '[run] the e-mail shows the tax of every invoice', '--with', '7']);
  assert.match(filed, /^its account: 0 candidates answered, \d+ unanswered: nothing agrees it until each is answered changed, narrowed, retired, or untouched with why$/m);
  const two = account(e, 'C1').find((x) => x.candidate === 2);
  assert.deepEqual(two?.from, ['model'], 'requirement 2 is found by the decision model alone');
  assert.deepEqual(two.picks.map((p) => [p.id, p.choice]), [['R2.2', 'contradicts']]);
  assert.match(e.ok(['show', 'C1']), /^ {2}requirement 2 \(invoice totals\): unanswered · the decision model reads criterion 2: contradicts it$/m);
  assert.deepEqual(account(e, 'C1').find((x) => x.candidate === 3)?.from, ['named', ...(account(e, 'C1').find((x) => x.candidate === 3).from.includes('model') ? ['model'] : [])]);

  let agree;
  const wrote = e.wrote(() => { agree = e.run(['change', 'agree', 'C1', '--words', 'yes']); });
  assert.equal(agree.code, 1, agree.all);
  assert.match(agree.err, /C1 cannot be agreed while its account leaves \d+ candidates? unanswered: requirement 2, requirement 3/);
  assert.match(agree.err, /do: write its account, then ask him with it: minions change account C1 2 3/);
  assert.match(e.ok(['show', 'C1']), /^next: answer every candidate of its account: /m, 'show asks for the account, not for his yes');
  assert.equal(e.owner().waiting.find((x) => x.name === 'C1'), undefined, 'the owner is not asked for a yes that its account refuses');
  assert.equal(wrote, false, 'nothing is recorded');

  assert.match(e.run(['change', 'account', 'C1', '1', '--as', 'untouched', '--why', 'x']).err, /1 is no candidate of C1: its account answers what its lookups and the decision model name \(requirement 2, requirement 3/);
  assert.match(e.run(['change', 'account', 'C1', '2', '--as', 'untouched']).err, /a candidate answered untouched says why: --why "…"; one reason may answer a group/);
  assert.match(e.run(['change', 'account', 'C1', '2', '--as', 'maybe', '--why', 'x']).err, /--as says what happens to each candidate: changed, narrowed, retired, untouched/);
  const changed = e.run(['change', 'account', 'C1', '2', '--as', 'changed']);
  assert.equal(changed.code, 1, changed.all);
  assert.match(changed.err, /nothing changes requirement 2: C1 answers it changed once a change does, as a part of C1 \(edit 2 … --in C1\) or as a change of its own; otherwise it is untouched, with why/);

  const all = open(e, 'C1');
  const group = e.ok(['change', 'account', 'C1', ...all.map(String), '--as', 'untouched', '--why', 'the e-mail only repeats what the invoice already holds']);
  assert.match(group, /^C1's account: requirement 2, requirement 3.* untouched: the e-mail only repeats what the invoice already holds$/m, 'one reason answers the group');
  assert.match(group, /^C1's account answers every candidate: one question to the owner with what it changes; his yes agrees it: /m);
  assert.deepEqual(open(e, 'C1'), []);
  assert.match(e.ok(['change', 'agree', 'C1', '--words', 'yes']), /^C1 agreed: on its way: /m);
}));

test('the parts of a change answer what they change, narrow or retire; words it was filed with agree it once its account answers the rest', withEnv({}, (e) => {
  tree(e);
  task(e, 3);
  task(e, 2);
  const filed = e.ok(['edit', '3', '--add-c', '[run] a refund names its days', '--with', '7', '--words', 'yes']);
  assert.match(filed, /^C1 is not agreed yet: its account leaves 3 candidates unanswered \(requirement 4, requirement 5, D1\); the owner's words it was filed with are kept, and they agree it in the write that answers the last one$/m);
  assert.match(e.ok(['show', 'C1']), /waits for its account: the owner's words it was filed with agree it once every candidate is answered/);
  assert.equal(e.owner().waiting.find((x) => x.name === 'C1'), undefined, 'it waits on whoever drafted it, not on him');
  assert.match(e.run(['change', 'agree', 'C1', '--words', 'yes']).err, /C1 is agreed by the owner's words it was filed with once its account answers every candidate: 3 still unanswered/);

  assert.match(e.ok(['change', 'account', 'C1', '4', '5', '--as', 'untouched', '--why', 'they read the days from the credit note itself']), /^1 candidate still unanswered: D1$/m);
  const last = e.ok(['change', 'account', 'C1', 'D1', '--as', 'untouched', '--why', 'the way back stays the same']);
  assert.match(last, /^C1 agreed by the owner's words it was filed with \("yes"\): its account answers every candidate; on its way: /m);
  assert.deepEqual(e.json(['show', 'C1']).travels.agreed.words, 'yes');

  e.ok(['edit', '2', '--add-c', '[run] totals show the currency', '--with', '8']);
  assert.deepEqual(open(e, 'C2'), ['D2']);
  e.ok(['decide', 'totals round per line', '--scope', 'card:2', '--replaces', 'D2', '--in', 'C2']);
  assert.deepEqual(open(e, 'C2'), [], 'the rule part answers the rule it replaces');
  assert.match(e.ok(['show', 'C2']), /^ {2}D2 \(totals round per invoice\): changed: a part of C2 replaces it with D3$/m);
  assert.match(e.run(['change', 'account', 'C2', 'D2', '--as', 'untouched', '--why', 'x']).err, /D2 is answered by C2 itself: changed: a part of C2 replaces it with D3/);
  assert.match(e.ok(['change', 'agree', 'C2', '--words', 'yes']), /^C2 agreed/m);
}));

for (const [form, given] of [['new', { env: { MINIONS_TEST_PRESENT: '1' } }], ['old', {}]]) {
  test(`the owner's yes a change is held by stays when a new requirement that travels in it is dropped, and agrees the change once its account is answered (the ${form} form of the record)`, withEnv(given, (e) => {
    tree(e);
    task(e, 3);
    assert.match(e.ok(['edit', '3', '--add-c', '[run] a refund names its days', '--with', '7', '--words', 'yes']), /^C1 is not agreed yet: /m);
    const joined = e.ok(['add', 'the credit note goes by e-mail', '--kind', 'requirement', '--from', '3', '--plain', 'The credit note goes by e-mail.', '--c', '[see] it goes', '--in', 'C1', '--words', 'yes']).match(/^(\d+) /m)[1];
    e.ok(['drop', joined, '--why', 'not now', '--words', 'yes']);
    assert.doesNotMatch(e.ok(['add', 'sweep the yard', '--result', 'record', '--plain', 'The yard is swept.', '--why', 'so']), /reads otherwise now/);
    assert.match(e.ok(['show', 'C1']), /the owner's words it was filed with agree it once every candidate is answered/);
    const last = e.ok(['change', 'account', 'C1', ...open(e, 'C1').map(String), '--as', 'untouched', '--why', 'the days are only shown']);
    assert.match(last, /^C1 agreed by the owner's words it was filed with \("yes"\): its account answers every candidate/m);
  }));
}

test('a requirement its change answers keeps its agreement under the new text; only the owner\'s own edit of a text above leaves one stale', withEnv({}, (e) => {
  tree(e);
  task(e, 3);
  e.ok(['edit', '3', '--add-c', '[run] a refund names its days', '--with', '7', '--words', 'yes']);
  e.ok(['change', 'account', 'C1', '4', '5', 'D1', '--as', 'untouched', '--why', 'the days are only shown']);
  e.ok(['done', '7', '--note', 'built']);
  assert.equal(e.json(['show', 'C1']).state, 'in force');
  assert.match(e.ok(['show', '3']), /a refund names its days/);
  assert.equal(stage(e, 5), 'agreed', 'named untouched under the changed text, it is not stale');

  e.ok(['edit', '3', '--plain', 'Credit notes cancel invoices, wholly or in part.']);
  e.ok(['change', 'account', 'C2', '4', '5', 'D1', '--as', 'untouched', '--why', 'the plain line says what the criteria say']);
  const applied = e.ok(['change', 'apply', 'C2', '--words', 'yes']);
  assert.match(applied, /^answered in its account, so not stale: 5$/m);
  assert.doesNotMatch(applied, /stale now/);
  assert.equal(stage(e, 5), 'agreed');

  const own = e.ok(['edit', '3', '--plain', 'Credit notes cancel invoices and say why.', '--words', 'my change']);
  assert.match(own, /^stale now, agreed under the earlier text of requirement 3: 5;/m, 'the owner\'s own edit carries no account');
  assert.equal(stage(e, 5), 'stale');
}));

test('the owner\'s list holds one item per change: what the product promises today, what it will promise, what else it alters and the cards under it', withEnv({}, (e) => {
  tree(e);
  task(e, 3);
  e.ok(['edit', '3', '--add-c', '[run] a refund names its days', '--with', '7']);
  e.ok(['add', 'refund days screen', '--kind', 'requirement', '--from', '3', '--plain', 'The credit note screen shows the days of a refund.', '--c', '[see] the screen shows the days', '--in', 'C1']);
  e.ok(['decide', 'refunds go back the way they came, within their days', '--scope', 'card:3', '--replaces', 'D1', '--in', 'C1']);
  e.ok(['change', 'account', 'C1', ...open(e, 'C1').map(String), '--as', 'untouched', '--why', 'the days are only shown']);

  const waiting = e.owner().waiting;
  const c1 = waiting.filter((x) => x.kind === 'change');
  assert.deepEqual(c1.map((x) => x.name), ['C1'], 'one item for the change');
  assert.equal(waiting.find((x) => x.name === '8'), undefined, 'the requirement it brings is in the same item, not an idea of its own');
  const it = c1[0];
  assert.equal(it.today, 'Credit notes cancel invoices.');
  assert.equal(it.will, null, 'its line for the owner stays');
  assert.deepEqual(it.alters, ['requirement 8 is new', 'D1 is replaced by D3: "refunds go back the way they came, within their days"']);
  assert.deepEqual(it.builds, [7]);
  assert.deepEqual(it.cards, [7]);
  assert.match(it.line, / · also: requirement 8 is new; D1 is replaced by D3: .* · built by cards 7$/);
  assert.ok(it.told.includes('A change to a requirement you agreed: Credit notes cancel invoices.'), it.told.join('\n'));
  assert.ok(it.told.includes('It also changes 1 other promise and 1 rule of yours.'), it.told.join('\n'));
  assert.ok(it.told.includes('The work that builds it: Credit notes cancel invoices.'), it.told.join('\n'));
  assert.ok(it.told.includes('It comes into force once all of that work has landed.'), it.told.join('\n'));
}));

test('a change that brings a new requirement is one item that takes his words, and a new branch at the two top levels is never agreed by the session', withEnv({}, (e) => {
  tree(e);
  task(e, 1);
  const filed = e.ok(['add', 'returns', '--kind', 'requirement', '--from', '1', '--plain', 'Customers can return what they bought.', '--c', '[see] a return is taken in', '--with', '7']);
  assert.match(filed, /^C1 filed: requirement 8 is new/m);
  e.ok(['add', 'return labels', '--kind', 'requirement', '--from', '8', '--plain', 'A return comes with a label to print.', '--c', '[see] the label prints', '--in', 'C1']);

  const items = e.owner().waiting;
  assert.equal(items.find((x) => x.name === '8'), undefined, 'the new requirement is told in its change, not as an idea');
  assert.equal(items.find((x) => x.name === '9'), undefined);
  const it = items.find((x) => x.name === 'C1');
  assert.equal(it.today, null);
  assert.equal(it.will, 'Customers can return what they bought.');
  assert.deepEqual(it.branches, [8]);
  assert.match(it.cmd, /^minions accept 8 --read [0-9a-f]{8} --words "…"$/);
  assert.ok(it.told.includes('A new promise, not agreed yet: Customers can return what they bought.'), it.told.join('\n'));
  assert.ok(it.told.includes('Nothing promises this today.'), it.told.join('\n'));
  assert.ok(it.told.includes('It starts a new part of your requirements near the top, which only your words agree: Customers can return what they bought.'), it.told.join('\n'));
  assert.ok(it.told.includes('It also changes 1 other promise and 0 rules of yours.'), it.told.join('\n'));

  const session = e.run(['accept', '8']);
  assert.equal(session.code, 1, session.all);
  assert.match(session.err, /only proposes a requirement: agreeing requirement 8 takes the owner's words; nothing is recorded/);
  assert.match(e.ok(['accept', '8', '--words', 'yes, returns']), /^accepted 8/m);
  assert.ok(e.json(['show', 'C1']).travels.agreed, 'his yes on the requirement agrees its change');
}));

test('a requirement a change brings is not accepted while the change\'s account leaves a candidate unanswered', withEnv({}, (e) => {
  tree(e);
  task(e, 3);
  e.ok(['add', 'refund notes', '--kind', 'requirement', '--from', '3', '--plain', 'A refund comes with a note in its currency.', '--c', '[see] the note shows the `refund.currency`', '--with', '7']);
  assert.deepEqual(open(e, 'C1'), [3, 4, 'D1'], 'the requirement above it and the one beside it name the same setting, and the rule on its branch reaches it');
  const refused = e.run(['accept', '8', '--words', 'yes']);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /C1 cannot be agreed by accepting requirement 8, which it brings, while its account leaves 3 candidates unanswered: requirement 3, requirement 4, D1/);
  e.ok(['change', 'account', 'C1', '3', '4', 'D1', '--as', 'untouched', '--why', 'the note only shows the currency']);
  assert.match(e.ok(['accept', '8', '--words', 'yes']), /^accepted 8/m);
}));
