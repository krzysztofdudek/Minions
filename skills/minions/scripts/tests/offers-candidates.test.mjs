import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script } from './helpers.mjs';

// Picks by the words a question shares with each option. It refuses for size a question of more than three options to choose from,
// and a call of more than two questions with the four picks of a change, as a model with a small window would.
const MODEL = `
const fs = require('fs');
const path = require('path');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync(path.join(__dirname, 'asked.jsonl'), JSON.stringify(req) + '\\n');
const words = (t) => new Set(String(t).toLowerCase().split(/[^a-z.]+/).filter((w) => w.length > 2).map((w) => w.replace(/s$/, '')));
const qs = Object.entries(req.questions);
const four = qs.some(([, q]) => 'narrows' in q.criteria);
const choosing = qs.find(([, q]) => !('narrows' in q.criteria) && Object.keys(q.criteria).filter((k) => k !== 'none').length > 3 && !/^c\\d+$/.test(qs[0][0]));
if ((four && qs.length > 2) || choosing) { process.stderr.write('the request is too long for the token limit\\n'); process.exit(1); }
const answers = {};
for (const [id, q] of qs) {
  if ('narrows' in q.criteria) {
    const choice = q.instructions.includes('refund.currency') ? 'contradicts' : /^D/.test(id) ? 'narrows' : 'unrelated';
    answers[id] = { choice, probabilities: { [choice]: choice === 'contradicts' ? 0.8 : 0.7 } };
    continue;
  }
  const asked = words(q.instructions);
  const probabilities = {};
  for (const [k, text] of Object.entries(q.criteria)) {
    const shared = [...words(text)].filter((w) => asked.has(w) && !['requirement', 'run', 'the'].includes(w)).length;
    probabilities[k] = k === 'none' ? 0.01 : Math.round((0.1 + 0.2 * shared) * 1000) / 1000;
  }
  const choice = Object.entries(probabilities).sort((x, y) => y[1] - x[1])[0][0];
  answers[id] = { choice, probabilities };
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 100, output_tokens: 1 } }));
`;

const asked = (e) => {
  const f = path.join(e.base, 'scripts', 'asked.jsonl');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};

// requirement 1 is the top; 2, 3 and 4 its branches; 5 hangs under 3; card 6 is cut from 3; D1 stands on 3, D2 on 2
function tree(e, cmd) {
  e.ok(['init', 'g', '--words', 'go']);
  if (cmd) e.ok(['set', 'sift.cmd', cmd, '--words', 'włącz model decyzyjny']);
  e.ok(['add', 'invoices', '--kind', 'requirement', '--words', 'the shop sells with invoices']);
  e.ok(['add', 'invoice totals', '--kind', 'requirement', '--from', '1', '--plain', 'Totals add up.', '--c', '[run] the total adds up every line', '--c', '[run] the tax shows on every invoice', '--words', 'the totals must be right']);
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--from', '1', '--plain', 'Credit notes cancel invoices.', '--c', '[run] a credit note cancels an invoice', '--c', '[run] refunds follow the `refund.currency` setting', '--words', 'credit notes as the client asked']);
  e.ok(['add', 'e-mail delivery', '--kind', 'requirement', '--from', '1', '--plain', 'Invoices go by e-mail.', '--c', '[run] the e-mail names the `refund.currency` of a refund', '--words', 'e-mail it to the customers']);
  e.ok(['add', 'partial refunds', '--kind', 'requirement', '--from', '3', '--plain', 'A credit note can cancel part of an invoice.', '--c', '[run] a partial refund cancels some lines', '--words', 'partial refunds too please']);
  e.older(['add', 'credit note screen', '--from', '3', '--c', '[see] shown', '--words', 'w']);
  e.ok(['decide', 'refunds go back the way they came', '--scope', 'card:3', '--words', 'zwrot tą samą drogą']);
  e.ok(['decide', 'totals round per invoice', '--scope', 'card:2', '--words', 'zaokrąglaj fakturę']);
}

const links = (e) => e.json(['list', 'cards']).cards.map((c) => [c.no, c.links?.from ?? null]);

test('a card filed with no origin shows the three likeliest criteria with their requirements, asked in two steps, the second halved when refused for its size; nothing is linked', withEnv({}, (e) => {
  tree(e, script(e, 'model.cjs', MODEL));
  const before = links(e);
  const filed = e.older(['add', 'the tax is missing on long invoices', '--plain', 'Long invoices lose their tax, so a business customer cannot deduct it.', '--c', '[run] a long invoice shows its tax']);
  assert.match(filed, /^sifted, card 7: the likeliest criteria: criterion 2 of requirement 2 \(0\.\d+\), criterion \d of requirement \d \(0\.\d+\), criterion \d of requirement \d \(0\.\d+\) \(\d+ tokens; not proof/m);

  const calls = asked(e);
  const homeCall = calls.find((r) => Object.keys(r.questions).includes('c7'));
  assert.deepEqual(Object.keys(homeCall.questions.c7.criteria), ['R2', 'R3', 'R4', 'none'], 'the first step asks the branch');
  const picks = calls.filter((r) => r.questions.pick);
  assert.ok(picks.length >= 3, 'the criteria of the two likeliest branches went in one call, refused for its size, then in halves');
  const options = picks.map((r) => Object.keys(r.questions.pick.criteria).filter((k) => k !== 'none'));
  assert.deepEqual(options[0], ['R2.1', 'R2.2', 'R3.1', 'R3.2', 'R5.1'], 'the options are the criteria of branches 2 and 3, the two likeliest, and of the requirements under them');
  assert.match(picks[0].questions.pick.criteria['R2.2'], /^requirement 2 \(invoice totals\): \[run\] the tax shows on every invoice$/, 'each option is the criterion with its requirement\'s line');
  assert.deepEqual(options.slice(1).flat().sort(), options[0].slice().sort(), 'the halves hold every option once');
  const sifts = e.events().filter((x) => x.do === 'sift' && x.task === 'offer');
  assert.ok(sifts.some((x) => x.refused === 'size'), 'the refused call is recorded');

  const show = e.ok(['show', '7']);
  assert.match(show, /^offered by the decision model, the likeliest criteria \(not proof: it creates, closes and changes nothing; the lead or the owner decides; minions home 7 <requirement> puts it under one\):$/m);
  assert.match(show, /^ {2}1\. criterion 2 of requirement 2 \(invoice totals\): "the tax shows on every invoice" \(0\.\d+\)$/m);
  assert.match(show, /^ {2}3\. criterion \d of requirement \d /m);
  const offers = e.json(['show', '7']).offers;
  assert.equal(offers.length, 3);
  assert.deepEqual([offers[0].requirement, offers[0].criterion, offers[0].text], [2, 2, 'the tax shows on every invoice']);

  assert.deepEqual(links(e).filter(([no]) => no <= 6), before, 'no link changed');
  assert.deepEqual(e.json(['show', '7']).links.from, [], 'the offer links nothing: card 7 came from no requirement');
  assert.equal(e.json(['home', '7']).home.behind, false, 'the model\'s place puts no requirement behind it');
  assert.ok(!e.events().some((x) => x.do === 'card.edit' && x.card === e.json(['show', '7']).id), 'nothing edited the card');

  e.older(['add', 'the screen shows the refund', '--from', '3', '--c', '[see] shown', '--words', 'w']);
  assert.ok(!e.events().filter((x) => x.do === 'sift' && x.task === 'offer').some((x) => x.on === e.json(['show', '8']).id), 'a card that came from a requirement gets no offer');
}));

test('a change lists its candidates with no model: the requirements under the changed text, those naming the same settings, the changes on their way to the same criterion and the owner\'s rules that reach it', withEnv({}, (e) => {
  tree(e, null);
  const proposed = e.ok(['edit', '3', '--add-c', '[run] a refund names its days']);
  assert.match(proposed, /^C1 proposed: the criteria of requirement 3 \(credit notes\)/m);
  assert.match(proposed, /^candidates it accounts for, found with no model: 2 requirements, 0 changes on their way and 1 rule of the owner$/m);
  assert.match(proposed, /^ {2}under a text that changes: 5 \(partial refunds\)$/m);
  assert.match(proposed, /^ {2}naming the same commands, settings or screens: 4 \(refund\.currency\)$/m);
  assert.match(proposed, /^ {2}changes on their way to the same criterion: none$/m);
  assert.match(proposed, /^ {2}rules of the owner that reach its cards or branch: D1 \(refunds go back the way they came\)$/m);
  assert.doesNotMatch(proposed, /(?<![\w-])D2(?!\w)/, 'a rule on another branch does not reach it');

  e.ok(['edit', '3', '--add-c', '[run] a refund names its bank']);
  e.ok(['edit', '3', '--plain', 'Credit notes cancel invoices in full.']);
  assert.deepEqual(e.json(['show', 'C2']).candidates, { under: [5], named: [{ card: 4, names: ['refund.currency'] }], changes: ['C1'], rules: ['D1'] });
  assert.match(e.ok(['show', 'C1']), /^ {2}changes on their way to the same criterion: C2 \(the criteria of requirement 3 \(credit notes\)\)$/m);
  assert.deepEqual(e.json(['show', 'C3']).candidates.changes, [], 'a change to the plain line meets no change to a criterion');

  const filed = e.older(['add', 'the tax is missing on long invoices', '--plain', 'Long invoices lose their tax, so a business customer cannot deduct it.', '--c', '[run] a long invoice shows its tax']);
  assert.match(filed, /^7 ideas/m, 'with the model off, filing works');
  assert.doesNotMatch(filed + e.ok(['show', '7']) + e.ok(['show', 'C1']), /sifted|offered|decision model/);
  assert.equal(e.events().filter((x) => x.do === 'sift').length, 0, 'nothing is asked');
}));

test('with the decision model on, each of the likeliest criteria and rules of a change gets one pick: the same, contradicts, narrows or unrelated; a call refused for its size is halved and nothing is linked or applied', withEnv({}, (e) => {
  tree(e, script(e, 'model.cjs', MODEL));
  const before = links(e);
  const proposed = e.ok(['edit', '3', '--add-c', '[run] a refund names its days']);
  assert.match(proposed, /^sifted, C1: it contradicts criterion 1 of requirement 4 \(0\.80\); it narrows rule D1 \(0\.70\); of \d+ criteria and rules it was asked about, the rest are unrelated; a call refused for its size was asked again in halves \(\d+ tokens in \d+ calls; not proof/m);
  const four = asked(e).filter((r) => Object.values(r.questions).some((q) => 'narrows' in q.criteria));
  const ids = four.filter((r) => Object.keys(r.questions).length <= 2).flatMap((r) => Object.keys(r.questions));
  for (const id of ['R5.1', 'R4.1', 'D1']) assert.ok(ids.includes(id), `${id} got its pick`);
  assert.ok(!ids.some((id) => id.startsWith('R3.')), 'the changed requirement is not asked against itself');
  assert.ok(four.some((r) => Object.keys(r.questions).length > 2), 'the first call held them all and was refused');
  for (const r of four) for (const q of Object.values(r.questions)) assert.deepEqual(Object.keys(q.criteria), ['same', 'contradicts', 'narrows', 'unrelated']);
  assert.match(e.ok(['show', 'C1']), /^ {2}it contradicts criterion 1 of requirement 4 \(0\.80\); it narrows rule D1 \(0\.70\); of \d+ criteria and rules it was asked about, the rest are unrelated; a call refused for its size was asked again in halves · /m);
  assert.deepEqual(e.json(['list', 'changes']).changes.map((c) => [c.label, c.state]), [['C1', 'proposed']], 'nothing applied');
  assert.deepEqual(links(e).filter(([no]) => no <= 6), before, 'no link changed');
}));
