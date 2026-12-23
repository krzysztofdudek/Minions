import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, wtOf, inlineScript } from '../board.mjs';

function setup(e) {
  e.board('the goal', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
}

function verdict(e, label, opened, findings = []) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify({ findings, covered: 'all of it' }));
  return e.ok(['verdict', label, '--code', codeOf(opened)]);
}

function land(e, no, label) {
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, `${no}.txt`, 'x\n', `${no}: work`);
  e.ok(['report', label, '--done', 'all'], { cwd: wt });
}

const column = (e, no) => e.json(['show', String(no)]).column;

test('the next review takes a card finished with no batch, one whose batch was cancelled, and one whose batch an earlier review covered, and gives each its look', withEnv({}, (e) => {
  setup(e);
  const covered = e.card('covered before', '[see] reads well');
  land(e, covered, 'B1');
  verdict(e, 'V1', e.ok(['review', '--debt']));
  assert.equal(column(e, covered), 'done');
  e.ok(['return', String(covered), '--words', 'not yet']);
  e.ok(['done', String(covered), '--note', 'mended by hand', '--by', 'w7']);
  const never = e.card('never in a batch', '[see] the page looks right');
  e.ok(['done', String(never), '--note', 'made by hand', '--by', 'w7']);
  const cancelled = e.card('batch cancelled', '[see] it is there');
  e.ok(['dispatch', String(cancelled)]);
  e.ok(['cancel', 'B2', '--why', 'landed elsewhere']);
  e.ok(['done', String(cancelled), '--note', 'the fix landed elsewhere', '--by', 'w7']);
  const all = [covered, never, cancelled];
  for (const no of all) assert.equal(column(e, no), 'checking');
  assert.doesNotMatch(e.ok(['next']), /review --debt/, 'a drained board offers no debt review: its debt waits for the release');
  assert.match(e.run(['review', '--debt', '--reviewer', 'w7']).err, /w7 worked a batch in scope or made a change it would judge, or finished a card in scope/);
  const out = e.ok(['review', '--debt']);
  assert.match(out, /^V2 open: the debt of 0 batches \(0 cards, 0 lines\) and 3 cards outside them that wait for a look · reviewer r2/m);
  const brief = e.ok(['brief', 'V2']);
  for (const [no, title, note] of [[covered, 'covered before', 'mended by hand'], [never, 'never in a batch', 'made by hand'], [cancelled, 'batch cancelled', 'the fix landed elsewhere']]) {
    assert.match(brief, new RegExp(`^${no} · ${title} \\(criterion 1\\)   \\[standard\\]$`, 'm'));
    assert.match(brief, new RegExp(`said: "${note}"`));
    assert.match(brief, new RegExp(`^${no} · ${title} \\(criterion 1\\)   \\[standard\\]   \\[see\\] .* · finished by w7 .*, not by a landing$`, 'm'));
  }
  assert.match(e.ok(['next']), new RegExp(`review open: V2 of the debt · cards ${all.join(' ')} · reviewer r2`));
  assert.match(verdict(e, 'V2', out), new RegExp(`^V2 findings: 0 batches leave the debt · looked at 3 cards outside them \\(${all.join(' ')}\\)`, 'm'));
  for (const no of all) assert.equal(column(e, no), 'done');
  assert.match(e.run(['review', '--debt']).err, /nothing landed is waiting for a debt review/);
}));

test('a card that waits for the fix of a blocker is left to that fix, and the next review takes it when the fix is dropped', withEnv({}, (e) => {
  setup(e);
  const page = e.card('page', '[see] reads well');
  land(e, page, 'B1');
  verdict(e, 'V1', e.ok(['review', '--debt']), [{ breaks: { card: page, quote: 'reads well' }, title: 'no footer', plain: 'The page ends without its footer.', why: 'seen', blocks: true, probe: inlineScript('process.exit(1)\n'), about: page }]);
  assert.equal(column(e, page), 'checking');
  assert.equal(e.run(['review', '--debt']).code, 1);
  const [fix] = e.json(['list', 'findings']).findings.map((c) => c.no);
  e.ok(['drop', String(fix), '--why', 'no footer wanted', '--words', 'no footer wanted']);
  verdict(e, 'V2', e.ok(['review', '--debt']));
  assert.equal(column(e, page), 'done');
}));

test('a look counts only for the work the review was opened on: a card finished again after it opened waits for the next one', withEnv({}, (e) => {
  setup(e);
  const card = e.card('by hand', '[see] ok');
  e.ok(['done', String(card), '--note', 'first', '--by', 'w7']);
  const out = e.ok(['review', '--debt']);
  e.ok(['return', String(card), '--words', 'again']);
  e.ok(['done', String(card), '--note', 'second', '--by', 'w7']);
  verdict(e, 'V1', out);
  assert.equal(column(e, card), 'checking');
  verdict(e, 'V2', e.ok(['review', '--debt']));
  assert.equal(column(e, card), 'done');
}));

test('the next review of an area takes what was only recorded there and what is shown, and leaves out another area; what is shown waits until the owner has looked', withEnv({}, (e) => {
  setup(e);
  const analysis = e.matter('an analysis', ['--result', 'record', '--c', '[see] read', '--area', 'ui', '--words', 'w']);
  const prototype = e.matter('a prototype', ['--result', 'show', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  const elsewhere = e.matter('elsewhere', ['--c', '[see] ok', '--area', 'db', '--words', 'w']);
  e.ok(['done', String(elsewhere), '--note', 'by hand', '--by', 'w7']);
  const copy = wtOf(e.ok(['dispatch', String(analysis)]));
  e.ok(['report', 'B1', '-'], { cwd: copy, input: JSON.stringify({ cards: { [analysis]: { state: 'done', doc: 'Three steps.' } } }) });
  const wt = wtOf(e.ok(['dispatch', String(prototype)]));
  fs.writeFileSync(path.join(wt, 'p.html'), 'p\n');
  e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { [prototype]: 'done' }, links: ['http://example.test/p'] }) });
  const out = e.ok(['review', '--debt', '--area', 'ui']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^ {3}Three steps\.$/m);
  assert.match(brief, /^ {3}recorded .* \(B1\)$/m);
  assert.match(brief, new RegExp(`^ *${prototype} · a prototype .*reads well`, 'm'));
  verdict(e, 'V1', out);
  assert.deepEqual([analysis, prototype, elsewhere].map((no) => column(e, no)), ['done', 'done', 'checking']);
  e.ok(['see', String(prototype), '--note', 'the page opens and reads well', '--words', 'the page reads well']);
}));

test('a shown card with no look criterion of its own waits for a look, and the next review gives it', withEnv({}, (e) => {
  setup(e);
  const demo = e.matter('a demo', ['--result', 'show', '--c', 'the demo opens', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(demo)]));
  fs.writeFileSync(path.join(wt, 'd.html'), 'd\n');
  e.ok(['run', 'fast'], { cwd: wt });
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [demo]: 'done' }, links: ['http://example.test/d'] }) });
  assert.equal(column(e, demo), 'checking');
  verdict(e, 'V1', e.ok(['review', '--debt']));
  assert.equal(column(e, demo), 'done');
}));
