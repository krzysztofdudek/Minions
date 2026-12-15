import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';
import { unbacked, unbackedText } from '../lib/door.mjs';
import { fold } from '../lib/state.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';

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

test('the lead\'s accept refuses a task or an idea with no agreed requirement behind it, prints the offers and the three ways to mend, and records nothing; in a set the backed cards go in and the others are named; the owner\'s words back no card with nothing behind it', withEnv({}, (e) => {
  tree(e);
  e.ok(['set', 'sift.cmd', script(e, 'model.cjs', MODEL), ...words]);
  const filed = e.ok(['add', 'invoice totals round each line', '--c', '[see] each line rounds', '--plain', 'Lines round.']);
  assert.match(filed, /^it waits in Ideas: card 4 has no agreed requirement behind it/m, 'a card with no agreed requirement behind it waits in Ideas');
  const before = count(e);
  const r = e.run(['accept', '4', '--note', 'n', '--line', 'l']);
  assert.equal(r.code, 1);
  assert.match(r.all, /card 4 has no agreed requirement behind it: work enters Ready only under a requirement it builds or keeps; nothing is recorded/);
  assert.match(r.all, /offered by the decision model \(not proof\): criterion 1 of requirement 2 \(invoices add up\)/);
  assert.match(r.all, /three ways to mend it:\n {2}1\. put it under a requirement that already promises it: .* home 4 2/);
  assert.match(r.all, / {2}2\. bring the change to a requirement with it, which the same yes of the owner agrees: .* edit 2 --add-c "<criterion>" --with 4/);
  assert.match(r.all, / {2}3\. bring a new requirement with it, which the same yes agrees: .* add "<what the product will promise>" --kind requirement --from <branch> .* --with 4/);
  assert.equal(count(e), before, 'a refusal records nothing');
  assert.equal(column(e, 4), 'ideas');

  owner(e, ['add', 'print the footer', '--from', '3', '--c', '[see] the footer prints', '--plain', 'A footer.']);
  assert.equal(column(e, 5), 'ready', 'a card cut from an agreed requirement is backed, so his words at filing take it in');
  e.ok(['add', 'a receipt in colour', '--kind', 'idea', '--from', '3', '--c', '[see] colour', '--plain', 'Colour.']);
  e.ok(['add', 'a weather widget', '--kind', 'idea', '--c', '[see] weather', '--plain', 'Weather.']);
  const set = owner(e, ['accept', '6', '7']);
  assert.match(set, /^accepted 6: ready/m);
  assert.match(set, /^6 was an idea and is a task now: an idea is never work$/m);
  assert.match(set, /^not accepted, with no agreed requirement behind it: 7$/m, "the owner's words do not back the card with nothing behind it");
  assert.equal(e.json(['show', '6']).kind, 'task');
  assert.equal(column(e, 7), 'ideas');

  e.ok(['home', '4', '2']);
  assert.match(e.ok(['accept', '4', '--note', 'n', '--line', 'l']), /^accepted 4: ready/m, 'once it stands under a requirement, the same accept takes it in');
}));

test('one yes of the owner agrees a card and the new requirement it brings, or the change of a requirement it builds; the lead cannot take such a card in', withEnv({}, (e) => {
  tree(e);
  e.ok(['add', 'refunds', '--c', '[see] a refund is paid', '--plain', 'Refunds.']);
  e.ok(['add', 'refunds are paid back', '--kind', 'requirement', '--from', '1', '--plain', 'Money comes back.', '--c', '[see] a refund is paid back', '--with', '4']);
  const both = owner(e, ['accept', '4']);
  assert.match(both, /^accepted 4 5: ready, agreed/m);
  assert.match(both, /^requirement 5 agreed with the same words, with the card that builds it$/m);
  assert.equal(column(e, 5), 'agreed');

  e.ok(['add', 'round half up', '--c', '[see] a half cent rounds up', '--plain', 'Halves round up.']);
  e.ok(['edit', '2', '--add-c', '[see] a half cent rounds up', '--with', '6']);
  const r = e.run(['accept', '6', '--note', 'x']);
  assert.notEqual(r.code, 0, 'only the owner\'s words agree the change, so the lead does not take its card in');
  const change = owner(e, ['accept', '6']);
  assert.match(change, /^accepted 6: ready/m);
  assert.match(change, /^C\d+ agreed with the same words: on its way/m);
}));

test('a defect enters work under the criterion it breaks or naming the card that caused it; nothing else lets the lead\'s intake take it in, and a defect that says the text is wrong is no work', withEnv({}, (e) => {
  tree(e);
  owner(e, ['add', 'sell a thing', '--from', '2', '--c', '[see] sold', '--plain', 'Selling.']);
  e.ok(['add', 'totals off by a cent', '--kind', 'defect', '--caused-by', '4', '--c', '[see] totals right', '--plain', 'Sumy nie zgadzają się o grosz.']);
  assert.match(e.ok(['accept', '5', '--note', 'a buyer meets it at checkout', '--line', 'Wzięte.']), /^accepted 5: ready/m, 'the card that caused it backs it');
  owner(e, ['add', 'a side job', '--for', 'owner', '--plain', 'Zadanie poboczne.']);
  e.ok(['add', 'totals off by two cents', '--kind', 'defect', '--from', '6', '--c', '[see] totals right', '--plain', 'Sumy nie zgadzają się o dwa grosze.']);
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

  e.ok(['add', 'a cent lost on refunds', '--kind', 'defect', '--c', '[see] refunds exact', '--plain', 'Grosz ginie.']);
  assert.equal(column(e, 8), 'ideas', 'a defect filed without his words waits until something backs it');
  assert.match(e.run(['accept', '8', ...words]).all, /defect 8 has no agreed requirement behind it/, 'his words do not back it');
  assert.equal(column(e, 8), 'ideas');

  const b = fold(e.events());
  const arguing = { id: 'x', kind: 'defect', from_cards: [], argues: { ref: b.find('card', 2).id, quote: 'every invoice total adds up' }, probes: [] };
  const why = unbacked(b, arguing);
  assert.equal(why.kind, 'argues');
  assert.match(unbackedText(b, { ...arguing, no: 9 }, why), /^defect 9 says a text is wrong: that is a proposed change to the text, not work$/);
}));

test('the intake brings a missing criterion or requirement only in a branch set to decide and with the write-up, which the owner sees as decided without him and which is counted apart', withEnv({}, (e) => {
  tree(e);
  owner(e, ['add', 'sell a thing', '--from', '2', '--c', '[see] sold', '--plain', 'Selling.']);
  e.ok(['add', 'a half cent is lost', '--kind', 'defect', '--caused-by', '4', '--c', '[see] halves kept', '--plain', 'Pół grosza ginie.']);
  e.ok(['edit', '2', '--add-c', '[see] a half cent rounds half up']);
  const told = ['--about', 'Przy płatności ginęło pół grosza na rachunku.', '--decided', 'Dopisałem, że pół grosza zaokrągla się w górę.', '--means', 'Rachunki będą się zgadzać co do grosza.'];
  const shut = e.run(['change', 'apply', 'C1', '--note', 'a buyer paying a half cent meets it', ...told]);
  assert.equal(shut.code, 1);
  assert.match(shut.all, /requirement 2 stands in a branch that is written only, as every branch is until the owner sets it: outside a branch set to decide, only his words bring a criterion it misses; nothing is recorded/);
  owner(e, ['branch', '1', 'decide']);
  assert.match(e.run(['change', 'apply', 'C1', '--note', 'a buyer paying a half cent meets it', '--about', 'x']).all, /--decided, what was decided, does not stand/);
  const applied = e.ok(['change', 'apply', 'C1', '--note', 'a buyer paying a half cent meets it', ...told]);
  assert.match(applied, /^C1 applied in the owner's place, with its write-up: 1 criterion brought into requirement 2 in a branch set to decide/m);
  assert.match(e.ok(['accept', '5', '--under', '2.2', '--note', 'a buyer paying a half cent meets it', '--line', 'Wzięte.']), /^accepted 5: ready/m);

  e.ok(['add', 'gift cards', '--kind', 'requirement', '--from', '1', '--plain', 'Karty podarunkowe działają.', '--c', '[see] a gift card pays']);
  const agreed = e.ok(['accept', '6', '--note', 'a buyer with a gift card meets it', '--about', 'Karta podarunkowa nie działała przy kasie.', '--decided', 'Dopisałem wymaganie, że karta płaci.', '--means', 'Kupujący z kartą zapłacą bez kłopotu.']);
  assert.match(agreed, /^decided in the owner's place, with its write-up/m);
  e.ok(['add', 'a receipt is late', '--kind', 'defect', '--caused-by', '4', '--c', '[see] on time', '--plain', 'Paragon się spóźnia.']);
  assert.match(e.run(['accept', '7', '--under', '3.1', '--note', 'x', '--line', 'l', '--about', 'a', '--decided', 'b', '--means', 'c']).all, /they go with the session agreeing a requirement in a branch set to decide/);

  const own = e.ok(['owner']);
  assert.match(own, /^what you are promised, written in your place for a fault a person using the product would meet \(2\):$/m);
  assert.match(own, /^- requirement 6, new · by lead, /m);
  assert.match(own, /^- 1 criterion added to requirement 2 \(C1\) · by lead, /m);
  assert.match(own, /^ {2}what was decided: Dopisałem, że pół grosza zaokrągla się w górę\.$/m);
  assert.deepEqual(e.json(['requirements']).agreed, { words: 3, intake: { requirements: 1, criteria: 1 }, session: 0 });
  assert.match(e.ok(['requirements']), /^agreed by the owner's words: 3 requirements · brought by the intake in his place: 1 requirement and 1 criterion · written by the session from what the product does: 0 requirements$/m);
}));

test('acceptance at filing takes in only a card already backed: his words, a rule that accepts and an open intake leave an unbacked card in Ideas', withEnv({}, (e) => {
  tree(e);
  owner(e, ['decide', 'every defect goes in', '--scope', 'all', '--accepts', 'kind:defect']);
  e.ok(['add', 'a fault nobody placed', '--kind', 'defect', '--c', '[see] fixed', '--plain', 'Coś nie działa.']);
  assert.equal(column(e, 4), 'ideas', 'the rule lets in only what stands under a requirement');
  owner(e, ['set', 'intake', 'open']);
  e.ok(['add', 'a task nobody placed', '--c', '[see] done', '--plain', 'Zadanie.']);
  assert.equal(column(e, 5), 'ideas');
  e.ok(['add', 'a task under receipts', '--from', '3', '--c', '[see] done', '--plain', 'Zadanie pod paragonami.']);
  assert.equal(column(e, 6), 'ready', 'a card already backed is taken in at filing as before');
}));

test('an idea with no agreed requirement behind it waits in Ideas, and the owner\'s list offers him only to put it away, while a backed idea gets his accept: his words do not back it', withEnv({}, (e) => {
  tree(e);
  const filed = e.ok(['add', 'a weather widget', '--kind', 'idea', '--c', '[see] weather', '--plain', 'Weather.']);
  assert.match(filed, /^it waits in Ideas: idea 4 has no agreed requirement behind it/m);
  e.ok(['add', 'a receipt in colour', '--kind', 'idea', '--from', '3', '--c', '[see] colour', '--plain', 'Colour.']);
  const waiting = (no) => e.json(['owner']).waiting.find((x) => String(x.name) === String(no));
  assert.match(waiting(4).cmd, /drop 4 --why "…" --words/);
  assert.match(waiting(5).cmd, /accept 5 --words/);
}));

test('his own task and work that is shown or recorded pass the door, and making an accepted card his own or shown is an act of the console, refused to anyone else', withEnv({}, (e) => {
  tree(e);
  owner(e, ['add', 'call the supplier', '--for', 'owner', '--plain', 'Zadzwoń.']);
  assert.equal(column(e, 4), 'owner');
  owner(e, ['add', 'a mock of the till', '--result', 'show', '--c', '[see] shown', '--plain', 'Makieta.']);
  assert.equal(column(e, 5), 'ready');
  owner(e, ['add', 'a note of prices', '--result', 'record', '--c', '[see] written', '--plain', 'Notatka.']);
  assert.equal(column(e, 6), 'ready');
  owner(e, ['add', 'print the footer', '--from', '3', '--c', '[see] the footer prints', '--plain', 'A footer.']);
  assert.match(e.run(['edit', '7', '--result', 'show', '--by', 'agentA']).all, /changing where the result of card 7 goes is the console's: this call comes from agentA/);
  assert.match(e.run(['edit', '7', '--for', 'owner', '--by', 'agentA']).all, /making card 7 the owner's own task is the console's: this call comes from agentA/);
  assert.match(e.ok(['edit', '7', '--result', 'show']), /^7 edited: result, on/m);
  assert.deepEqual([e.events().at(-1).by, e.events().at(-1).words], ['lead', undefined]);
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
  assert.match(e.json(['board']).trace.text, /^This board has no requirement tree, so its work cannot be traced to what the product promises\. It asks you whether to start one from its goal or to take the board out; until you answer, nothing is held for it\.$/);

  assert.notEqual(e.run(['trace', 'out']).code, 0, 'the answer is his');
  assert.match(owner(e, ['trace', 'out']), /^this board is out: its work is not traced to requirements, nothing is held for it, and it does not ask again/m);
  assert.equal(e.json(['owner']).trace, null);
  assert.match(e.ok(['next']), /^this board is out of the rule that work stands under a requirement: the owner took it out on \d{4}-\d{2}-\d{2} \("tak"\)/m);
  assert.match(e.json(['board']).trace.text, /^You took this board out on \d{4}-\d{2}-\d{2}: its work is not traced to what the product promises\.$/);
  owner(e, ['add', 'another till', '--c', '[see] a till', '--plain', 'Kasa druga.']);
  assert.equal(column(e, 3), 'ready', 'a board he took out stays out');
}));

test('his start agrees a top requirement from the goal in a branch set to decide, and from then the door holds the board\'s work', withEnv({}, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  owner(e, ['add', 'a till', '--c', '[see] a till', '--plain', 'Kasa.']);
  const started = owner(e, ['trace', 'start']);
  assert.match(started, /^this board traces its work from now: requirement 2 \(a shop that sells\) is the top of its tree, agreed by his words, and its branch is set to decide/m);
  assert.equal(e.json(['show', '2']).column, 'agreed');
  assert.match(e.ok(['branch', '2']), /decide/);
  assert.match(e.ok(['next']), /^this board traces its work since the owner started it on \d{4}-\d{2}-\d{2}, and its tree has no branch yet: write under requirement 2 what the product already does/m);
  assert.equal(column(e, 1), 'ready', 'a card taken in before stays where it is');
  e.ok(['add', 'a second till', '--c', '[see] a till', '--plain', 'Kasa druga.']);
  assert.equal(column(e, 3), 'ideas', 'from his start, a card with no agreed requirement behind it waits in Ideas');
  e.ok(['add', 'the till takes cash', '--kind', 'requirement', '--from', '2', '--plain', 'Kasa przyjmuje gotówkę.', '--c', '[see] cash is taken']);
  assert.match(e.ok(['accept', '4', '--note', 'written from what the product does']), /^accepted 4: agreed/m);
  e.ok(['home', '3', '4']);
  assert.match(owner(e, ['accept', '3']), /^accepted 3: ready/m);
  assert.equal(e.json(['trace']).state, 'on');
}));

test('an ideas call an earlier version left open is no longer made: its brief only closes it, and it takes nothing in', withEnv({}, (e) => {
  tree(e);
  owner(e, ['add', 'invoice totals', '--from', '2', '--c', '[see] the total shows', '--plain', 'Totals show.']);
  e.ok(['done', '4', '--note', 'built']);
  e.ok(['add', 'a total rounds twice', '--kind', 'defect', '--caused-by', '4', '--plain', 'An invoice total rounds twice, so a customer pays a cent too much.']);
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  const lead = openLead(ctx, 'ideas', null, { key: 'ideas', cards: [ctx.board().cardOf('5').id] });
  const brief = e.ok(['brief', `L${lead.no}`]);
  assert.match(brief, /^The engine no longer makes this kind of call: what it was raised for is for whoever leads the board\.$/m);
  assert.match(brief, new RegExp(`^- close the call: minions lead L${lead.no} --note "no longer made"$`, 'm'));
  assert.doesNotMatch(brief, /accept <|--line/);
}));

test('a board that traces from init refuses his trace start, since it traces already; its tree grows from the requirements he agrees, and a card goes under one of them', withEnv({ traces: true }, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  assert.match(e.run(['trace', 'start', ...words]).all, /^minions: this board traces its work already, since \d{4}-\d{2}-\d{2}; nothing is recorded$/m);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', '--c', '[see] the shop works']);
  owner(e, ['add', 'the till takes cash', '--kind', 'requirement', '--from', '1', '--plain', 'Kasa przyjmuje gotówkę.', '--c', '[see] cash is taken']);
  e.ok(['add', 'a till', '--c', '[see] a till', '--plain', 'Kasa.']);
  assert.equal(column(e, 3), 'ideas', 'a card with no agreed requirement behind it waits in Ideas');
  e.ok(['home', '3', '2']);
  assert.match(owner(e, ['accept', '3']), /^accepted 3: ready/m);
  assert.equal(e.json(['trace']).state, 'on');
}));
