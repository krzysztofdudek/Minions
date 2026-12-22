import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from '../board.mjs';

const SAID = 'go on with what you recommend';
const column = (e, no) => e.json(['show', String(no)]).column;
const blocked = (e, no) => !!e.json(['show', String(no)]).blocked;

test('an open question holds the cards, references and tag it is about, goes on only with a sentence of the owner, and takes no --nothing-waits beside them', withEnv({ git: false }, (e) => {
  e.board('the goal', ['--words', 'go']);
  const named = e.matter('the named card', ['--words', 'w']);
  const ref = e.matter('the card of the reference', ['--ref', 'jira:A-1', '--words', 'w']);
  const tagged = e.matter('the card of the tag', ['--tag', 'rel', '--words', 'w']);
  const free = e.matter('a card no question is about', ['--words', 'w']);
  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'w']);

  const bare = ['ask', '--scope', 'once', 'Which way?', ...parts({ meanwhile: 'go on as planned', blocks: String(named) })];
  const at = bare.indexOf('--allowed-by');
  const without = e.run([...bare.slice(0, at), ...bare.slice(at + 2)]);
  assert.equal(without.code, 1);
  assert.match(without.all, /--meanwhile needs it in --allowed-by/);
  assert.equal(e.wrote(() => e.run([...bare.slice(0, at), ...bare.slice(at + 2)])), false);

  const nothing = ['ask', '--scope', 'once', 'Which way?', ...parts()];
  for (const given of [['--blocks', String(named)], ['--blocks', 'jira:A-1'], ['--tag', 'rel']]) {
    assert.match(e.run([...nothing, ...given]).all, /--nothing-waits is for a question about no card/, given.join(' '));
  }
  for (const context of [`It is about card ${named}.`, 'It is about jira:A-1.', 'It is about the tag rel.']) {
    assert.match(e.run(['ask', '--scope', 'once', 'Which way?', ...parts({ context })]).all, /--nothing-waits is for a question about no card|does not stand/, context);
  }

  const goes = e.ok(bare);
  assert.match(goes, new RegExp(`holds nothing.*${SAID}`));
  assert.equal(blocked(e, named), false);

  e.ok(['ask', 'Which order?', ...parts({ blocks: `${named} jira:A-1` })]);
  e.ok(['ask', 'Which line?', ...parts({ tag: 'rel' })]);
  for (const no of [named, ref, tagged]) assert.equal(blocked(e, no), true, `card ${no} waits`);
  assert.equal(blocked(e, free), false);
  assert.equal(column(e, free), 'ready');
  e.ok(['answer', 'Q2', 'go on as planned', '--words', 'go on']);
  e.ok(['answer', 'Q3', 'go on as planned', '--words', 'go on']);
  for (const no of [named, ref, tagged]) assert.equal(blocked(e, no), false, `card ${no} is free once answered`);
}));

test('an answer to a question whose work went on names the option picked or none, and any other than the one the work went on with prints what to file', withEnv({ git: false }, (e) => {
  e.board('the goal', ['--words', 'go']);
  const no = e.matter('a card', ['--words', 'w']);
  for (const q of ['Which way?', 'Which order?', 'Which line?']) e.ok(['ask', q, ...parts({ meanwhile: 'go on as planned', blocks: String(no) })]);
  const unsaid = e.run(['answer', 'Q1', 'as planned', '--words', 'as planned']);
  assert.equal(unsaid.code, 1);
  assert.match(unsaid.all, /names the option picked.*in --pick; nothing is recorded/);
  assert.equal(e.wrote(() => e.run(['answer', 'Q1', 'as planned', '--words', 'as planned'])), false);
  assert.doesNotMatch(e.ok(['answer', 'Q1', '--pick', '1', '--words', 'yes']), /must be undone/);
  assert.match(e.ok(['answer', 'Q2', '--pick', '2', '--words', 'change']), /file what must be undone .*--from Q2/);
  assert.match(e.ok(['answer', 'Q3', 'neither of them', '--pick', 'none', '--words', 'neither']), /file what must be undone .*--from Q3/);
}));
