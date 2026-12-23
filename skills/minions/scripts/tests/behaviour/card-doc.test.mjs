import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git } from '../board.mjs';

const PLAIN = 'You would read the whole analysis on the card.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const DOC = '# What\n\nThe owner takes **items** one by one.\n\n## Acceptance\n\n- an item shows its analysis\n- `minions show` prints it\n';

test('add and edit take --doc <file> or --doc -; show prints it, show --doc prints only it; a longer one is refused with its size', withEnv({ git: false }, (e) => {
  e.board('g');
  const file = path.join(e.base, 'analysis.md');
  fs.writeFileSync(file, DOC.replace(/\n/g, '\r\n'));
  e.matter('an analysed item', ['--doc', file, '--words', 'file it']);
  const ev = e.state().record.find((x) => x.do === 'card.add');
  assert.equal(ev.doc, DOC.trimEnd());
  const show = e.ok(['show', '1']);
  assert.match(show, /^document \(\d+ characters\):\n {2}# What\n\n {2}The owner takes \*\*items\*\* one by one\.\n/m);
  assert.equal(e.ok(['show', '1', '--doc']), DOC.trimEnd() + '\n');
  assert.equal(e.json(['show', '1']).doc, DOC.trimEnd());
  e.ok(['edit', '1', '--doc', '-'], { input: 'a shorter text\n' });
  assert.equal(e.ok(['show', '1', '--doc']), 'a shorter text\n');
  assert.equal(e.wrote(() => {
    const long = e.run(['edit', '1', '--doc', '-'], { input: 'x'.repeat(20001) });
    assert.equal(long.code, 1);
    assert.match(long.err, /^minions: the document is 20001 characters, and a document holds at most 20000; nothing is recorded$/m);
    const longAdd = e.run(['add', 'another', '--doc', '-', '--plain', PLAIN, '--result', 'record'], { input: 'y'.repeat(25000) });
    assert.match(longAdd.err, /the document is 25000 characters/);
  }), false);
  e.matter('no document', ['--words', 'w']);
  const none = e.run(['show', '2', '--doc']);
  assert.equal(none.code, 1);
  assert.match(none.err, /card 2 has no document\ntry: minions edit 2 --doc <file>/);
  assert.doesNotMatch(e.ok(['show', '2']), /^document/m);
}));

test('a list of cards and a report\'s found entries carry the document as one string; anything else is refused', withEnv({}, (e) => {
  e.board('g');
  assert.equal(e.wrote(() => {
    const bad = e.run(['add', '-'], { input: JSON.stringify([{ title: 'fine', plain: PLAIN, result: 'record' }, { title: 'odd', plain: PLAIN, result: 'record', doc: ['not', 'one string'] }]) });
    assert.equal(bad.code, 1);
    assert.match(bad.err, /card 2 of the list: the document is one string of markdown; nothing is recorded/);
  }), false);
  e.ok(['add', '-'], { input: JSON.stringify([{ title: 'listed', plain: PLAIN, result: 'record', doc: DOC }]) });
  assert.equal(e.ok(['show', '1', '--doc']), DOC.trimEnd() + '\n');
  e.matter('page', ['--c', '[see] looks right', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  git(wt, 'commit', '-q', '--allow-empty', '-m', '2: page');
  assert.equal(e.wrote(() => {
    const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'seen', plain: PLAIN, doc: { text: 'x' } }] }) });
    assert.equal(r.code, 1);
    assert.match(r.err, /found entry 1: the document is one string of markdown; nothing is recorded/);
  }), false);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'seen on the way', plain: PLAIN, doc: 'what I saw\n\nin detail' }] }) });
  assert.equal(e.ok(['show', '3', '--doc']), 'what I saw\n\nin detail\n');
}));

test('a brief gives a document whole when it fits its budget, and otherwise its first part and the command for the rest', withEnv({}, (e) => {
  e.board('g');
  const small = 'Example: an item of 300 words\n\nIt must show whole.';
  const big = Array.from({ length: 120 }, (_, i) => `line ${i} of a long analysis with examples`).join('\n');
  e.ok(['add', 'first', '--result', 'record', '--c', '[see] ok', '--area', 'a', '--doc', '-', '--words', 'w'], { input: small });
  e.ok(['add', 'second', '--result', 'record', '--c', '[see] ok', '--area', 'a', '--doc', '-', '--words', 'w'], { input: big });
  e.ok(['add', 'third', '--result', 'record', '--c', '[see] ok', '--area', 'a', '--doc', '-', '--words', 'w'], { input: big });
  const wt = wtOf(e.ok(['dispatch', '1', '2', '3']));
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /^1 · first.*\n {3}document:\n {3}Example: an item of 300 words\n\n {3}It must show whole\.\n {3}done when:/m);
  assert.ok(big.length < 8000 && small.length + 2 * big.length > 8000);
  assert.match(brief, /^2 · second.*\n {3}document:\n {3}line 0 of/m);
  assert.match(brief, / {3}line 119 of a long analysis with examples\n {3}done when:/);
  const third = brief.slice(brief.indexOf('3 · third'));
  assert.match(third, /^3 · third.*\n {3}document, its first part:\n {3}line 0 of/);
  assert.match(third, /\n {3}… \d+ more characters: minions show 3 --doc\n {3}done when:/);
  assert.doesNotMatch(third.slice(0, third.indexOf('done when')), /line 119/);
}));

test('a requirement takes its document when it is filed and when it is edited, loses it to an empty one, and refuses one over 20000 characters with its size', withEnv({}, (e) => {
  e.board('g', ['--words', 'w']);
  const file = path.join(e.base, 'examples.md');
  fs.writeFileSync(file, `﻿${DOC.replace(/\n/g, '\r\n')}  \r\n\r\n`);
  const no = e.leaf('items are kept', '[see] an item is kept', ['--doc', file, '--words', 'w']);
  assert.equal(e.thing(no).doc, DOC.trimEnd());
  e.ok(['edit', String(no), '--doc', '-', '--words', 'w'], { input: 'one example\r\nand another \n\n' });
  assert.equal(e.ok(['show', String(no), '--doc']), 'one example\nand another\n');
  assert.equal(e.wrote(() => {
    const long = e.run(['edit', String(no), '--doc', '-', '--words', 'w'], { input: 'x'.repeat(20001) });
    assert.equal(long.code, 1);
    assert.match(long.err, /the document is 20001 characters, and a document holds at most 20000; nothing is recorded/);
    const added = e.run(['add', 'more', '--kind', 'requirement', '--plain', PLAIN, '--c', '[see] ok', '--doc', '-'], { input: 'y'.repeat(25000) });
    assert.match(added.err, /the document is 25000 characters/);
  }), false);
  e.ok(['edit', String(no), '--doc', '-', '--words', 'w'], { input: '' });
  assert.equal(e.thing(no).doc, null);
}));
