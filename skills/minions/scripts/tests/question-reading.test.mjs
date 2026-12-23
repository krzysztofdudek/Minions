import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, parts } from './helpers.mjs';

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

const sifts = (e) => e.events().filter((x) => x.do === 'sift');

function board(e, cmd) {
  e.ok(['init', 'the goal', '--words', 'go']);
  if (cmd) e.ok(['set', 'sift.cmd', cmd, '--words', 'włącz model decyzyjny']);
  e.ok(['decide', 'every release goes out on a Monday', '--scope', 'all', '--words', 'wydania w poniedziałki']);
  e.ok(['add', 'invoices add up', '--c', '[see] the total adds up', '--words', 'make it']);
}

test('owner and show Q print the reading under each waiting question, the ones that are his and hard to undo first, and stats counts them per reading', withEnv({}, (e) => {
  board(e, script(e, 'model.cjs', MODEL));
  e.ok(['ask', '--scope', 'once', '[easy] show the total on the receipt?', ...parts({ meanwhile: 'go on as planned' })]);
  e.ok(['ask', '[tech] which library for the totals?', ...parts({ blocks: '1' })]);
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
  assert.equal(sifts(e).length, 0);
  assert.doesNotMatch(e.ok(['owner']), /sifted/);
  assert.doesNotMatch(e.ok(['show', 'Q1']), /sifted/);
  assert.doesNotMatch(e.ok(['stats']), /questions read/);

  e.ok(['set', 'sift.cmd', script(e, 'model.cjs', MODEL), '--words', 'włącz']);
  const lead = e.ok(['ask', '[tech] which branch?', '--to', 'lead', '--default', 'main']);
  assert.match(lead, /^Q2 asked to the lead: holds nothing; meanwhile: main\nsifted, Q2, read for the owner: an agent could decide this · technical: a choice of how to build, test or repair \(/);
  const outside = e.ok(['ask', '[hard] may we publish?', '--to', 'outside', '--who', 'the shop', '--default', 'we wait']);
  assert.equal(outside.trim(), 'Q3 asked to someone outside (the shop): holds nothing; meanwhile: we wait');
  assert.deepEqual(sifts(e).map((x) => x.on), [e.events().find((x) => x.do === 'question' && x.no === 2).id], 'a question to the lead is read as one to the owner is; one to someone outside is not');

  e.ok(['set', 'sift.cmd', script(e, 'broken.cjs', 'process.stderr.write("the gateway is off\\n"); process.exit(3);\n'), '--words', 'tak']);
  const before = e.events().length;
  const failed = e.ok(['ask', '--scope', 'once', '[hard] publish today?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.equal(failed.trim(), 'Q4 asked to the owner: holds nothing; meanwhile: go on as planned · the owner\'s sentence that lets it: "go on with what you recommend"');
  const added = e.events().slice(before);
  assert.deepEqual(added.map((x) => x.do), ['question', 'sift'], 'the question and its own sift event, nothing else');
  assert.equal(added[1].task, 'question');
  assert.equal(added[1].failed, 'the command ended with 3: the gateway is off');
  assert.doesNotMatch(e.ok(['owner']), /sifted/);
  assert.match(e.ok(['show', 'Q4']), /^ {2}the decision model gave no answer: the command ended with 3: the gateway is off · /m);
}));

// MODEL, and it reads a part as one a stranger could not follow when that part holds [murky]
const STRANGER = MODEL.replace('const answers = {};', "const answers = {};\nfor (const id of Object.keys(req.questions).filter((k) => k.startsWith('clear_'))) plan[id] = req.questions[id].instructions.includes('[murky]') ? ['no', 0.9] : ['yes', 0.9];");
const murky = (more = {}) => parts({ meanwhile: 'go on as planned', context: 'It works the way [murky] said.', because: 'it is what [murky] does', ...more });
