import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const PLAIN = 'The owner would lose time.';
const TAG = 'release:0.3.0';

const card = (e, no) => e.json(['show', String(no)]);
const listed = (e, args = []) => e.json(['list', 'tags', ...args]).tags;

test('a family is recorded in lower case and the name is everything after the first colon', withEnv({}, (e) => {
  e.board('g');
  const a = e.card('a', '[see] ok', ['--tag', 'Release:0.3.0', '--tag', 'tag:Client:JB:east', '--tag', 'UX']);
  assert.deepEqual(card(e, a).tags, [TAG, 'client:JB:east', 'UX']);
}));

test('an empty family, an empty name or a family that is no word is refused and nothing is recorded', withEnv({}, (e) => {
  e.board('g');
  const a = String(e.card('a', '[see] ok', ['--tag', TAG]));
  const b = String(e.card('b', '[see] ok'));
  e.ok(['dispatch', b, '--here']);
  const under = `${e.leaf('c')}.1`;
  const refused = [
    ['add', '--under', under, '--tag', ':0.3.0', '--words', 'w'],
    ['add', '--under', under, '--tag', 'release:', '--words', 'w'],
    ['add', '--under', under, '--tag', '2026:q1', '--words', 'w'],
    ['add', '--under', under, '--tag', 'two words:x', '--words', 'w'],
    ['edit', a, '--tag', TAG, '--tag', 'epic:', '--words', 'w'],
    ['tag', ':x', '--title', 't', '--words', 'w'],
    ['tag', 'tag:release:', '--park', '--words', 'w'],
    ['decide', 'd', '--scope', 'tag::x', '--words', 'w'],
    ['decide', 'd', '--scope', 'all', '--accepts', 'tag:release:', '--words', 'w'],
    ['decide', 'd', '--scope', 'all', '--until', 'tag:release:', '--words', 'w'],
    ['ask', 'Should it wait?', '--blocks', 'tag:release:', '--words', 'w'],
    ['list', 'cards', '--tag', 'release:'],
    ['tick', 'tag::x', '--words', 'w'],
  ];
  for (const args of refused) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(args); }), false, args.join(' '));
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /a tag is refused: .*nothing is recorded/, args.join(' '));
  }
  let bulk;
  assert.equal(e.wrote(() => { bulk = e.run(['add', '-', '--words', 'w'], { input: JSON.stringify([{ under }, { under, tags: ['epic:'] }]) }); }), false);
  assert.match(bulk.err, /card 2 of the list: a tag is refused: "epic:" has an empty name/);
  let report;
  assert.equal(e.wrote(() => { report = e.run(['report', 'B1', '-'], { input: JSON.stringify({ cards: { [b]: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: PLAIN, title: 'seen', tags: [':x'] }] }) }); }), false);
  assert.match(report.err, /found entry 1: ":x" has an empty family/);
}));

test('a card carries several tags of one family, from add, edit, a list of cards and a found entry, which drops its release tags', withEnv({}, (e) => {
  e.board('g');
  const a = e.card('a', '[see] ok', ['--tag', TAG, '--tag', 'release:0.4.0']);
  assert.deepEqual(card(e, a).tags, [TAG, 'release:0.4.0']);
  e.ok(['edit', String(a), '--tag', TAG, '--tag', 'release:0.4.0', '--tag', 'release:0.5.0', '--words', 'w']);
  assert.deepEqual(card(e, a).tags, [TAG, 'release:0.4.0', 'release:0.5.0']);
  const listed = e.ok(['add', '-', '--words', 'w'], { input: JSON.stringify([{ under: `${e.leaf('b')}.1`, tags: [TAG, 'Release:0.4.0'] }]) });
  assert.deepEqual(card(e, listed.match(/^(\d+) /m)[1]).tags, [TAG, 'release:0.4.0']);
  const worked = e.card('worked', '[see] ok', ['--tag', 'epic:billing', '--tag', 'epic:search']);
  e.ok(['dispatch', String(worked), '--here']);
  e.ok(['report', 'B1', '-'], { input: JSON.stringify({ cards: { [worked]: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: PLAIN, title: 'seen on the way', tags: [TAG, 'Release:0.4.0', 'epic:billing', 'Epic:search'] }] }) });
  assert.deepEqual(e.json(['list', 'cards']).cards.find((c) => c.title === 'seen on the way').tags, ['epic:billing', 'epic:search']);
}));

test('a tag with a family names cards in a card list, after the prefix, and narrows the gate', withEnv({}, (e) => {
  e.board('g');
  const idea = Number(e.ok(['add', '--under', `${e.leaf('an idea')}.1`]).match(/^(\d+) /m)[1]);
  e.ok(['edit', String(idea), '--tag', TAG, '--words', 'w']);
  assert.match(e.ok(['accept', 'tag:Release:0.3.0', '--words', 'w']), new RegExp(`^accepted ${idea}: ready`, 'm'));
  assert.match(e.run(['gate', '--tag', 'tag:Release:0.3.0']).out, new RegExp(`^open: ${idea} ready$`, 'm'));
}));

test('list tags prints the tags by family, those with none last, and --family narrows it', withEnv({}, (e) => {
  e.board('g');
  e.card('a', '[see] ok', ['--tag', 'ux', '--tag', TAG, '--tag', 'epic:plan']);
  e.ok(['add', '--under', `${e.leaf('b')}.1`, '--tag', TAG]);
  e.ok(['tag', 'epic:plan', '--title', 'The plan', '--words', 'w']);
  e.ok(['tag', 'release:0.4.0', '--park', '--words', 'w']);

  assert.equal(e.ok(['list', 'tags']).trim(), [
    'epic:', '  epic:plan (The plan) · open · 1 ready',
    'release:', '  release:0.3.0 · open · 1 ideas · 1 ready', '  release:0.4.0 · put away · no cards',
    'no family:', '  ux · open · 1 ready',
  ].join('\n'));
  assert.deepEqual(listed(e).map((t) => [t.tag, t.family, t.title, t.state, t.columns.ready, t.columns.ideas]), [
    ['epic:plan', 'epic', 'The plan', 'open', 1, 0],
    [TAG, 'release', null, 'open', 1, 1],
    ['release:0.4.0', 'release', null, 'parked', 0, 0],
    ['ux', null, null, 'open', 1, 0],
  ]);
  assert.deepEqual(listed(e, ['--family', 'Release']).map((t) => t.tag), [TAG, 'release:0.4.0']);
  assert.equal(e.ok(['list', 'tags', '--family', 'client']).trim(), 'no tags');
  assert.deepEqual(e.json(['board']).families, ['epic', 'release']);
}));

test('a new tag from a caller that is not the session that leads the board is refused, and the refusal lists the tags by family', withEnv({}, (e) => {
  e.board('g');
  e.card('a', '[see] ok', ['--tag', 'ux', '--tag', TAG, '--tag', 'epic:plan']);
  const under = `${e.leaf('b')}.1`;
  const r = e.run(['add', '--under', under, '--tag', 'epic:new', '--by', 'agentA']);
  assert.equal(r.code, 1);
  assert.match(r.err, /there is no tag epic:new, and a new tag is the console's: the session that leads the board starts it; the tags that exist, by family: epic \(epic:plan\) · release \(release:0\.3\.0\) · no family \(ux\); nothing is recorded\n/);
  e.ok(['add', '--under', under, '--tag', 'Release:0.3.0']);
}));

test('the tags of a family are listed in the order of their numbers', withEnv({ git: false }, (e) => {
  e.board('g');
  const releases = ['release:0.2.0', 'release:0.9.0', 'release:0.10.0', 'release:0.11.0'];
  e.card('a', '[see] ok', [...releases].reverse().flatMap((t) => ['--tag', t]));
  assert.deepEqual(listed(e, ['--family', 'release']).map((t) => t.tag), releases);
  assert.match(e.ok(['list', 'tags']), /release:0\.2\.0.*\n.*release:0\.9\.0.*\n.*release:0\.10\.0.*\n.*release:0\.11\.0/);
  assert.match(e.run(['add', '--under', `${e.leaf('b')}.1`, '--tag', 'epic:new', '--by', 'agentA']).err, /release:0\.2\.0, release:0\.9\.0, release:0\.10\.0, release:0\.11\.0/);
}));

test('a tag with a space or a comma in its name is refused where it is filed, since no rule or card list could name it', withEnv({}, (e) => {
  e.board('g');
  const a = String(e.card('a', '[see] ok', ['--tag', 'q1']));
  const under = `${e.leaf('c')}.1`;
  for (const args of [
    ['add', '--under', under, '--tag', 'next release', '--words', 'w'],
    ['add', '--under', under, '--tag', 'one,two', '--words', 'w'],
    ['add', '--under', under, '--tag', 'release:0.3 beta', '--words', 'w'],
    ['edit', a, '--tag', 'a b', '--words', 'w'],
    ['tag', 'next release', '--title', 't', '--words', 'w'],
  ]) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(args); }), false, args.join(' '));
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /a tag is refused: .*a space or a comma.*nothing is recorded/, args.join(' '));
  }
  e.card('b', '[see] ok', ['--tag', 'next-release']);
}));
