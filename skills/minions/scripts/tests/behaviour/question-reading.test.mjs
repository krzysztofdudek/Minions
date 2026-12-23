import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, parts } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';

const NOT_PROOF = 'not proof: it creates, closes and changes nothing; the lead or the owner decides';

// reads the marks in the question's own words: [hard] goes out and cannot be undone, [easy] changes the product and can be undone, [tech] is a technical choice,
// [quiet] makes no difference he would notice, [ruled] is answered by his first rule, [weak] by it only at 0.5, [again] asks what Q1 asked, [authority] gives an agent or a session a right
const MODEL = `
const fs = require('fs');
const path = require('path');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync(path.join(__dirname, 'asked.jsonl'), JSON.stringify(req) + '\\n');
const asked = req.state.split('A question that an agent wants answered:')[1] || '';
const has = (m) => asked.includes('[' + m + ']');
const first = (id) => Object.keys(req.questions[id].criteria).find((k) => k !== 'none');
const plan = {
  kind: has('authority') ? 'authority' : has('hard') ? 'outward' : has('tech') ? 'technical' : 'product',
  differ: has('quiet') ? ['no', 0.8] : ['yes', 0.9],
  undo: has('hard') ? ['no', 0.8] : ['yes', 0.8],
  rule: has('ruled') ? [first('rule'), 0.9] : has('weak') ? [first('rule'), 0.5] : ['none', 0.9],
  prior: ['none', 0.9],
  same: has('again') ? ['Q1', 0.9] : ['none', 0.9],
};
const answers = {};
for (const id of Object.keys(req.questions)) {
  const [choice, p] = Array.isArray(plan[id]) ? plan[id] : [plan[id], 0.85];
  answers[id] = { choice, probabilities: { [choice]: p } };
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 1000, output_tokens: 5 } }));
`;

function asked(e) {
  const f = path.join(e.base, 'scripts', 'asked.jsonl');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}

const sifts = (e) => e.json(['stats']).sift?.calls ?? 0;
const shownSift = (e, q) => e.thing(q).sifted ?? [];
const questions = (e) => e.json(['list', 'questions', '--all']).questions.length;
// what a reading and a question hold that no command shows, from the board the tool reads
const fold = (e) => engineCtx(e.dir, e.env()).board();
const readings = (e) => [...fold(e).siftIdx.values()].flat().sort((a, b) => a.n - b.n);
const question = (e, no) => [...fold(e).questions.values()].find((q) => q.no === no);
const cardOf = (e, no) => [...fold(e).cards.values()].find((c) => c.no === Number(no));

function board(e, cmd) {
  e.board('the goal');
  if (cmd) e.ok(['set', 'sift.cmd', cmd, '--words', 'włącz model decyzyjny']);
  e.ok(['decide', 'every release goes out on a Monday', '--scope', 'all', '--words', 'wydania w poniedziałki']);
  return e.card('invoices add up', '[see] the total adds up', ['--words', 'make it']);
}

test('with a decision model on, a question to the owner is read once and filed either way, with its reading printed to the agent that asked', withEnv({}, (e) => {
  const card = board(e, script(e, 'model.cjs', MODEL));
  const hard = e.ok(['ask', '[hard] publish the release notes on the website now?', ...parts({ meanwhile: 'go on as planned' }), '--blocks', `${card}`]);
  assert.match(hard, /^Q1 asked to the owner: /m);
  assert.match(hard, new RegExp(`^sifted, Q1, read for the owner: yours and hard to undo · outward: it goes out or cannot be taken back \\(1,005 tokens; ${NOT_PROOF}\\)$`, 'm'));
  const [first] = readings(e);
  const q1 = question(e, 1);
  assert.equal(first.task, 'question');
  assert.equal(first.on, q1.id);
  assert.deepEqual(Object.keys(first.answers).sort(), ['differ', 'kind', 'prior', 'rule', 'undo'], 'nothing was asked before Q1, so there is no question to be the same as');
  assert.deepEqual(first.answers.kind, { choice: 'outward', p: 0.85 });
  const [req] = asked(e);
  assert.deepEqual(Object.keys(req.questions.kind.criteria), ['product', 'scope', 'outward', 'protection', 'resources', 'taste', 'conflict', 'meaning', 'authority', 'technical', 'defect', 'process']);
  assert.deepEqual(Object.keys(req.questions.rule.criteria), ['D1', 'none']);
  assert.match(req.state, /^D1: every release goes out on a Monday$/m);
  assert.match(req.state, /^"\[hard\] publish the release notes on the website now\?"$/m);
  assert.match(req.state, /^The agent recommends option 1, because it keeps the work simple\.$/m);
  assert.match(req.state, /^It is about the card: "invoices add up \(criterion 1\)" \(task\)\.$/m);

  const lines = {
    tech: 'an agent could decide this · technical: a choice of how to build, test or repair',
    quiet: 'an agent could decide this · product: you would not notice the difference',
    ruled: 'an agent could decide this · product: D1 already answers it',
    weak: 'yours and easy to undo · product: it changes what the product does',
  };
  for (const [mark, line] of Object.entries(lines)) {
    const out = e.ok(['ask', '--scope', 'once', `[${mark}] which way for the totals?`, ...parts({ meanwhile: 'go on as planned' })]);
    assert.match(out, /^Q\d+ asked to the owner: /m, mark);
    assert.ok(out.includes(`read for the owner: ${line} (1,005 tokens`), `${mark}: ${out}`);
  }
  assert.deepEqual(Object.keys(asked(e).at(-1).questions.same.criteria), ['Q1', 'Q2', 'Q3', 'Q4', 'none'], 'the questions asked before');

  const again = e.ok(['ask', '--scope', 'once', '[again] put the release notes on the website?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.match(again, /read for the owner: yours and easy to undo · product: it changes what the product does \(/, 'Q1 is not answered yet: it is one matter with it, not settled by it');
  e.ok(['answer', 'Q1', 'not yet', '--pick', '2', '--words', 'jeszcze nie']);
  const settled = e.ok(['ask', '--scope', 'once', '[again] the release notes on the website after all?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.match(settled, /read for the owner: an agent could decide this · product: asked before as Q1 \(/);

  assert.equal(sifts(e), 7, 'one call per question');
  assert.deepEqual(e.json(['list', 'questions', '--all']).questions.map((q) => q.label), ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'], 'every question is filed whatever the reading');
}));

test('owner and show Q print the reading under each waiting question, the ones that are his and hard to undo first, and stats counts them per reading', withEnv({}, (e) => {
  const card = board(e, script(e, 'model.cjs', MODEL));
  e.ok(['ask', '--scope', 'once', '[easy] show the total on the receipt?', ...parts({ meanwhile: 'go on as planned' })]);
  e.ok(['ask', '[tech] which library for the totals?', ...parts({ blocks: String(card) })]);
  e.ok(['ask', '--scope', 'once', '[hard] publish the release notes now?', ...parts({ meanwhile: 'go on as planned' })]);
  e.ok(['ask', '--scope', 'once', '[again] the total on the receipt as well?', ...parts({ meanwhile: 'go on as planned' })]);
  let owner = e.ok(['owner']);
  let items = owner.split('\n').filter((l) => /^\d+\. /.test(l));
  assert.deepEqual(items.map((l) => l.match(/^\d+\. (Q\d+)/)[1]), ['Q3', 'Q2', 'Q1', 'Q4'], 'his and hard to undo comes first, before a question that holds a card');
  assert.match(owner, /^1\. Q3: [^\n]*\n(?: {3}[^\n]*\n)*? {3}sifted: yours and hard to undo · outward: it goes out or cannot be taken back$/m);
  assert.match(owner, /^ {3}sifted: an agent could decide this · technical: a choice of how to build, test or repair$/m);
  assert.match(owner, /^ {3}sifted: yours and easy to undo · product: it changes what the product does; the same matter as Q4$/m);
  assert.match(owner, /^ {3}sifted: yours and easy to undo · product: it changes what the product does; the same matter as Q1$/m);

  e.ok(['ask', '--scope', 'once', '[hard] [again] print the total on the website too?', ...parts({ meanwhile: 'go on as planned' })]);
  owner = e.ok(['owner']);
  items = owner.split('\n').filter((l) => /^\d+\. /.test(l));
  assert.deepEqual(items.map((l) => l.match(/^\d+\. (Q\d+)/)[1]), ['Q1', 'Q3', 'Q4', 'Q5', 'Q2'], 'one matter takes the hardest reading of its questions');
  assert.match(owner, /^ {3}sifted: yours and hard to undo · product: it changes what the product does; the same matter as Q4 Q5$/m);
  const waiting = e.json(['owner']).waiting.filter((w) => w.kind === 'question');
  assert.deepEqual(waiting.map((w) => [w.label, w.sifted.level, w.sifted.reading]), [['Q1', 'sifted', 'hard'], ['Q3', 'sifted', 'hard'], ['Q4', 'sifted', 'hard'], ['Q5', 'sifted', 'hard'], ['Q2', 'sifted', 'agent']]);

  const show = e.ok(['show', 'Q3']);
  assert.match(show, new RegExp(`^sifted by the decision model \\(${NOT_PROOF}\\):$`, 'm'));
  assert.match(show, /^ {2}yours and hard to undo · outward: it goes out or cannot be taken back · \d{4}-\d{2}-\d{2}, 1,005 tokens$/m);
  assert.deepEqual(e.json(['show', 'Q3']).sifted.map((x) => [x.level, x.task]), [['sifted', 'question']]);
  assert.match(e.ok(['show', 'Q4']), /^ {2}yours and hard to undo · product: it changes what the product does; the same matter as Q1 Q5 · /m);

  e.ok(['answer', 'Q3', 'go on as planned', '--pick', '1', '--words', 'tak']);
  e.ok(['answer', 'Q1', 'only on paper receipts', '--pick', 'none', '--words', 'tylko na papierowych']);
  const stats = e.ok(['stats']);
  assert.match(stats, /^questions read by the decision model: yours and hard to undo 2 \(the owner answered 0 his own way and 1 with the recommended option, 1 open\) · yours and easy to undo 2 \(the owner answered 1 his own way and 0 with the recommended option, 1 open\) · an agent could decide this 1 \(the owner answered 0 his own way and 0 with the recommended option, 1 open\)$/m);
  assert.deepEqual(e.json(['stats']).sift.questions, { hard: { read: 2, ownWay: 0, recommended: 1, open: 1 }, easy: { read: 2, ownWay: 1, recommended: 0, open: 1 }, agent: { read: 1, ownWay: 0, recommended: 0, open: 1 } });
}));

test('with no decision model, with one that gives no answer, and for a question outside, ask prints and records what it does without one', withEnv({}, (e) => {
  board(e, null);
  const off = e.ok(['ask', '--scope', 'once', '[hard] publish now?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.equal(off.trim(), 'Q1 asked to the owner: holds nothing; meanwhile: go on as planned · the owner\'s sentence that lets it: "go on with what you recommend"');
  assert.equal(sifts(e), 0);
  assert.doesNotMatch(e.ok(['owner']), /sifted/);
  assert.doesNotMatch(e.ok(['show', 'Q1']), /sifted/);
  assert.doesNotMatch(e.ok(['stats']), /questions read/);

  e.ok(['set', 'sift.cmd', script(e, 'model.cjs', MODEL), '--words', 'włącz']);
  const lead = e.ok(['ask', '[tech] which branch?', '--to', 'lead', '--default', 'main']);
  assert.match(lead, /^Q2 asked to the lead: holds nothing; meanwhile: main\nsifted, Q2, read for the owner: an agent could decide this · technical: a choice of how to build, test or repair \(/);
  const outside = e.ok(['ask', '[hard] may we publish?', '--to', 'outside', '--who', 'the shop', '--default', 'we wait']);
  assert.equal(outside.trim(), 'Q3 asked to someone outside (the shop): holds nothing; meanwhile: we wait');
  assert.deepEqual([sifts(e), ...['Q1', 'Q2', 'Q3'].map((q) => shownSift(e, q).length)], [1, 0, 1, 0], 'a question to the lead is read as one to the owner is; one to someone outside is not');

  e.ok(['set', 'sift.cmd', script(e, 'broken.cjs', 'process.stderr.write("the gateway is off\\n"); process.exit(3);\n'), '--words', 'tak']);
  const before = [sifts(e), questions(e)];
  const failed = e.ok(['ask', '--scope', 'once', '[hard] publish today?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.equal(failed.trim(), 'Q4 asked to the owner: holds nothing; meanwhile: go on as planned · the owner\'s sentence that lets it: "go on with what you recommend"');
  assert.deepEqual([sifts(e) - before[0], questions(e) - before[1]], [1, 1], 'the question and its own sift event, nothing else');
  assert.equal(e.json(['stats']).sift.tasks.question.failed, 1);
  assert.doesNotMatch(e.ok(['owner']), /sifted/);
  assert.match(e.ok(['show', 'Q4']), /^ {2}the decision model gave no answer: the command ended with 3: the gateway is off · /m);
}));

test('a question about who may decide in his place is his and hard to undo, whatever the model answers on differ and undo', withEnv({}, (e) => {
  board(e, script(e, 'model.cjs', MODEL));
  const quiet = e.ok(['ask', '--scope', 'once', '[authority] [quiet] may the session agree the tax wording by itself?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.ok(quiet.includes(`read for the owner: yours and hard to undo · authority: who may decide in your place (1,005 tokens; ${NOT_PROOF})`), quiet);
  const undoable = e.ok(['ask', '--scope', 'once', '[authority] may the session take the release date away from the lead?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.ok(undoable.includes(`read for the owner: yours and hard to undo · authority: who may decide in your place (1,005 tokens; ${NOT_PROOF})`), undoable);
  const [first, second] = readings(e);
  assert.equal(first.answers.differ.choice, 'no', 'the model said he would not notice a difference, and the question is his anyway');
  assert.equal(second.answers.undo.choice, 'yes', 'the model said the choice could be undone in one step, and the question is hard to undo anyway');
}));

test('a question that holds a requirement waiting to be agreed, where only his words agree one, is his whatever the model answers', withEnv({}, (e) => {
  board(e, script(e, 'model.cjs', MODEL));
  const tax = e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice shows the tax.', '--c', '[see] an invoice shows the tax']).match(/^(\d+) /m)[1];
  const waiting = e.ok(['ask', '[quiet] how does the tax line read?', ...parts({ blocks: tax })]);
  assert.ok(waiting.includes(`read for the owner: yours and hard to undo · agreement: only your words agree a requirement here (1,005 tokens; ${NOT_PROOF})`), waiting);
  assert.equal(readings(e)[0].answers.differ.choice, 'no', 'the model said he would not notice a difference, and the question is his anyway');

  e.ok(['accept', tax, '--words', 'zgoda na podatek']);
  const agreed = e.ok(['ask', '[quiet] how does the agreed tax line read?', ...parts({ blocks: tax })]);
  assert.ok(agreed.includes('read for the owner: an agent could decide this · product: you would not notice the difference (1,005 tokens'), agreed);

  e.ok(['edit', tax, '--plain', 'Every invoice shows the tax rate.'], { env: { MINIONS_BY: 'lead' } });
  assert.match(e.ok(['show', tax]), /changed since agreed/);
  const changed = e.ok(['ask', '[quiet] how does the changed tax line read?', ...parts({ blocks: tax })]);
  assert.ok(changed.includes(`read for the owner: yours and hard to undo · agreement: only your words agree a requirement here (1,005 tokens; ${NOT_PROOF})`), changed);
}));

// MODEL, and it reads a part as one a stranger could not follow when that part holds [murky]
const STRANGER = MODEL.replace('const answers = {};', "const answers = {};\nfor (const id of Object.keys(req.questions).filter((k) => k.startsWith('clear_'))) plan[id] = req.questions[id].instructions.includes('[murky]') ? ['no', 0.9] : ['yes', 0.9];");
const murky = (more = {}) => parts({ meanwhile: 'go on as planned', context: 'It works the way [murky] said.', because: 'it is what [murky] does', ...more });

test('with a decision model on, a question to the owner a stranger could not follow is refused naming its parts, the third refusal for one card files it marked, and stats counts them', withEnv({}, (e) => {
  const card = String(board(e, script(e, 'model.cjs', STRANGER)));
  const receipts = String(e.card('receipts print', '[see] it prints', ['--words', 'make it']));
  const before = readings(e).length;
  const first = e.run(['ask', 'show the total on the receipt?', ...murky({ blocks: card })]);
  assert.equal(first.code, 1);
  assert.match(first.err, /the decision model read the context, the reason of this question to the owner as not understandable to a person who has read nothing of the project: say in them what each thing is/);
  assert.match(first.err, new RegExp(`This is refusal 1 of 2 for card ${card}: the third reading like this files the question marked as hard to follow for him; only the decision model's reading is recorded`));
  assert.match(first.err, /try: minions ask "show the total on the receipt\?"/);
  const added = readings(e).slice(before);
  assert.deepEqual(added.map((x) => [x.task, x.unclear]), [['stranger', ['the context', 'the reason']]], 'only the sift event is recorded');
  assert.equal(added[0].on, cardOf(e, card).id);
  const req = asked(e).at(-1);
  assert.deepEqual(Object.keys(req.questions).filter((k) => k.startsWith('clear_')), ['clear_question', 'clear_context', 'clear_option_1', 'clear_option_2', 'clear_reason']);
  assert.match(req.questions.clear_context.instructions, /^Take the context of the question: "It works the way \[murky\] said\."\. Think of a person stopped in the street, who has read nothing of this project/);
  assert.match(req.questions.clear_option_1.instructions, /"go on as planned => the work goes on that way"/);
  assert.deepEqual(Object.keys(req.questions.clear_reason.criteria), ['yes', 'no']);

  assert.match(e.run(['ask', 'show the total on the receipt?', ...murky({ context: 'It works as planned.', blocks: card })]).err, new RegExp(`read the reason of this question .* say in it what each thing is.* This is refusal 2 of 2 for card ${card}`, 's'));
  assert.equal(e.json(['list', 'questions', '--all']).questions.length, 0);
  const third = e.ok(['ask', 'show the total on the receipt?', ...murky({ blocks: card })]);
  assert.match(third, /^Q1 asked to the owner: /m);
  assert.match(third, new RegExp(`^filed marked as hard to follow: the decision model read the context, the reason as not understandable to a person who has read nothing, for the third time on card ${card}; the owner sees the mark$`, 'm'));
  assert.match(third, /^sifted, Q1, read for the owner: yours and easy to undo · product: it changes what the product does \(1,005 tokens; /m);
  const q1 = question(e, 1);
  assert.deepEqual([q1.refused, q1.unclear], [2, ['the context', 'the reason']]);
  const mark = 'hard to follow: after three tries, the decision model still read the context, the reason as not understandable to a person who has read nothing of the board';
  assert.match(e.ok(['owner']), new RegExp(`^1\\. [^\\n]*Q1: [^\\n]*\\n(?: {3}[^\\n]*\\n)*? {3}${mark}$`, 'm'));
  assert.deepEqual(e.json(['owner']).waiting.find((w) => w.label === 'Q1').unclear, ['the context', 'the reason']);
  assert.match(e.ok(['show', 'Q1']), new RegExp(`^${mark}$`, 'm'));
  assert.deepEqual(e.json(['show', 'Q1']).unclear, ['the context', 'the reason']);

  assert.match(e.run(['ask', 'print the total in bold?', ...murky({ blocks: card })]).err, new RegExp(`This is refusal 1 of 2 for card ${card}`), 'a question filed for the card starts its count again');
  const rewritten = e.ok(['ask', 'print the total in bold?', ...parts({ meanwhile: 'go on as planned' }), '--blocks', card]);
  assert.doesNotMatch(rewritten, /hard to follow/);
  const q2 = question(e, 2);
  assert.deepEqual([q2.refused, q2.unclear], [1, null]);
  assert.doesNotMatch(e.ok(['show', 'Q2']), /hard to follow/);
  assert.match(e.run(['ask', 'print the receipt twice?', ...murky({ blocks: receipts })]).err, new RegExp(`This is refusal 1 of 2 for card ${receipts}`), 'another card counts on its own');
  assert.match(e.run(['ask', '--scope', 'once', 'print the receipt twice?', ...murky()]).err, /This is refusal 1 of 2 for your questions to him that name no card/);

  assert.match(e.ok(['stats']), /^questions to the owner read as a stranger would: refused 5 · rewritten after a refusal and filed 1 · filed marked as hard to follow 1$/m);
  assert.deepEqual(e.json(['stats']).sift.strangers, { refused: 5, rewritten: 1, marked: 1 });
  assert.ok(e.json(['board']).feed.some((f) => new RegExp(`the decision model sifted a question to the owner about card ${card} before it was filed, and read the context, the reason as hard to follow: it was refused`).test(f.text)), 'the board\'s feed tells the refusal');
}));

test('with a decision model that does not read the parts, a question a stranger could not follow is filed as without the reading', withEnv({}, (e) => {
  const card = String(board(e, script(e, 'model.cjs', MODEL)));
  const out = e.ok(['ask', 'show the total on the receipt?', ...murky({ blocks: card })]);
  assert.match(out, /^Q1 asked to the owner: /m);
  assert.doesNotMatch(out, /hard to follow/);
  const q = question(e, 1);
  assert.deepEqual([q.read, q.refused, q.unclear], [null, 0, null]);
  assert.doesNotMatch(e.ok(['stats']), /read as a stranger would/);
}));
