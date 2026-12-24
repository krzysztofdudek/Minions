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
  e.ok(['answer', 'Q2', '--read', 'rule', '--words', 'go on as planned']);
  e.ok(['answer', 'Q3', '--read', 'rule', '--words', 'go on as planned']);
  for (const no of [named, ref, tagged]) assert.equal(blocked(e, no), false, `card ${no} is free once answered`);
}));

test('an answer to a question whose work went on names the option picked or none, and any other than the one the work went on with prints what to file', withEnv({ git: false }, (e) => {
  e.board('the goal', ['--words', 'go']);
  const no = e.matter('a card', ['--words', 'w']);
  for (const q of ['Which way?', 'Which order?', 'Which line?']) e.ok(['ask', q, ...parts({ meanwhile: 'go on as planned', blocks: String(no) })]);
  const unsaid = e.run(['answer', 'Q1', 'as planned', '--read', 'rule', '--words', 'as planned']);
  assert.equal(unsaid.code, 1);
  assert.match(unsaid.all, /names the option picked.*in --pick; nothing is recorded/);
  assert.equal(e.wrote(() => e.run(['answer', 'Q1', 'as planned', '--read', 'rule', '--words', 'as planned'])), false);
  assert.doesNotMatch(e.ok(['answer', 'Q1', '--pick', '1', '--words', 'yes']), /must be undone/);
  assert.match(e.ok(['answer', 'Q2', '--pick', '2', '--words', 'change']), /file what must be undone .*--from Q2/);
  assert.match(e.ok(['answer', 'Q3', '--read', 'rule', '--pick', 'none', '--words', 'neither']), /file what must be undone .*--from Q3/);
}));

const tagBoard = (e) => {
  e.board('the goal', ['--words', 'go']);
  const tagged = e.matter('the card of the tag', ['--tag', 'rel', '--words', 'w']);
  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'w']);
  return tagged;
};
const toOwner = (about = {}, ...more) => ['ask', 'Which way for him?', ...parts(about), '--scope', 'once', ...more];

test('a question on a tag or a reference that is passed to the owner keeps their cards until he answers, and no tick decides it', withEnv({ git: false }, (e) => {
  const tagged = tagBoard(e);
  const ref = e.matter('the card of the reference', ['--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['ask', 'Which way?', '--to', 'lead', '--tag', 'rel', '--blocks', 'jira:A-1']);
  e.ok(toOwner());
  assert.match(e.ok(['answer', 'Q1', 'asked the owner: Q2']), new RegExp(`cards? .*wait`));
  for (const no of [tagged, ref]) assert.equal(blocked(e, no), true, `card ${no} waits`);
  e.ok(['tick', 'tag:rel', '--words', 'w']);
  assert.match(e.ok(['owner']), /Which way for him\?/);
  assert.equal(blocked(e, tagged), true);
  e.ok(['answer', 'Q2', 'one', '--read', 'rule', '--words', 'one']);
  for (const no of [tagged, ref]) assert.equal(blocked(e, no), false);
}));

test('a question an option of which acts on a card or a tag, or whose scope names one, takes no --nothing-waits', withEnv({ git: false }, (e) => {
  const tagged = tagBoard(e);
  const ask = (...more) => ['ask', 'Should that work be dropped?', ...parts(), ...more];
  for (const more of [
    ['--scope', 'once', '--act', `1 drop ${tagged}`],
    ['--scope', 'once', '--act', '1 tick tag:rel'],
    ['--scope', `card:${tagged}`],
    ['--scope', 'tag:rel'],
  ]) {
    const r = e.run(ask(...more));
    assert.equal(r.code, 1, more.join(' '));
    assert.match(r.all, /--nothing-waits is for a question about no card/, more.join(' '));
  }
}));

test('a pick of none goes against a default that is none of the options', withEnv({ git: false }, (e) => {
  tagBoard(e);
  e.ok(['ask', 'Which format?', '--to', 'lead', '--option', 'JSON', '--option', 'YAML', '--default', 'keep the format we have', '--tag', 'rel']);
  assert.match(e.ok(['answer', 'Q1', 'use TOML', '--pick', 'none']), /file what must be undone/);
}));

test('a question on a tag cannot be put off until its own cards are done', withEnv({ git: false }, (e) => {
  const tagged = tagBoard(e);
  for (const until of ['rel', String(tagged)]) {
    const r = e.run(toOwner({ tag: 'rel' }, '--not-before', until));
    assert.equal(r.code, 1, until);
    assert.match(r.all, /never comes; nothing is recorded/);
  }
}));

test('a finished card beside a tag with open cards leaves the question standing, and a withdrawal frees what it held', withEnv({ git: false }, (e) => {
  const tagged = tagBoard(e);
  const done = e.matter('a finished card', ['--words', 'w']);
  e.ok(['done', String(done), '--note', 'written']);
  e.ok(toOwner({ blocks: String(done) }, '--tag', 'rel'));
  assert.equal(blocked(e, tagged), true);
  assert.match(e.ok(['owner']), /Which way for him\?/);
  e.ok(['withdraw', 'Q1', '--why', 'settled elsewhere', '--words', 'w']);
  assert.equal(blocked(e, tagged), false);
}));

test('a question to someone outside holds its tag until the answer, and takes one answer', withEnv({ git: false }, (e) => {
  const tagged = tagBoard(e);
  e.ok(['ask', 'Which port?', '--to', 'outside', '--who', 'the bank', '--default', 'the old one', '--tag', 'rel']);
  assert.equal(blocked(e, tagged), true);
  e.ok(['answer', 'Q1', 'the old one', '--who', 'the bank', '--pick', '1']);
  assert.equal(blocked(e, tagged), false);
  assert.match(e.run(['answer', 'Q1', 'another', '--who', 'the bank']).all, /is answered already/);
}));

test('a question to the lead that went on with a sentence of the owner holds nothing after it is passed to him', withEnv({ git: false }, (e) => {
  const tagged = tagBoard(e);
  e.ok(['ask', 'Which way?', '--to', 'lead', '--option', 'a', '--option', 'b', '--meanwhile', '1', '--allowed-by', 'go on', '--blocks', String(tagged)]);
  e.ok(toOwner());
  e.ok(['answer', 'Q1', 'asked the owner: Q2', '--same-as', 'none']);
  assert.equal(blocked(e, tagged), false);
}));
