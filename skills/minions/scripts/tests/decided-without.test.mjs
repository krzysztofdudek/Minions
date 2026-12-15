import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, yesterday } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';

const NOT_PROOF = 'not proof: it creates, closes and changes nothing; the lead or the owner decides';

// reads the marks in the question's own words: [hard] goes out and cannot be undone, [easy] changes the product and can be undone, [tech] is a technical choice, [again] asks what Q1 asked
const MODEL = `
const fs = require('fs');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
const asked = req.state.split('A question that an agent wants answered:')[1] || '';
const has = (m) => asked.includes('[' + m + ']');
const plan = {
  kind: [has('hard') ? 'outward' : has('tech') ? 'technical' : 'product', 0.85],
  differ: ['yes', 0.9],
  undo: has('hard') ? ['no', 0.8] : ['yes', 0.8],
  rule: ['none', 0.9],
  prior: ['none', 0.9],
  same: has('again') ? ['Q1', 0.9] : ['none', 0.9],
};
const answers = {};
for (const id of Object.keys(req.questions)) answers[id] = { choice: plan[id][0], probabilities: { [plan[id][0]]: plan[id][1] } };
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 1000, output_tokens: 5 } }));
`;

const TOLD = ['--about', 'Whether the totals show on the receipt.', '--decided', 'They show, rounded to whole cents.', '--means', 'Your customers see the total on every receipt; you can turn it off later.'];
const sifts = (e) => e.events().filter((x) => x.do === 'sift');
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function board(e, model = true) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  if (model) e.ok(['set', 'sift.cmd', script(e, 'model.cjs', MODEL), '--words', 'włącz model decyzyjny']);
  e.ok(['add', 'invoices add up', '--c', 'works', '--area', 'pay', '--words', 'make it']);
  e.ok(['add', 'receipts print', '--c', 'works', '--area', 'pay', '--words', 'make it']);
}

test('with a decision model on, a question to the lead is read as one to the owner is, recorded as a sift on it, and the lead sees the reading with it', withEnv({}, (e) => {
  board(e);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: start');
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note: '[hard] publish the price list on the website now?' } } }));
  assert.match(e.ok(['report', 'B1'], { cwd: wt }), /card 1 waits in B1 on a question to the lead/);
  const q1 = e.events().find((x) => x.do === 'question');
  const [first] = sifts(e);
  assert.equal(first.task, 'question');
  assert.equal(first.on, q1.id, 'the reading is a sift event on the question itself');
  assert.deepEqual(first.answers.kind, { choice: 'outward', p: 0.85 });
  assert.match(e.ok(['show', 'Q1']), /^ {2}yours and hard to undo · outward: it goes out or cannot be taken back · /m);

  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  const lead = openLead(ctx, 'stuck', q1.id);
  const brief = e.ok(['brief', `L${lead.no}`]);
  assert.match(brief, /stopped on card 1: "\[hard\] publish the price list on the website now\?"\. The decision model read it as a question to the owner would be read: yours and hard to undo · outward: it goes out or cannot be taken back\. It looks like his decision: when you settle it in his place, you write it up for him\./);
  assert.match(brief, /- answer it yourself only with a write-up for the owner, in three parts he can read without knowing the board \(what it was about, what was decided, what it means for him\): minions answer Q1 "…" --about "<what it was about>" --decided "<what was decided>" --means "<what it means for him>"/);

  const tech = e.ok(['ask', '[tech] which library for the totals?', '--to', 'lead', '--blocks', '2']);
  assert.match(tech, new RegExp(`^sifted, Q2, read for the owner: an agent could decide this · technical: a choice of how to build, test or repair \\(1,005 tokens; ${NOT_PROOF}\\)$`, 'm'));
  assert.doesNotMatch(tech, /writes it up/);
  const easy = e.ok(['ask', '[easy] show the totals on the receipt?', '--to', 'lead', '--blocks', '2']);
  assert.match(easy, /^sifted, Q3, read for the owner: yours and easy to undo · product: it changes what the product does \(/m);
  assert.match(easy, /^it reads as the owner's: whoever answers it in his place writes it up for him, minions answer Q3 "…" --about/m);
  assert.equal(sifts(e).length, 3, 'one call per question to the lead');
}));

test('an agent settling a question read as the owner\'s gives him a three-part write-up that passes the check of text for him; one matter shares it, and his own answer needs none', withEnv({}, (e) => {
  board(e);
  e.ok(['ask', '[easy] show the totals on the receipt?', '--to', 'lead', '--blocks', '1']);
  e.ok(['ask', '[easy] [again] the totals on receipts as well?', '--to', 'lead', '--blocks', '2']);
  const bare = e.run(['answer', 'Q2', 'yes, rounded']);
  assert.notEqual(bare.code, 0);
  assert.match(bare.all, /the decision model read Q2 as the owner's \(yours and easy to undo · product: it changes what the product does; the same matter as Q1\), and it is settled in his place: whoever settles it tells him what was decided without him\. Write it in three parts/);
  const named = e.run(['answer', 'Q2', 'yes, rounded', ...TOLD.slice(0, 2), '--decided', 'Card 2 shows them.', ...TOLD.slice(4)]);
  assert.notEqual(named.code, 0);
  assert.match(named.all, /--decided, what was decided, does not stand: it holds a card or batch number \("Card 2"\)/);
  const half = e.run(['answer', 'Q2', 'yes, rounded', ...TOLD.slice(0, 4)]);
  assert.notEqual(half.code, 0);
  assert.match(half.all, /--means, what it means for him, does not stand: it is missing/);
  assert.equal(e.events().filter((x) => x.do === 'answer').length, 0, 'nothing is recorded on a refusal');

  assert.match(e.ok(['answer', 'Q2', 'yes, rounded', ...TOLD]), /^Q2 answered: “yes, rounded” · recorded as D1/m);
  const answer = e.events().find((x) => x.do === 'answer');
  assert.deepEqual(answer.told, { about: TOLD[1], decided: TOLD[3], means: TOLD[5] });
  assert.match(e.ok(['answer', 'Q1', 'yes']), /^Q1 answered/m, 'Q1 is the same matter, and its write-up stands for both');

  e.ok(['ask', '[easy] round the totals up or down?', '--to', 'lead', '--blocks', '1']);
  assert.match(e.ok(['answer', 'Q3', 'down', '--words', 'w dół']), /^Q3 answered/m, 'the owner answers himself and owes himself no write-up');
  assert.match(e.run(['answer', 'Q3', 'down', ...TOLD]).all, /answered already/);

  const owner = e.run(['ask', '[easy] tax line?', '--to', 'lead', '--blocks', '1', ...TOLD, '--words', 'zapytaj']);
  assert.notEqual(owner.code, 0);
  assert.match(owner.all, /--about, --decided, --means write up for the owner a matter an agent settles in his place: the owner asks this question himself/);

  const lead = e.run(['ask', '[hard] publish the price list now?', '--to', 'lead', '--default', 'publish it']);
  assert.notEqual(lead.code, 0, 'the work would go on with the default, which settles it in his place');
  assert.match(lead.all, /the decision model read this question to the lead, which the work goes on without an answer to, as the owner's \(outward: it goes out or cannot be taken back\)/);
  const filed = e.ok(['ask', '[hard] publish the price list now?', '--to', 'lead', '--default', 'publish it', '--about', 'Whether the price list goes on the website.', '--decided', 'It goes up now.', '--means', 'Customers see the new prices today.']);
  assert.match(filed, /^Q4 asked to the lead: holds nothing; meanwhile: publish it$/m);
  assert.deepEqual(e.events().find((x) => x.do === 'question' && x.no === 4).told, { about: 'Whether the price list goes on the website.', decided: 'It goes up now.', means: 'Customers see the new prices today.' });
}));

test('owner and the board\'s state give the matters decided without the owner for a period: the hard to undo first, then by reason, with the count of the other questions', withEnv({}, (e) => {
  board(e);
  e.ok(['ask', '[easy] show the totals on the receipt?', '--to', 'lead', '--blocks', '1']);
  e.ok(['answer', 'Q1', 'yes', ...TOLD]);
  yesterday(e);
  yesterday(e);
  e.ok(['ask', '[easy] [again] the totals on receipts as well?', '--to', 'lead', '--blocks', '2']);
  e.ok(['answer', 'Q2', 'yes']);
  e.ok(['ask', '[tech] which library for the totals?', '--to', 'lead', '--blocks', '1']);
  e.ok(['answer', 'Q3', 'the small one']);
  e.ok(['ask', '[hard] publish the price list now?', '--to', 'lead', '--default', 'publish it', '--about', 'Whether the price list goes on the website.', '--decided', 'It goes up now.', '--means', 'Customers see the new prices today.']);
  e.ok(['ask', '[easy] a tax line on the receipt?', '--to', 'lead', '--blocks', '2']);
  e.ok(['answer', 'Q5', 'no', '--words', 'nie']);

  const text = e.ok(['owner']);
  const at = String.raw`\d{4}-\d{2}-\d{2}T[\d:.]+Z`;
  assert.match(text, new RegExp([
    'decided without you in the last 24 hours: 2 matters that look like yours, 1 hard to undo; 1 other question an agent could decide',
    'hard to undo:',
    `- Q4 · outward, it goes out or cannot be taken back · runs on its default since ${at}, asked by lead`,
    '  what it was about: Whether the price list goes on the website\\.',
    '  what was decided: It goes up now\\.',
    '  what it means for you: Customers see the new prices today\\.',
    'product, it changes what the product does \\(1\\):',
    `- Q1 · asked 2 times \\(Q1 Q2\\) · answered by lead, ${at}`,
    '  what it was about: Whether the totals show on the receipt\\.',
  ].join('\n')));
  assert.doesNotMatch(text, /- Q5/, 'a matter the owner answered himself is not decided without him');

  const json = e.json(['owner']).decided_without;
  assert.equal(json.period, 'day');
  assert.equal(json.matters, 2);
  assert.deepEqual(json.hard.map((x) => [x.label, x.by, x.how, x.told.decided]), [['Q4', 'lead', 'runs on its default', 'It goes up now.']]);
  assert.deepEqual(json.reasons.map((r) => [r.kind, r.matters.map((x) => [x.label, x.asked, x.questions])]), [['product', [['Q1', 2, ['Q1', 'Q2']]]]]);
  assert.equal(json.others, 1);

  const state = e.json(['board']).decidedWithout;
  assert.deepEqual(Object.keys(state), ['day', 'week', 'all']);
  assert.equal(state.day.matters, 2);
  assert.deepEqual(state.week.reasons[0].matters.map((x) => x.label), ['Q1']);

  const day = e.json(['owner']).decided_without.reasons[0].matters[0];
  assert.equal(Date.now() - Date.parse(day.at) < 3600000, true, 'within the day, the matter shows its newest decision');
  e.ok(['owner', '--period', 'week']);
  assert.match(e.run(['owner', '--period', 'month']).all, /--period is day, week or all, got month/);
}));

test('a matter decided only before the period is left out of it, and stays in a longer one', withEnv({}, (e) => {
  board(e);
  e.ok(['ask', '[easy] show the totals on the receipt?', '--to', 'lead', '--blocks', '1']);
  e.ok(['answer', 'Q1', 'yes', ...TOLD]);
  yesterday(e);
  yesterday(e);
  assert.doesNotMatch(e.ok(['owner']), /decided without you/);
  assert.equal(e.json(['owner']).decided_without.matters, 0);
  assert.match(e.ok(['owner', '--period', 'week']), /^decided without you in the last 7 days: 1 matter that looks like yours, 0 hard to undo; 0 other questions an agent could decide$/m);
  assert.equal(e.json(['owner', '--period', 'all']).decided_without.matters, 1);
}));

test('with no decision model, or one that gives no answer, questions to the lead are asked and answered as today', withEnv({}, (e) => {
  board(e, false);
  assert.equal(e.ok(['ask', '[hard] publish now?', '--to', 'lead', '--default', 'publish it']).trim(), 'Q1 asked to the lead: holds nothing; meanwhile: publish it');
  assert.match(e.ok(['answer', 'Q1', 'publish it']), /^Q1 answered: “publish it” · recorded as D1/m);
  assert.equal(sifts(e).length, 0);
  assert.doesNotMatch(e.ok(['owner']), /decided without you/);

  e.ok(['set', 'sift.cmd', script(e, 'broken.cjs', 'process.stderr.write("the gateway is off\\n"); process.exit(3);\n'), '--words', 'tak']);
  assert.equal(e.ok(['ask', '[hard] publish today?', '--to', 'lead', '--default', 'publish it']).trim(), 'Q2 asked to the lead: holds nothing; meanwhile: publish it');
  assert.equal(sifts(e).at(-1).failed, 'the command ended with 3: the gateway is off');
  assert.match(e.ok(['answer', 'Q2', 'publish it']), /^Q2 answered: “publish it” · recorded as D2/m);
}));
