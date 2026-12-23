import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv } from '../board.mjs';

const context = (e) => JSON.parse(e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) })).hookSpecificOutput.additionalContext;
const numbers = (text) => [...text.matchAll(/^- D(\d+) /gm)].map((m) => Number(m[1]));

test('next and the session context print every rule in force for the console, one line each, the newest first', withEnv({}, (e) => {
  e.board('g');
  for (let i = 1; i <= 7; i++) e.ok(['decide', `rule ${i}\nsecond line of ${i}`, '--scope', 'lead', '--words', 'his word']);
  for (const text of [e.ok(['next']), context(e)]) {
    assert.deepEqual(numbers(text), [7, 6, 5, 4, 3, 2, 1]);
    assert.match(text, /^- D7 \(owner: "his word"\): rule 7 second line of 7$/m);
    assert.doesNotMatch(text, /more: .*list decisions/);
  }
  e.ok(['decide', 'never push', '--boundary', '--scope', 'all', '--words', 'no push']);
  assert.deepEqual(numbers(e.ok(['next'])), [8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(numbers(context(e)), [8, 7, 6, 5, 4, 3, 2, 1]);
}));

// with the engine off and no lead thread named, a cut start says so among the lines it never cuts
function engineOn(e) {
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'w']);
}

test('a session context over its limit leaves out its moves first and keeps its work, its boundaries, its rules and its closing line', withEnv({}, (e) => {
  e.board('g');
  e.ok(['decide', 'never push', '--boundary', '--scope', 'all', '--words', 'no push']);
  e.ok(['decide', 'a rule for the lead', '--scope', 'lead', '--words', 'his word']);
  engineOn(e);
  const short = context(e);
  assert.match(short, /^moves:$/m);
  e.ok(['goal', 'h'.repeat(6040 - short.length + 1), '--words', 'zmien cel']);
  const text = context(e);
  assert.ok(text.length <= 6000, String(text.length));
  assert.doesNotMatch(text, /^moves:/m);
  assert.match(text, /^Left out to fit 6000 characters: 1 move\.$/m);
  assert.match(text, /^cards: /m);
  assert.match(text, /^- D1 \(owner: "no push"\): never push$/m);
  assert.match(text, /^- D2 \(owner: "his word"\): a rule for the lead$/m);
  assert.match(text.split('\n').at(-1), /minions next prints the page whole\.$/);
}));

test('a session context still over its limit once its moves are left out loses its lines of work in progress from the last up, and no boundary or rule', withEnv({}, (e) => {
  e.board('g');
  e.ok(['decide', 'never push', '--boundary', '--scope', 'all', '--words', 'no push']);
  e.ok(['decide', 'a rule for the lead', '--scope', 'lead', '--words', 'his word']);
  engineOn(e);
  const carried = [];
  for (let i = 1; i <= 30; i++) {
    const no = e.card(`card ${i} ${'t'.repeat(60)}`, '[see] it is there', ['--words', 'yes']);
    carried.push(no);
    e.ok(['carry', String(no), '--carrier', `thread ${i}`, '--progress', path.join(e.dir, `progress ${i}.md`)]);
  }
  const text = context(e);
  assert.ok(text.length <= 6000, String(text.length));
  assert.doesNotMatch(text, /^moves:/m);
  const kept = [...text.matchAll(/^in work outside a batch: card (\d+) /gm)].map((m) => Number(m[1]));
  assert.ok(kept.length > 0 && kept.length < 30, String(kept.length));
  assert.deepEqual(kept, carried.slice(0, kept.length));
  assert.match(text, new RegExp(`^Left out to fit 6000 characters: 1 move and ${30 - kept.length} lines of work in progress\\.$`, 'm'));
  assert.match(text, /^cards: /m);
  assert.match(text, /^- D1 \(owner: "no push"\): never push$/m);
  assert.match(text, /^- D2 \(owner: "his word"\): a rule for the lead$/m);
  assert.match(text.split('\n').at(-1), /minions next prints the page whole\.$/);
}));

test('a session context whose boundaries and rules alone pass its limit keeps every one of them, says so in one line and closes with the command that prints the page whole', withEnv({}, (e) => {
  e.board('g');
  e.ok(['decide', 'never push', '--boundary', '--scope', 'all', '--words', 'no push']);
  for (let i = 2; i <= 50; i++) e.ok(['decide', `rule ${i} ${'x'.repeat(150)}`, '--scope', 'lead', '--words', 'his word']);
  assert.equal(numbers(e.ok(['next'])).length, 50);
  const text = context(e);
  assert.ok(text.length > 6000, String(text.length));
  assert.deepEqual(numbers(text), [1, ...Array.from({ length: 49 }, (_, i) => 50 - i)]);
  assert.match(text, /^Nothing else is left to drop: the lines that stay pass 6000 characters\.$/m);
  assert.doesNotMatch(text, /^… \d+ more/m);
  assert.match(text.split('\n').at(-1), /^Use the minions skill for how to work the board\. .* minions next prints the page whole\.$/);
  assert.match(text, /^The tool: /m);
}));
