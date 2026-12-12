import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withEnv, script, parts } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';

const chromium = (() => {
  try {
    return createRequire(import.meta.url)('playwright').chromium;
  } catch {
    return null;
  }
})();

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

test('with a decision model on, a question to the owner is read once and filed either way, with its reading printed to the agent that asked', withEnv({}, (e) => {
  board(e, script(e, 'model.cjs', MODEL));
  const hard = e.ok(['ask', '[hard] publish the release notes on the website now?', ...parts({ meanwhile: 'go on as planned' }), '--card', '1']);
  assert.match(hard, /^Q1 asked to the owner: /m);
  assert.match(hard, new RegExp(`^sifted, Q1, read for the owner: yours and hard to undo · outward: it goes out or cannot be taken back \\(1,005 tokens; ${NOT_PROOF}\\)$`, 'm'));
  const [first] = sifts(e);
  const q1 = e.events().find((x) => x.do === 'question' && x.no === 1);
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
  assert.match(req.state, /^It is about the card: "invoices add up" \(task\)\.$/m);

  const lines = {
    tech: 'an agent could decide this · technical: a choice of how to build, test or repair',
    quiet: 'an agent could decide this · product: you would not notice the difference',
    ruled: 'an agent could decide this · product: D1 already answers it',
    weak: 'yours and easy to undo · product: it changes what the product does',
  };
  for (const [mark, line] of Object.entries(lines)) {
    const out = e.ok(['ask', `[${mark}] which way for the totals?`, ...parts({ meanwhile: 'go on as planned' })]);
    assert.match(out, /^Q\d+ asked to the owner: /m, mark);
    assert.ok(out.includes(`read for the owner: ${line} (1,005 tokens`), `${mark}: ${out}`);
  }
  assert.deepEqual(Object.keys(asked(e).at(-1).questions.same.criteria), ['Q1', 'Q2', 'Q3', 'Q4', 'none'], 'the questions asked before');

  const again = e.ok(['ask', '[again] put the release notes on the website?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.match(again, /read for the owner: yours and easy to undo · product: it changes what the product does \(/, 'Q1 is not answered yet: it is one matter with it, not settled by it');
  e.ok(['answer', 'Q1', 'not yet', '--pick', '2', '--words', 'jeszcze nie']);
  const settled = e.ok(['ask', '[again] the release notes on the website after all?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.match(settled, /read for the owner: an agent could decide this · product: asked before as Q1 \(/);

  assert.equal(sifts(e).length, 7, 'one call per question');
  assert.deepEqual(e.json(['list', 'questions', '--all']).questions.map((q) => q.label), ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'], 'every question is filed whatever the reading');
}));

test('owner and show Q print the reading under each waiting question, the ones that are his and hard to undo first, and stats counts them per reading', withEnv({}, (e) => {
  board(e, script(e, 'model.cjs', MODEL));
  e.ok(['ask', '[easy] show the total on the receipt?', ...parts({ meanwhile: 'go on as planned' })]);
  e.ok(['ask', '[tech] which library for the totals?', ...parts({ blocks: '1' })]);
  e.ok(['ask', '[hard] publish the release notes now?', ...parts({ meanwhile: 'go on as planned' })]);
  e.ok(['ask', '[again] the total on the receipt as well?', ...parts({ meanwhile: 'go on as planned' })]);
  let owner = e.ok(['owner']);
  let items = owner.split('\n').filter((l) => /^\d+\. /.test(l));
  assert.deepEqual(items.map((l) => l.match(/^\d+\. (Q\d+)/)[1]), ['Q3', 'Q2', 'Q1', 'Q4'], 'his and hard to undo comes first, before a question that holds a card');
  assert.match(owner, /^1\. Q3: [^\n]*\n(?: {3}[^\n]*\n)*? {3}sifted: yours and hard to undo · outward: it goes out or cannot be taken back$/m);
  assert.match(owner, /^ {3}sifted: an agent could decide this · technical: a choice of how to build, test or repair$/m);
  assert.match(owner, /^ {3}sifted: yours and easy to undo · product: it changes what the product does; the same matter as Q4$/m);
  assert.match(owner, /^ {3}sifted: yours and easy to undo · product: it changes what the product does; the same matter as Q1$/m);

  e.ok(['ask', '[hard] [again] print the total on the website too?', ...parts({ meanwhile: 'go on as planned' })]);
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
  e.ok(['answer', 'Q1', 'only on paper receipts', '--words', 'tylko na papierowych']);
  const stats = e.ok(['stats']);
  assert.match(stats, /^questions read by the decision model: yours and hard to undo 2 \(the owner answered 0 his own way and 1 with the recommended option, 1 open\) · yours and easy to undo 2 \(the owner answered 1 his own way and 0 with the recommended option, 1 open\) · an agent could decide this 1 \(the owner answered 0 his own way and 0 with the recommended option, 1 open\)$/m);
  assert.deepEqual(e.json(['stats']).sift.questions, { hard: { read: 2, ownWay: 0, recommended: 1, open: 1 }, easy: { read: 2, ownWay: 1, recommended: 0, open: 1 }, agent: { read: 1, ownWay: 0, recommended: 0, open: 1 } });
}));

test('with no decision model, with one that gives no answer, and for a question to the lead or outside, ask prints and records what it does without one', withEnv({}, (e) => {
  board(e, null);
  const off = e.ok(['ask', '[hard] publish now?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.equal(off.trim(), 'Q1 asked to the owner: holds nothing; meanwhile: go on as planned');
  assert.equal(sifts(e).length, 0);
  assert.doesNotMatch(e.ok(['owner']), /sifted/);
  assert.doesNotMatch(e.ok(['show', 'Q1']), /sifted/);
  assert.doesNotMatch(e.ok(['stats']), /questions read/);

  e.ok(['set', 'sift.cmd', script(e, 'model.cjs', MODEL), '--words', 'włącz']);
  const lead = e.ok(['ask', '[hard] which branch?', '--to', 'lead', '--default', 'main']);
  assert.equal(lead.trim(), 'Q2 asked to the lead: holds nothing; meanwhile: main');
  const outside = e.ok(['ask', '[hard] may we publish?', '--to', 'outside', '--who', 'the shop', '--default', 'we wait']);
  assert.equal(outside.trim(), 'Q3 asked to someone outside (the shop): holds nothing; meanwhile: we wait');
  assert.equal(sifts(e).length, 0, 'only a question to the owner is read');

  e.ok(['set', 'sift.cmd', script(e, 'broken.cjs', 'process.stderr.write("the gateway is off\\n"); process.exit(3);\n'), '--words', 'tak']);
  const before = e.events().length;
  const failed = e.ok(['ask', '[hard] publish today?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.equal(failed.trim(), 'Q4 asked to the owner: holds nothing; meanwhile: go on as planned');
  const added = e.events().slice(before);
  assert.deepEqual(added.map((x) => x.do), ['question', 'sift'], 'the question and its own sift event, nothing else');
  assert.equal(added[1].task, 'question');
  assert.equal(added[1].failed, 'the command ended with 3: the gateway is off');
  assert.doesNotMatch(e.ok(['owner']), /sifted/);
  assert.match(e.ok(['show', 'Q4']), /^ {2}the decision model gave no answer: the command ended with 3: the gateway is off · /m);
}));

test('the For you screen shows the reading under each waiting question, the ones that are his and hard to undo first', { skip: chromium ? false : 'Playwright is not installed here', timeout: 300000 }, withEnv({}, async (e) => {
  board(e, script(e, 'model.cjs', MODEL));
  e.ok(['ask', '[tech] which library for the totals?', ...parts({ blocks: '1' })]);
  e.ok(['ask', '[hard] publish the release notes now?', ...parts({ meanwhile: 'go on as planned' })]);
  const { server } = makeServer(e.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await page.goto(`http://127.0.0.1:${port}/#/turn`);
    await page.waitForSelector('[data-k="q-read"]');
    await page.waitForSelector('[data-k="qi-read"]');
    const order = await page.$$eval('[data-list="queue"] > li', (xs) => xs.map((x) => x.dataset.id || x.querySelector('.frow').dataset.k));
    assert.deepEqual(order, ['Q2', 'qi-Q1'], 'Q2, his and hard to undo, comes first and opens, before Q1 that holds a card');
    assert.match(await page.$eval('[data-k="q-read"]', (x) => x.innerText.replace(/\s+/g, ' ').trim()), /^SIFTED Answers of the decision model this project turned on\. .* yours and hard to undo · outward: it goes out or cannot be taken back sifted 1k tokens$/i);
    assert.match(await page.$eval('[data-k="qi-Q1"]', (x) => x.innerText.replace(/\s+/g, ' ').trim()), /^Q1 \[tech\] which library for the totals\? sifted an agent could decide this · technical: a choice of how to build, test or repair question · 1 card waits$/);
    const shot = process.env.MINIONS_SHOT_DIR;
    if (shot) await page.screenshot({ path: path.join(shot, 'for-you.png'), fullPage: true });
  } finally {
    await browser.close();
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}));

test('a question about who may decide in his place is his and hard to undo, whatever the model answers on differ and undo', withEnv({}, (e) => {
  board(e, script(e, 'model.cjs', MODEL));
  const quiet = e.ok(['ask', '[authority] [quiet] may the session agree the tax wording by itself?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.ok(quiet.includes(`read for the owner: yours and hard to undo · authority: who may decide in your place (1,005 tokens; ${NOT_PROOF})`), quiet);
  const undoable = e.ok(['ask', '[authority] may the session take the release date away from the lead?', ...parts({ meanwhile: 'go on as planned' })]);
  assert.ok(undoable.includes(`read for the owner: yours and hard to undo · authority: who may decide in your place (1,005 tokens; ${NOT_PROOF})`), undoable);
  const [first, second] = sifts(e);
  assert.equal(first.answers.differ.choice, 'no', 'the model said he would not notice a difference, and the question is his anyway');
  assert.equal(second.answers.undo.choice, 'yes', 'the model said the choice could be undone in one step, and the question is hard to undo anyway');
}));

test('a question that holds a requirement waiting to be agreed, where only his words agree one, is his whatever the model answers', withEnv({}, (e) => {
  board(e, script(e, 'model.cjs', MODEL));
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--plain', 'Every invoice shows the tax.', '--c', '[see] an invoice shows the tax']);
  const waiting = e.ok(['ask', '[quiet] how does the tax line read?', ...parts({ blocks: '2' })]);
  assert.ok(waiting.includes(`read for the owner: yours and hard to undo · agreement: only your words agree a requirement here (1,005 tokens; ${NOT_PROOF})`), waiting);
  assert.equal(sifts(e)[0].answers.differ.choice, 'no', 'the model said he would not notice a difference, and the question is his anyway');

  e.ok(['branch', '2', 'decide', '--words', 'sesja decyduje o podatku']);
  const decided = e.ok(['ask', '[quiet] how does the tax line read for the session?', ...parts({ blocks: '2' })]);
  assert.ok(decided.includes('read for the owner: an agent could decide this · product: you would not notice the difference (1,005 tokens'), decided);

  e.ok(['branch', '2', 'written', '--words', 'znowu tylko moje słowa']);
  e.ok(['accept', '2', '--words', 'zgoda na podatek']);
  const agreed = e.ok(['ask', '[quiet] how does the agreed tax line read?', ...parts({ blocks: '2' })]);
  assert.ok(agreed.includes('read for the owner: an agent could decide this · product: you would not notice the difference (1,005 tokens'), agreed);

  e.ok(['edit', '2', '--plain', 'Every invoice shows the tax rate.'], { env: { MINIONS_BY: 'lead' } });
  assert.match(e.ok(['show', '2']), /changed since agreed/);
  const changed = e.ok(['ask', '[quiet] how does the changed tax line read?', ...parts({ blocks: '2' })]);
  assert.ok(changed.includes(`read for the owner: yours and hard to undo · agreement: only your words agree a requirement here (1,005 tokens; ${NOT_PROOF})`), changed);
}));
