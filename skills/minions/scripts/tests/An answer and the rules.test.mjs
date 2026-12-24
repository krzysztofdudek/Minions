import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const card = (e, title) => e.ok(['add', '--tag', 'feature:work', title, '--c', 'works', '--area', title, '--words', 'w']);
const rules = (e) => e.json(['list', 'decisions']).decisions;

test('an answer of the lead reaches the cards its question holds in their next brief and makes no rule', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  card(e, 'one');
  card(e, 'two');
  e.ok(['dispatch', '1']);
  e.ok(['ask', 'Which database?', '--to', 'lead', '--blocks', '1,2']);
  assert.match(e.ok(['answer', 'Q1', 'use sqlite']), /no rule: the next brief of cards 1 2 prints it/);
  assert.deepEqual(rules(e), []);
  const line = /card 1 · Q1: "Which database\?" answered by the lead: "use sqlite"/;
  assert.match(e.ok(['brief', 'B1']), line);
  e.ok(['dispatch', '2']);
  assert.match(e.ok(['brief', 'B2']), /card 2 · Q1: "Which database\?" answered by the lead: "use sqlite"/);
  e.ok(['takeover', 'B1', '--why', 'gone', '--hand', '--carrier', 'another']);
  assert.match(e.ok(['brief', 'B1']), line);
  assert.match(e.ok(['show', '1']), line);
  assert.match(e.ok(['show', 'Q1']), /answered by lead: use sqlite/);
  assert.doesNotMatch(e.ok(['rules', '1']), /sqlite/);
}));

test("answer records who answered and the option picked, and only the owner's becomes a rule, on the scope he names, the cards held or the scope asked with", withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  card(e, 'one');
  card(e, 'two');
  e.ok(['ask', 'Which colour?', '--to', 'outside', '--who', 'Ann', '--default', 'blue', '--blocks', '1']);
  e.ok(['answer', 'Q1', 'red', '--who', 'Ann', '--pick', 'none']);
  assert.deepEqual(rules(e), []);
  assert.match(e.ok(['show', 'Q1']), /answered by lead, given by Ann: red/);
  assert.match(e.ok(['show', '1']), /answered by the lead, given by Ann: "red"/);

  const ask = (text, extra) => e.ok(['ask', text, '--context', 'The page has a title, and two are possible.', '--option', 'long => it says more', '--option', 'short => it fits the menu', '--recommend', '2', '--because', 'the menu is narrow', ...extra]);
  ask('Which title for the page?', ['--blocks', '1']);
  assert.match(e.ok(['answer', 'Q2', '--pick', '2', '--words', 'short']), /with option 2.*recorded as D1/s);
  assert.match(e.ok(['show', 'Q2']), /answered by owner \("short"\): short/);
  ask('Which title for the menu?', ['--meanwhile', '2', '--allowed-by', 'go on with what you recommend', '--blocks', '2']);
  e.ok(['answer', 'Q3', 'long', '--pick', '1', '--words', 'long', '--scope', 'area:menu']);
  e.ok(['tag', 'feature:work', '--c', '[owner] the page reads well', '--words', 'w']);
  ask('Which title for the line of work?', ['--tag', 'feature:work']);
  e.ok(['answer', 'Q4', 'short', '--read', 'rule', '--words', 'short']);
  const scopes = rules(e).map((d) => d.scope.join(' '));
  assert.equal(scopes.length, 3);
  assert.match(e.ok(['show', 'D1']), /card 1/);
  assert.match(e.ok(['show', 'D2']), /area:menu|area menu/);
  assert.match(e.ok(['show', 'D3']), /tag feature:work/);
}));

test('a long answer of the lead to a stopped card is printed whole, in its brief and on the card', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  card(e, 'one');
  const long = `${'the rows go into the file in the order they were read, '.repeat(30)}and the last word is kept`;
  e.ok(['dispatch', '1']);
  e.ok(['report', 'B1', '-'], { cwd: e.json(['show', 'B1']).worktree, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'in which order do the rows go?' } } }) });
  e.ok(['answer', 'Q1', long]);
  assert.ok(e.ok(['brief', 'B1']).includes(long));
  assert.ok(e.ok(['show', '1']).includes(long));
}));

test('a question to the owner that holds no card is refused without the scope its answer will hold for, and his answer is a rule with that scope', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'menu', '--words', 'w']);
  const ask = ['ask', 'Which title for the menu?', '--context', 'The page has a title, and two are possible.', '--option', 'long => it says more', '--option', 'short => it fits the menu', '--recommend', '2', '--because', 'the menu is narrow', '--nothing-waits'];
  const before = e.json(['list', 'questions']);
  const refused = e.run(ask);
  assert.notEqual(refused.code, 0);
  const said = refused.all;
  assert.match(said, /--scope/);
  assert.match(said, /card:<cards>/);
  assert.match(said, /area:<a> \(here: menu\)/);
  assert.match(said, /feature:work/);
  assert.deepEqual(e.json(['list', 'questions']), before);
  e.ok([...ask, '--scope', 'area:menu']);
  assert.match(e.ok(['owner']), /the answer will hold for: area:menu/);
  assert.match(e.ok(['show', 'Q1']), /the answer will hold for: area:menu/);
  e.ok(['answer', 'Q1', 'short', '--read', 'rule', '--words', 'short']);
  assert.deepEqual(rules(e).map((d) => d.scope.join(' ')), ['area:menu']);
}));

test('a card the question holds gets the owner\'s answer as a rule also when the question was asked with a scope that does not reach it', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'api', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'menu', '--words', 'w']);
  const ask = ['ask', 'Which title for the menu?', '--context', 'The page has a title, and two are possible.', '--option', 'long => it says more', '--option', 'short => it fits the menu', '--recommend', '2', '--because', 'the menu is narrow', '--blocks', '1'];
  assert.notEqual(e.run([...ask, '--scope', ' ']).code, 0);
  assert.deepEqual(e.json(['list', 'questions']).questions, []);
  e.ok([...ask, '--scope', 'area:menu']);
  e.ok(['answer', 'Q1', 'zebra title', '--read', 'rule', '--words', 'zebra title']);
  assert.deepEqual(rules(e).map((d) => d.scope.join(' ')), ['area:menu', 'card:1']);
  e.ok(['dispatch', '1']);
  assert.match(e.ok(['brief', 'B1']), /zebra title/);
}));
