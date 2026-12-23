import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf } from '../board.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const batchOf = (out) => out.match(/^(B\d+) open: /m)[1];

const FILED = { beyond: true, plain: 'The owner would lose time.', title: 'the list misses a case', why: 'users hit it', blocks: false, done: ['[see] the list holds the case'] };

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function setup(e) {
  e.board('the goal of the board');
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

function reported(e, no, name) {
  const out = e.ok(['dispatch', String(no)]);
  const wt = wtOf(out);
  commitFile(wt, `${name}.txt`, `${name}\n`, `${no}: ${name}`);
  e.ok(['report', batchOf(out), '--done', 'all'], { cwd: wt });
  return { batch: batchOf(out), wt };
}

function firstReview(e, findings) {
  setup(e);
  const card = e.card('owner card', '[see] works', ['--area', 'a']);
  const { batch, wt } = reported(e, card, 'one');
  const review = e.ok(['review', batch]);
  inbox(e, 'V1', { findings, covered: 'the diff', not_covered: 'nothing else' });
  e.ok(['verdict', 'V1', '--code', codeOf(review)], { cwd: wt });
}

function secondBrief(e) {
  const second = e.card('second card', '[see] works', ['--area', 'b']);
  const { batch } = reported(e, second, 'two');
  e.ok(['review', batch]);
  return e.ok(['brief', 'V2']);
}

const numberOf = (e, title) => e.json(['list', 'cards']).cards.find((c) => c.title === title).no;
const lineOf = (e, title, shown = title) => `${numberOf(e, title)} · ${shown}   [ideas]`;
const MISSED = 'the list misses a case';

function knownLines(brief) {
  const lines = brief.split('\n');
  const at = lines.indexOf('## Known already');
  if (at < 0) return null;
  const out = [];
  for (const line of lines.slice(at + 1)) {
    if (line === '') break;
    out.push(line);
  }
  return out;
}

test('a reviewer brief lists an open card that an earlier review filed, with its column', withEnv({}, (e) => {
  firstReview(e, [FILED]);
  const brief = secondBrief(e);
  assert.deepEqual(knownLines(brief), [lineOf(e, MISSED)]);
  assert.ok(brief.indexOf('## Known already') < brief.indexOf('## How you review'));
}));

test('rule 5 of a reviewer brief says not to report again what stands under Known already', withEnv({}, (e) => {
  firstReview(e, [FILED]);
  const brief = secondBrief(e);
  assert.ok(knownLines(brief), 'the brief has a Known already section');
  assert.match(brief, /^5\. Everything else you notice is a card, never a reason to send the work back: give it "blocks": false\. File only what a person using the product would plausibly hit, and name what you leave out for that in one line under "not_covered"\. Do not report again what stands under Known already\.$/m);
}));

test('a brief with no such card has no such section and no such sentence', withEnv({}, (e) => {
  firstReview(e, [FILED]);
  const brief = secondBrief(e);
  assert.deepEqual(knownLines(brief), [lineOf(e, MISSED)]);
  e.ok(['drop', String(numberOf(e, MISSED)), '--why', 'the remark is wrong', '--words', 'w']);
  const without = e.ok(['brief', 'V2']);
  assert.equal(knownLines(without), null);
  assert.doesNotMatch(without, /Do not report again what stands under Known already/);
}));

test('a done or dropped card is not listed under Known already', withEnv({}, (e) => {
  firstReview(e, [FILED]);
  e.matter('settled remark', ['--from', 'V1', '--done', '--words', 'w']);
  const withdrawn = e.matter('withdrawn remark', ['--from', 'V1', '--words', 'w']);
  e.ok(['drop', String(withdrawn), '--why', 'not wanted', '--words', 'w']);
  const brief = secondBrief(e);
  assert.deepEqual(knownLines(brief), [lineOf(e, MISSED)]);
}));

test('the list under Known already stops at 30 cards, the newest first', withEnv({}, (e) => {
  const findings = Array.from({ length: 31 }, (_, i) => ({ beyond: true, plain: 'The owner would lose time.', title: `remark ${i + 1}`, why: 'users hit it', blocks: false, done: ['[see] it is settled'] }));
  firstReview(e, findings);
  const brief = secondBrief(e);
  const known = knownLines(brief);
  assert.equal(known?.length, 30);
  assert.equal(known[0], lineOf(e, 'remark 31'));
  assert.equal(known[29], lineOf(e, 'remark 2'));
  assert.doesNotMatch(brief, new RegExp(`^${numberOf(e, 'remark 1')} · remark 1   \\[`, 'm'));
}));

test('the debt brief lists the open cards of earlier reviews too, with the same line', withEnv({}, (e) => {
  e.board('the goal of the board');
  const card = e.card('owner card', '[see] works', ['--area', 'a']);
  reported(e, card, 'one');
  const d1 = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [{ beyond: true, ...FILED, about: card }], covered: 'all' });
  e.ok(['verdict', 'V1', '--code', codeOf(d1)]);
  const second = e.card('second card', '[see] works', ['--area', 'b']);
  reported(e, second, 'two');
  e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V2']);
  assert.match(brief, /^# Reviewer brief · review V2 of everything landed since /m);
  assert.deepEqual(knownLines(brief), [lineOf(e, MISSED)]);
}));

test('a card from a worker\'s report, or one charged to a card in scope, is listed; the cards in scope are not', withEnv({}, (e) => {
  setup(e);
  const card = e.card('owner card', '[see] works', ['--area', 'a']);
  const scope = e.card('scope card', '[see] works', ['--area', 'b']);
  const first = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(first, 'one.txt', 'one\n', '1: one');
  e.ok(['report', 'B1', '-'], { cwd: first, input: JSON.stringify({ cards: { [card]: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'the report found this' }] }) });
  e.ok(['add', '--result', 'record', '--plain', 'The owner would lose time.', 'charged remark', '--caused-by', String(scope), '--kind', 'idea']);
  const out = e.ok(['dispatch', String(scope)]);
  const wt = wtOf(out);
  commitFile(wt, 'two.txt', 'two\n', '2: two');
  e.ok(['report', batchOf(out), '--done', 'all'], { cwd: wt });
  e.ok(['review', batchOf(out)]);
  assert.deepEqual(knownLines(e.ok(['brief', 'V1'])), [lineOf(e, 'charged remark'), lineOf(e, 'the report found this')]);
}));

test('a delta round keeps the list and ends with the same sentence', withEnv({}, (e) => {
  firstReview(e, [FILED]);
  const critical = e.card('critical card', '[see] safe', ['--class', 'critical', '--area', 'c']);
  const { batch, wt } = reported(e, critical, 'three');
  const first = e.ok(['review', batch]);
  inbox(e, 'V2', { findings: [{ done: ['[see] it is settled'], breaks: { card: critical, quote: 'safe' }, plain: 'The owner would lose time.', title: 'it leaks', why: 'anyone reads it', blocks: true, about: critical }], covered: 'the diff', not_covered: 'nothing else' });
  e.ok(['verdict', 'V2', '--code', codeOf(first)], { cwd: wt });
  commitFile(wt, 'fix.txt', 'fix\n', '3: fix');
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
  const second = e.ok(['review', batch]);
  const brief = e.ok(['brief', 'V3', '--code', codeOf(second)], { cwd: wt });
  assert.match(brief, /^Round 2 of 2\..* Do not report again what stands under Known already\.$/m);
  assert.match(brief, new RegExp(`^${numberOf(e, MISSED)} · the list misses a case {3}\\[ideas\\]$`, 'm'));
}));
