import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';
import { unbacked, unbackedText } from '../lib/door.mjs';
import { fold } from '../lib/state.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);

// picks by the words a question shares with each option
const MODEL = `
const fs = require('fs');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
const words = (t) => new Set(String(t).toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3).map((w) => w.replace(/s$/, '')));
const answers = {};
for (const [id, q] of Object.entries(req.questions)) {
  if ('inside' in q.criteria) {
    answers[id] = { choice: 'inside', probabilities: { inside: 0.95 } };
    continue;
  }
  const asked = words(q.instructions);
  const probabilities = {};
  for (const [k, text] of Object.entries(q.criteria)) {
    const shared = [...words(text)].filter((w) => asked.has(w) && !['requirement', 'project', 'branch'].includes(w)).length;
    probabilities[k] = k === 'none' ? 0.05 : Math.round((0.1 + 0.2 * shared) * 1000) / 1000;
  }
  const choice = Object.entries(probabilities).sort((x, y) => y[1] - x[1])[0][0];
  answers[id] = { choice, probabilities };
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 100, output_tokens: 1 } }));
`;

// a tree: 1 the shop holds 2 invoices (one criterion) and 3 receipts (one criterion)
function tree(e) {
  e.ok(['init', 'a shop that sells', ...words]);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up']);
  owner(e, ['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints for each sale']);
}

const column = (e, no) => e.json(['show', String(no)]).column;
const count = (e) => e.events().length;

test('a defect enters work under the criterion it breaks or naming the card that caused it; nothing else lets the lead\'s intake take it in, and a defect that says the text is wrong is no work', withEnv({}, (e) => {
  tree(e);
  e.older(['add', 'sell a thing', '--from', '2', '--c', '[see] sold', '--plain', 'Selling.', ...words]);
  e.older(['add', 'totals off by a cent', '--kind', 'defect', '--caused-by', '4', '--c', '[see] totals right', '--plain', 'Sumy nie zgadzają się o grosz.']);
  assert.match(e.ok(['accept', '5', '--note', 'a buyer meets it at checkout', '--line', 'Wzięte.']), /^accepted 5: ready/m, 'the card that caused it backs it');
  owner(e, ['add', 'a side job', '--for', 'owner', '--plain', 'Zadanie poboczne.']);
  e.older(['add', 'totals off by two cents', '--kind', 'defect', '--from', '6', '--c', '[see] totals right', '--plain', 'Sumy nie zgadzają się o dwa grosze.']);
  assert.equal(column(e, 7), 'ideas');
  const before = count(e);
  const bare = e.run(['accept', '7', '--note', 'a buyer meets it at checkout', '--line', 'Wzięte.']);
  assert.equal(bare.code, 1);
  assert.match(bare.all, /defect 7 has no agreed requirement behind it/);
  assert.match(bare.all, /three doors for a defect:\n {2}1\. it breaks a criterion of a text in force: .* accept 7 --under 2\.<criterion> --note "…" --line "…"/);
  assert.match(bare.all, / {2}2\. nothing written covers it, and a person using the product would plausibly meet it: .* otherwise it stays a proposal: no work and no question/);
  assert.match(bare.all, / {2}3\. it says the text is wrong: that is a proposed change to the text, which waits for the owner, and no work/);
  assert.equal(count(e), before);

  assert.match(e.run(['accept', '7', '--under', '2.4', '--note', 'n', '--line', 'l']).all, /requirement 2 has criteria 1 to 1, got 4; nothing is recorded/);
  assert.match(e.run(['accept', '7', '--under', '1.1', '--note', 'n', '--line', 'l']).all, /requirement 1 only holds others/);
  assert.match(e.run(['accept', '4', '--under', '2.1', ...words]).all, /a task or an idea stands under the requirement it builds or keeps/);
  const taken = e.ok(['accept', '7', '--under', '2.1', '--note', 'a buyer meets it at checkout', '--line', 'Wzięte.']);
  assert.match(taken, /^accepted 7: ready/m);
  assert.match(taken, /^7 stands under criterion 1 of requirement 2 \(invoices add up\), which it breaks: "every invoice total adds up"$/m);
  const shown = e.ok(['show', '7']);
  assert.match(shown, /^breaks criterion 1 of requirement 2: "every invoice total adds up"$/m);
  assert.match(shown, /^place in the tree: requirement 2 \(invoices add up\), in the branch of 1 \(the shop\) · put under it by lead/m);

  e.older(['add', 'a cent lost on refunds', '--kind', 'defect', '--c', '[see] refunds exact', '--plain', 'Grosz ginie.']);
  assert.equal(column(e, 8), 'ideas', 'a defect filed without his words waits until something backs it');
  assert.match(e.run(['accept', '8', ...words]).all, /defect 8 has no agreed requirement behind it/, 'his words do not back it');
  assert.equal(column(e, 8), 'ideas');

  const b = fold(e.events());
  const arguing = { id: 'x', kind: 'defect', from_cards: [], argues: { ref: b.find('card', 2).id, quote: 'every invoice total adds up' }, probes: [] };
  const why = unbacked(b, arguing);
  assert.equal(why.kind, 'argues');
  assert.match(unbackedText(b, { ...arguing, no: 9 }, why), /^defect 9 says a text is wrong: that is a proposed change to the text, not work$/);
}));

test('a board with no tree refuses nothing until the owner answers its first item, which appears once it holds work; next and the page say its work cannot be traced; a board he takes out stays out', withEnv({}, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  assert.equal(e.json(['owner']).trace, null, 'a board with no work asks nothing');
  assert.doesNotMatch(e.ok(['next']), /cannot be traced/);
  owner(e, ['add', 'a till', '--c', '[see] a till', '--plain', 'Kasa.']);
  assert.equal(column(e, 1), 'ready', 'nothing is refused before he answers');
  e.ok(['add', 'a fault', '--kind', 'defect', '--c', '[see] fixed', '--plain', 'Usterka.']);
  assert.match(owner(e, ['accept', '2']), /^accepted 2: ready/m);
  const item = e.json(['owner']).trace;
  assert.ok(item, 'the first item appears once the board holds work');
  assert.deepEqual(e.json(['owner']).waiting, [], 'it holds nothing, so it stands apart from what waits on him');
  assert.match(e.ok(['owner']), /^the board's first question, which holds nothing until you answer: the work on this board cannot be traced/m);
  assert.deepEqual(item.say.map((x) => x.said), ['trace: start', 'trace: out']);
  assert.match(item.told.join(' '), /The work on this board cannot be traced to what the product promises: the board has no list of promises yet\. If you start one, it begins from the goal you gave the board: a shop that sells\./);
  assert.match(e.ok(['next']), /^this board's work cannot be traced: it has no requirement tree, so no card shows what the product promises it serves; nothing is held for it until the owner answers whether to start one from the goal \(.* trace start --words "<his exact words>"\) or to take the board out \(.* trace out --words "<his exact words>"\)$/m);

  assert.notEqual(e.run(['trace', 'out']).code, 0, 'the answer is his');
  assert.match(owner(e, ['trace', 'out']), /^this board is out: its work is not traced to requirements, nothing is held for it, and it does not ask again/m);
  assert.equal(e.json(['owner']).trace, null);
  assert.match(e.ok(['next']), /^this board is out of the rule that work stands under a requirement: the owner took it out on \d{4}-\d{2}-\d{2} \("tak"\)/m);
  owner(e, ['add', 'another till', '--c', '[see] a till', '--plain', 'Kasa druga.']);
  assert.equal(column(e, 3), 'ready', 'a board he took out stays out');
}));

test('his start agrees a top requirement from the goal, under which the session proposes what the product already does, and from then the door holds the board\'s work', withEnv({}, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  owner(e, ['add', 'a till', '--c', '[see] a till', '--plain', 'Kasa.']);
  const started = owner(e, ['trace', 'start']);
  assert.match(started, /^this board traces its work from now: requirement 2 \(a shop that sells\) is the top of its tree, agreed by his words; the session proposes under it what the product already does, and his yes agrees each$/m);
  assert.equal(e.json(['show', '2']).column, 'agreed');
  assert.match(e.ok(['next']), /^this board traces its work since the owner started it on \d{4}-\d{2}-\d{2}, and its tree has no branch yet: write under requirement 2 what the product already does/m);
  assert.equal(column(e, 1), 'ready', 'a card taken in before stays where it is');
  e.older(['add', 'a second till', '--c', '[see] a till', '--plain', 'Kasa druga.']);
  assert.equal(column(e, 3), 'ideas', 'from his start, a card with no agreed requirement behind it waits in Ideas');
  e.ok(['add', 'the till takes cash', '--kind', 'requirement', '--from', '2', '--plain', 'Kasa przyjmuje gotówkę.', '--c', '[see] cash is taken']);
  assert.equal(e.run(['accept', '4', '--note', 'written from what the product does']).code, 1, 'the session only proposes it');
  assert.match(owner(e, ['accept', '4']), /^accepted 4: agreed/m);
  e.ok(['home', '3', '4']);
  assert.match(owner(e, ['accept', '3']), /^accepted 3: ready/m);
  assert.equal(e.json(['trace']).state, 'on');
}));
