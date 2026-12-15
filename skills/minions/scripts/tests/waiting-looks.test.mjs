import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, codeOf, wtOf, probeScript } from './helpers.mjs';

function setup(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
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
  e.ok(['add', 'covered before', '--c', '[see] reads well', '--words', 'w']);
  land(e, 1, 'B1');
  verdict(e, 'V1', e.ok(['review', '--debt']));
  assert.equal(column(e, 1), 'done');
  e.ok(['return', '1', '--words', 'not yet']);
  e.ok(['done', '1', '--note', 'mended by hand', '--by', 'w7']);
  e.ok(['add', 'never in a batch', '--c', '[see] the page looks right', '--words', 'w']);
  e.ok(['done', '2', '--note', 'made by hand', '--by', 'w7']);
  e.ok(['add', 'batch cancelled', '--c', '[see] it is there', '--words', 'w']);
  e.ok(['dispatch', '3']);
  e.ok(['cancel', 'B2', '--why', 'landed elsewhere']);
  e.ok(['done', '3', '--note', 'the fix landed elsewhere', '--by', 'w7']);
  for (const no of [1, 2, 3]) assert.equal(column(e, no), 'checking');
  assert.doesNotMatch(e.ok(['next']), /review --debt/, 'a drained board offers no debt review: its debt waits for the release');
  assert.match(e.run(['review', '--debt', '--reviewer', 'w7']).err, /w7 worked a batch in scope or made a change it would judge, or finished a card in scope/);
  const out = e.ok(['review', '--debt']);
  assert.match(out, /^V2 open: the debt of 0 batches \(0 cards, 0 lines\) and 3 cards outside them that wait for a look · reviewer r2/m);
  const brief = e.ok(['brief', 'V2']);
  for (const [no, title, note] of [[1, 'covered before', 'mended by hand'], [2, 'never in a batch', 'made by hand'], [3, 'batch cancelled', 'the fix landed elsewhere']]) {
    assert.match(brief, new RegExp(`^${no} · ${title}   \\[standard\\]$`, 'm'));
    assert.match(brief, new RegExp(`said: "${note}"`));
    assert.match(brief, new RegExp(`^${no} · ${title}   \\[standard\\]   \\[see\\] .* · finished by w7 .*, not by a landing$`, 'm'));
  }
  assert.match(e.ok(['next']), /review open: V2 of the debt · cards 1 2 3 · reviewer r2/);
  assert.match(verdict(e, 'V2', out), /^V2 findings: 0 batches leave the debt · looked at 3 cards outside them \(1 2 3\)/m);
  for (const no of [1, 2, 3]) assert.equal(column(e, no), 'done');
  assert.match(e.run(['review', '--debt']).err, /nothing landed is waiting for a debt review/);
}));

test('a card that waits for the fix of a blocker is left to that fix, and the next review takes it when the fix is dropped', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'page', '--c', '[see] reads well', '--words', 'w']);
  land(e, 1, 'B1');
  verdict(e, 'V1', e.ok(['review', '--debt']), [{ breaks: { card: 1, quote: 'reads well' }, title: 'no footer', plain: 'The page ends without its footer.', why: 'seen', blocks: true, probe: probeScript(e, 'red.mjs', 'process.exit(1)\n'), about: 1 }]);
  assert.equal(column(e, 1), 'checking');
  assert.equal(e.run(['review', '--debt']).code, 1);
  e.ok(['drop', '2', '--why', 'no footer wanted', '--words', 'no footer wanted']);
  verdict(e, 'V2', e.ok(['review', '--debt']));
  assert.equal(column(e, 1), 'done');
}));

test('a look counts only for the work the review was opened on: a card finished again after it opened waits for the next one', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'by hand', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '1', '--note', 'first', '--by', 'w7']);
  const out = e.ok(['review', '--debt']);
  e.ok(['return', '1', '--words', 'again']);
  e.ok(['done', '1', '--note', 'second', '--by', 'w7']);
  verdict(e, 'V1', out);
  assert.equal(column(e, 1), 'checking');
  verdict(e, 'V2', e.ok(['review', '--debt']));
  assert.equal(column(e, 1), 'done');
}));

test('the next review of an area takes what was only recorded there and what is shown, and leaves out another area; the branch of what is shown stays until the owner has looked', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'an analysis', '--result', 'record', '--c', '[see] read', '--area', 'ui', '--words', 'w']);
  e.ok(['add', 'a prototype', '--result', 'show', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  e.ok(['add', 'elsewhere', '--c', '[see] ok', '--area', 'db', '--words', 'w']);
  e.ok(['done', '3', '--note', 'by hand', '--by', 'w7']);
  const copy = wtOf(e.ok(['dispatch', '1']));
  e.ok(['report', 'B1', '-'], { cwd: copy, input: JSON.stringify({ cards: { 1: { state: 'done', doc: 'Three steps.' } } }) });
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'p.html', 'p\n', '2: p');
  const kept = e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: 'done' }, links: ['http://example.test/p'] }) }).match(/kept on the branch (\S+?)[;,]/)[1];
  const out = e.ok(['review', '--debt', '--area', 'ui']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^ {3}Three steps\.$/m);
  assert.match(brief, /^ {3}recorded .* \(B1\)$/m);
  assert.match(brief, /^ *2 · a prototype .*reads well/m);
  verdict(e, 'V1', out);
  assert.deepEqual([1, 2, 3].map((no) => column(e, no)), ['done', 'done', 'checking']);
  assert.ok(git(e.dir, 'branch', '--list', kept));
  e.ok(['see', '2', '--note', 'the page opens and reads well', '--words', 'the page reads well']);
  assert.equal(git(e.dir, 'branch', '--list', kept), '');
}));

test('a shown card with no look criterion of its own waits for a look, and the next review gives it', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'a demo', '--result', 'show', '--c', 'the demo opens', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'd.html', 'd\n', '1: d');
  e.ok(['run', 'fast'], { cwd: wt });
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, links: ['http://example.test/d'] }) });
  assert.equal(column(e, 1), 'checking');
  verdict(e, 'V1', e.ok(['review', '--debt']));
  assert.equal(column(e, 1), 'done');
}));
