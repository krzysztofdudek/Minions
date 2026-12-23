import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const context = (e) => JSON.parse(e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) })).hookSpecificOutput.additionalContext;
const numbers = (text) => [...text.matchAll(/^- D(\d+) /gm)].map((m) => Number(m[1]));
const decide = (e, text, ...flags) => e.ok(['decide', text, ...flags, '--words', 'his word']);
const long = `a rule for the lead ${'and more '.repeat(40)}to its very end`;

test('one command prints whole the boundaries and the rules that reach a role, none of a card and none recorded once, and the session start names it', withEnv({}, (e) => {
  e.board('g');
  const no = String(e.card('a card', 'works', ['--tag', 'ux', '--words', 'w']));
  decide(e, long, '--scope', 'lead');
  decide(e, 'never push', '--boundary', '--scope', 'all');
  decide(e, 'workers commit often', '--scope', 'worker');
  decide(e, 'the ux stays plain', '--scope', 'tag:ux');
  decide(e, 'this card keeps its name', '--scope', `card:${no}`);
  decide(e, 'said one time', '--scope', 'once');
  const lead = e.ok(['rules', 'lead']);
  assert.deepEqual(numbers(lead), [2, 1, 4]);
  assert.ok(lead.includes(long));
  assert.deepEqual(numbers(e.ok(['rules', 'worker'])), [2, 3, 4]);
  assert.deepEqual(numbers(e.ok(['rules', 'reviewer'])), [2, 4]);
  assert.match(context(e), /^Rules that reach you: 3\. All of them, whole: minions rules lead$/m);
}));

test('next leaves out what is hung on a card or recorded once, and an ending of a rule', withEnv({}, (e) => {
  e.board('g');
  const no = String(e.card('a card', 'works', ['--words', 'w']));
  decide(e, 'the older rule', '--scope', 'lead');
  decide(e, 'a rule that ends', '--scope', 'lead');
  decide(e, 'never push', '--boundary', '--scope', 'all');
  decide(e, 'this card keeps its name', '--scope', `card:${no}`);
  decide(e, 'said one time', '--scope', 'once');
  e.ok(['overturn', 'D2', '--words', 'no more']);
  decide(e, 'the newer rule', '--scope', 'lead');
  assert.deepEqual(numbers(e.ok(['next'])), [3, 7, 1]);
}));

test('list decisions keeps a rule of a card only while that card is open', withEnv({}, (e) => {
  e.board('g');
  const no = String(e.matter('a matter'));
  decide(e, 'this card keeps its name', '--scope', `card:${no}`);
  const listed = () => e.json(['list', 'decisions']).decisions.map((d) => d.label);
  assert.deepEqual(listed(), ['D1']);
  e.ok(['drop', no, '--why', 'not needed', '--words', 'drop it']);
  assert.deepEqual(listed(), []);
  assert.deepEqual(e.json(['list', 'decisions', '--all']).decisions.map((d) => d.label), ['D1']);
}));
