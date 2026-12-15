import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts, beforeTracing } from './helpers.mjs';
import { append } from '../lib/store.mjs';

const PLAIN = 'The owner would lose time.';
const TAG = 'release:0.3.0';

const card = (e, no) => e.json(['show', String(no)]);
const listed = (e, args = []) => e.json(['list', 'tags', ...args]).tags;
const column = (e, no) => e.json(['list', 'cards']).cards.find((c) => c.no === no).column;
const decision = (e, label) => e.events().filter((x) => x.do === 'decision').find((x) => `D${x.no}` === label);

test('a family is recorded in lower case and the name is everything after the first colon', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', 'Release:0.3.0', '--tag', 'tag:Client:JB:east', '--tag', 'UX', '--words', 'w']);
  assert.deepEqual(card(e, 1).tags, [TAG, 'client:JB:east', 'UX']);
}));

test('an empty family, an empty name or a family that is no word is refused and nothing is recorded', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', TAG, '--words', 'w']);
  e.ok(['add', 'b', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '2', '--here']);
  const before = e.events().length;
  const refused = [
    ['add', 'c', '--tag', ':0.3.0', '--words', 'w'],
    ['add', 'c', '--tag', 'release:', '--words', 'w'],
    ['add', 'c', '--tag', '2026:q1', '--words', 'w'],
    ['add', 'c', '--tag', 'two words:x', '--words', 'w'],
    ['edit', '1', '--tag', TAG, '--tag', 'epic:', '--words', 'w'],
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
    const r = e.run(args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /a tag is refused: .*nothing is recorded/, args.join(' '));
  }
  const bulk = e.run(['add', '-', '--words', 'w'], { input: JSON.stringify([{ title: 'c' }, { title: 'd', tags: ['epic:'] }]) });
  assert.match(bulk.err, /card 2 of the list: a tag is refused: "epic:" has an empty name/);
  const report = e.run(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 2: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: PLAIN, title: 'seen', tags: [':x'] }] }) });
  assert.match(report.err, /found entry 1: ":x" has an empty family/);
  assert.equal(e.events().length, before);
}));

test('a card carries several tags of one family, from add, edit, a list of cards and a found entry, which drops its release tags', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', TAG, '--tag', 'release:0.4.0', '--words', 'w']);
  assert.deepEqual(card(e, 1).tags, [TAG, 'release:0.4.0']);
  e.ok(['edit', '1', '--tag', TAG, '--tag', 'release:0.4.0', '--tag', 'release:0.5.0', '--words', 'w']);
  assert.deepEqual(card(e, 1).tags, [TAG, 'release:0.4.0', 'release:0.5.0']);
  e.ok(['add', '-', '--words', 'w'], { input: JSON.stringify([{ title: 'b', c: '[see] ok', tags: [TAG, 'Release:0.4.0'] }]) });
  assert.deepEqual(card(e, 2).tags, [TAG, 'release:0.4.0']);
  e.ok(['add', 'worked', '--c', '[see] ok', '--tag', 'epic:billing', '--tag', 'epic:search', '--words', 'w']);
  e.ok(['dispatch', '3', '--here']);
  e.ok(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 3: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: PLAIN, title: 'seen on the way', tags: [TAG, 'Release:0.4.0', 'epic:billing', 'Epic:search'] }] }) });
  assert.deepEqual(e.json(['list', 'cards']).cards.find((c) => c.title === 'seen on the way').tags, ['epic:billing', 'epic:search']);
}));

test('tag:release:0.3.0 works as a scope, an accepts selector, an end, a hold, a filter, a tick and in putting the tag away', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', TAG, '--words', 'w']);
  e.ok(['add', 'other', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'the release ships', '--kind', 'requirement', '--plain', 'The release ships.', '--words', 'w']);
  e.ok(['add', 'the release is out', '--kind', 'requirement', '--from', '3', '--plain', 'The release is out.', '--c', '[see] the release is out', '--words', 'w']);

  assert.match(e.ok(['decide', 'keep it small', '--scope', 'tag:Release:0.3.0']), /^D1 recorded: reaches every brief holding tag release:0\.3\.0 or a tag under it$/m);
  assert.deepEqual(decision(e, 'D1').scope, [`tag:${TAG}`]);

  e.ok(['decide', 'ideas of this release start', '--scope', 'once', '--accepts', 'tag:Release:0.3.0', '--words', 'w']);
  e.ok(['add', '--plain', PLAIN, 'let in', '--c', '[see] ok', '--tag', TAG, '--from', '4']);
  assert.equal(column(e, 5), 'ready');

  for (const until of ['tag:Release:0.3.0', 'release:0.3.0']) e.ok(['decide', `until ${until}`, '--scope', 'worker', '--until', until, '--words', 'w']);
  assert.deepEqual([decision(e, 'D3').until, decision(e, 'D4').until], [`tag:${TAG}`, `tag:${TAG}`]);

  assert.match(e.ok(['ask', 'Should the release wait?', ...parts({ blocks: 'tag:release:0.3.0' })]), /^Q1 asked to the owner: holds cards 1 5$/m);
  assert.match(e.ok(['ask', 'Should the ticket wait?', ...parts({ blocks: 'release:0.3.0' })]), /holds release:0\.3\.0 \(no card yet\)/);

  for (const tag of ['tag:release:0.3.0', TAG]) assert.deepEqual(e.json(['list', 'cards', '--tag', tag]).cards.map((c) => c.no), [1, 5]);

  e.ok(['tag', 'tag:release:0.3.0', '--c', '[owner] ships well', '--words', 'w']);
  assert.match(e.ok(['tick', 'tag:release:0.3.0', '--words', 'it ships well']), /^ticked tag release:0\.3\.0$/m);

  assert.match(e.ok(['tag', 'tag:release:0.3.0', '--park', '--words', 'w']), /^tag release:0\.3\.0 parked: 2 cards put away$/m);
  assert.equal(column(e, 1), 'parked');
  assert.match(e.ok(['tag', 'tag:release:0.3.0', '--unpark', '--words', 'w']), /^tag release:0\.3\.0 back$/m);
  assert.notEqual(column(e, 1), 'parked');

  e.ok(['drop', 'tag:release:0.3.0', '--why', 'the release ships without them', '--words', 'w']);
  e.ok(['tag', 'tag:release:0.3.0', '--close', '--words', 'w']);
  const inForce = e.json(['list', 'decisions']).decisions.filter((d) => d.inForce).map((d) => d.label);
  assert.ok(!inForce.includes('D3') && !inForce.includes('D4'), inForce.join(' '));
}));

test('a tag with a family names cards in a card list, after the prefix, and narrows the gate', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', '--plain', PLAIN, 'an idea', '--c', '[see] ok', '--kind', 'idea']);
  e.ok(['edit', '1', '--tag', TAG, '--words', 'w']);
  assert.match(e.ok(['accept', 'tag:Release:0.3.0', '--words', 'w']), /^accepted 1: ready/m);
  assert.match(e.run(['gate', '--tag', 'tag:Release:0.3.0']).out, /^open: 1 ready$/m);
}));

test('a tag recorded before families existed is still found as it is written', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  append(e.dir, { by: 'owner', words: 'w' }, [{ do: 'card.add', no: '+', title: 'filed long ago', criteria: [], tags: ['Area:UI', 'odd:'], after: [], caused_by: [] }]);
  for (const tag of ['Area:UI', 'odd:']) assert.deepEqual(e.json(['list', 'cards', '--tag', tag]).cards.map((c) => c.no), [1], tag);
  e.ok(['edit', '1', '--tag', 'Area:UI', '--tag', 'odd:', '--tag', 'ux', '--words', 'w']);
  assert.deepEqual(card(e, 1).tags, ['Area:UI', 'odd:', 'ux']);
}));

test('list tags prints the tags by family, those with none last, and --family narrows it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', 'ux', '--tag', TAG, '--tag', 'epic:plan', '--words', 'w']);
  e.ok(['add', '--plain', PLAIN, 'b', '--kind', 'idea', '--tag', TAG]);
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
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'a', '--tag', 'ux', '--tag', TAG, '--tag', 'epic:plan', '--words', 'w']);
  const r = e.run(['add', '--plain', PLAIN, 'b', '--tag', 'epic:new', '--by', 'agentA']);
  assert.equal(r.code, 1);
  assert.match(r.err, /there is no tag epic:new, and a new tag is the console's: the session that leads the board starts it; the tags that exist, by family: epic \(epic:plan\) · release \(release:0\.3\.0\) · no family \(ux\); nothing is recorded\n/);
  e.ok(['add', '--plain', PLAIN, 'b', '--tag', 'Release:0.3.0']);
}));

test('the tags of a family are listed in the order of their numbers', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  const releases = ['release:0.2.0', 'release:0.9.0', 'release:0.10.0', 'release:0.11.0'];
  e.ok(['add', 'a', '--c', '[see] ok', ...[...releases].reverse().flatMap((t) => ['--tag', t]), '--words', 'w']);
  assert.deepEqual(listed(e, ['--family', 'release']).map((t) => t.tag), releases);
  assert.match(e.ok(['list', 'tags']), /release:0\.2\.0.*\n.*release:0\.9\.0.*\n.*release:0\.10\.0.*\n.*release:0\.11\.0/);
  assert.match(e.run(['add', '--plain', PLAIN, 'b', '--tag', 'epic:new', '--by', 'agentA']).err, /release:0\.2\.0, release:0\.9\.0, release:0\.10\.0, release:0\.11\.0/);
}));

test('a tag with a space or a comma in its name is refused where it is filed, since no rule or card list could name it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', 'q1', '--words', 'w']);
  const before = e.events().length;
  for (const args of [
    ['add', 'c', '--tag', 'next release', '--words', 'w'],
    ['add', 'c', '--tag', 'one,two', '--words', 'w'],
    ['add', 'c', '--tag', 'release:0.3 beta', '--words', 'w'],
    ['edit', '1', '--tag', 'a b', '--words', 'w'],
    ['tag', 'next release', '--title', 't', '--words', 'w'],
  ]) {
    const r = e.run(args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /a tag is refused: .*a space or a comma.*nothing is recorded/, args.join(' '));
  }
  assert.equal(e.events().length, before);
  e.ok(['add', 'b', '--c', '[see] ok', '--tag', 'next-release', '--words', 'w']);
}));
