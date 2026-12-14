import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, probeScript } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';

const PLAIN = 'Invoices would show a wrong total, so a customer pays too much.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const col = (e, no) => e.json(['show', String(no)]).column;

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

// card 1 is the owner's and landed; V1 is a review of the debt it left
function landedOwnerCard(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'invoice totals', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'card-1.txt', 'x\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-1.txt'], { cwd: wt });
  return e.ok(['review', '--debt']);
}

const finding = (more) => ({ plain: PLAIN, title: 'long invoices drop their last line', why: 'twelve lines or more', blocks: false, about: 1, kind: 'defect', done: ['[see] every line is counted'], ...more });

test('a finding that does not block goes to Ready when it names what it breaks and its probe fails now; without the probe it waits as an idea, and the lead takes it in with a note', withEnv({}, (e) => {
  const d = landedOwnerCard(e);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  inbox(e, 'V1', { findings: [finding({ probe: fail, breaks: { card: 1, criterion: 1, quote: 'the total of an invoice adds up every line' } }), finding({ title: 'a credit line is counted twice', breaks: { card: 1, quote: 'adds up every line' } })], covered: 'all' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /V1 findings: 1 batch leaves the debt · 2 cards filed \(2 3\)/);
  assert.equal(col(e, 2), 'ready', 'named, and shown by a probe that fails now');
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 1, 'its probe stays with it');
  assert.equal(e.events().find((x) => x.do === 'review.verdict').findings[0].waits, undefined);
  assert.equal(col(e, 3), 'ideas', 'a finding no probe shows never goes into Ready by itself');
  assert.equal(e.events().find((x) => x.do === 'review.verdict').findings[1].waits, true);
  e.ok(['accept', '3', '--note', 'every customer with a credit line pays too much', '--line', 'Taken: credit lines count twice.']);
  assert.equal(col(e, 3), 'ready');
}));

test('a blocking finding of a debt review that its probe confirms still goes first in Ready', withEnv({}, (e) => {
  const d = landedOwnerCard(e);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  inbox(e, 'V1', { findings: [finding({ blocks: true, probe: fail, breaks: { card: 1, quote: 'adds up every line' } })], covered: 'all' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /blocker 2 first in Ready/);
  assert.equal(col(e, 2), 'ready');
}));

test('the reviewer brief tells it not to file a case nobody using the product would plausibly hit, and to name what each finding breaks', withEnv({}, (e) => {
  landedOwnerCard(e);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^5\. Everything else you notice is a card, never a reason to send the work back: give it "blocks": false\. File only what a person using the product would plausibly hit, never a case that happens once a year to one in a thousand\.$/m);
  assert.match(brief, /^\d+\. Every finding must quote what it breaks: "breaks": \{"card": <n>, "quote": "…"\} for a criterion, \{"requirement": <n>, "quote": "…"\} or \{"owner": "D<n>", "quote": "…"\}; if it breaks nothing written, "beyond": true\. Named, with a probe that fails now, it goes to Ready; beyond, or saying what is written is wrong \("argues" in place of "breaks"\), it is a task \(or the "kind" it names\) that waits for a yes, never work by itself\. Each says how its fix is checked: "done" with a \[run\] or \[see\] line \(a failing probe does for one that breaks\)\.$/m);
}));

test('the lead\'s brief on ideas takes one into Ready only when a person using the product would plausibly hit it, and asks the note to say so', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', '--tag', 'x', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', 'an idea', '--kind', 'defect', '--caused-by', '1', '--plain', PLAIN]);
  const ctx = libCtx(e);
  const lead = openLead(ctx, 'ideas', null, { key: 'ideas', cards: [ctx.board().cardOf('2').id] });
  const brief = e.ok(['brief', `L${lead.no}`]);
  assert.match(brief, /^- take into Ready what is about work he commissioned, a defect in it or the finish of it, only when a person using the product would plausibly hit it; the note says who hits it and when: minions accept <cards> --note "<who using the product hits it, and when>" --line "…"$/m);
  assert.match(brief, /^- put away or drop what is not worth doing, and every case a person using the product would not plausibly hit \(one that would never happen, or once a year to one person in a thousand\): /m);
}));

test('a finding that quotes a criterion, a requirement or the owner\'s words is filed with that quote; one marked beyond is filed as beyond', withEnv({}, (e) => {
  const d = landedOwnerCard(e);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--c', '[owner] for every invoice, its total is the sum of its lines', '--words', 'we promise this']);
  e.ok(['decide', 'a customer never pays more than the lines say', '--words', 'nikt nie płaci więcej niż wynika z pozycji', '--scope', 'all']);
  inbox(e, 'V1', { covered: 'all', findings: [
    finding({ title: 'by the criterion', breaks: { card: 1, quote: '“the total of an invoice adds up every line”' } }),
    finding({ title: 'by the requirement', breaks: { requirement: 2, quote: 'its total is the sum of its lines' } }),
    finding({ title: 'by his words', breaks: { owner: 'D1', quote: 'nikt nie płaci więcej…' } }),
    finding({ title: 'beyond anything written', beyond: true, kind: 'idea' }),
  ] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /4 cards filed \(3 4 5 6\)/);
  const shown = [3, 4, 5, 6].map((n) => e.json(['show', String(n)]));
  assert.deepEqual(shown[0].breaks, { card: 1, criterion: 1, quote: '“the total of an invoice adds up every line”' });
  assert.deepEqual(shown[1].breaks, { requirement: 2, quote: 'its total is the sum of its lines' });
  assert.deepEqual(shown[2].breaks, { owner: 'D1', quote: 'nikt nie płaci więcej…' });
  assert.equal(shown[3].beyond, true);
  assert.equal(shown[3].breaks, undefined);
  assert.match(e.ok(['show', '3']), /^breaks criterion 1 of card 1: "“the total of an invoice adds up every line”"$/m);
  assert.match(e.ok(['show', '4']), /^breaks requirement 2: "its total is the sum of its lines"$/m);
  assert.match(e.ok(['show', '5']), /^breaks the owner's words in D1: "nikt nie płaci więcej…"$/m);
  assert.match(e.ok(['show', '6']), /^beyond: it breaks nothing written$/m);
  const stored = e.events().find((x) => x.do === 'review.verdict').findings;
  assert.equal(stored[3].beyond, true);
  assert.equal(stored[0].breaks.criterion, 1);
}));

test('a finding that names nothing it breaks, or misquotes it, is refused with what to add, in a verdict and in a worker\'s report', withEnv({}, (e) => {
  const d = landedOwnerCard(e);
  const code = codeOf(d);
  inbox(e, 'V1', { findings: [finding()] });
  let r = e.run(['verdict', 'V1', '--code', code]);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /finding 1 \("long invoices drop their last line"\): it names nothing it breaks; quote what it breaks: "breaks": \{"card": <n>, "quote": "…"\} for a criterion, \{"requirement": <n>, "quote": "…"\} or \{"owner": "D<n>", "quote": "…"\}; if it breaks nothing written, "beyond": true; nothing is recorded/);
  inbox(e, 'V1', { findings: [finding({ breaks: { card: 1, quote: 'the total is always rounded up' } })] });
  r = e.run(['verdict', 'V1', '--code', code]);
  assert.match(r.all, /card 1: its quote is not in what it names: copy the words exactly/);
  inbox(e, 'V1', { findings: [finding({ breaks: { card: 1, quote: 'every line' } })] });
  r = e.run(['verdict', 'V1', '--code', code]);
  assert.match(r.all, /its quote is shorter than three words/);
  inbox(e, 'V1', { findings: [finding({ beyond: true, breaks: { card: 1, quote: 'adds up every line' } })] });
  r = e.run(['verdict', 'V1', '--code', code]);
  assert.match(r.all, /it says both what it breaks and that it is beyond: give one/);
  assert.equal(e.events().filter((x) => x.do === 'review.verdict').length, 0);

  e.ok(['add', '--tag', 'feature:work', 'credit notes', '--c', '[see] a credit note lowers the total', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'card-2.txt', 'x\n', '2: work');
  const report = (found) => e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: 'done' }, found }) });
  r = report([{ title: 'a side door', plain: PLAIN, kind: 'defect' }]);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /found entry 1 \("a side door"\): it names nothing it breaks; quote what it breaks: "breaks": /);
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: 'done' }, found: [{ criteria: ['[see] it is settled'], title: 'a side door', plain: PLAIN, kind: 'defect', breaks: { card: 2, quote: 'a credit note lowers the total' } }] }) }), /filed 3 /);
  assert.deepEqual(e.json(['show', '3']).breaks, { card: 2, criterion: 1, quote: 'a credit note lowers the total' });
}));
