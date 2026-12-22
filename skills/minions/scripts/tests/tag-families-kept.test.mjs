import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from './helpers.mjs';
import { append } from '../lib/store.mjs';

const PLAIN = 'The owner would lose time.';
const TAG = 'release:0.3.0';

const card = (e, no) => e.json(['show', String(no)]);
const column = (e, no) => e.json(['list', 'cards']).cards.find((c) => c.no === no).column;
const decision = (e, label) => e.events().filter((x) => x.do === 'decision').find((x) => `D${x.no}` === label);

test('a tag recorded before families existed is still found as it is written', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  append(e.dir, { by: 'owner', words: 'w' }, [{ do: 'card.add', no: '+', title: 'filed long ago', criteria: [], tags: ['Area:UI', 'odd:'], after: [], caused_by: [] }]);
  for (const tag of ['Area:UI', 'odd:']) assert.deepEqual(e.json(['list', 'cards', '--tag', tag]).cards.map((c) => c.no), [1], tag);
  e.ok(['edit', '1', '--tag', 'Area:UI', '--tag', 'odd:', '--tag', 'ux', '--words', 'w']);
  assert.deepEqual(card(e, 1).tags, ['Area:UI', 'odd:', 'ux']);
}));

test('tag:release:0.3.0 works as a scope, an accepts selector, an end, a hold, a filter, a tick and in putting the tag away', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', TAG, '--words', 'w']);
  e.ok(['add', 'other', '--c', '[see] ok', '--words', 'w']);

  assert.match(e.ok(['decide', 'keep it small', '--scope', 'tag:Release:0.3.0', '--words', 'his word']), /^D1 recorded: reaches every brief holding tag release:0\.3\.0 or a tag under it$/m);
  assert.deepEqual(decision(e, 'D1').scope, [`tag:${TAG}`]);

  e.ok(['decide', 'ideas of this release start', '--scope', 'once', '--accepts', 'tag:Release:0.3.0', '--words', 'w']);
  e.ok(['add', '--plain', PLAIN, 'let in', '--c', '[see] ok', '--tag', TAG]);
  assert.equal(column(e, 3), 'ready');

  for (const until of ['tag:Release:0.3.0', 'release:0.3.0']) e.ok(['decide', `until ${until}`, '--scope', 'worker', '--until', until, '--words', 'w']);
  assert.deepEqual([decision(e, 'D3').until, decision(e, 'D4').until], [`tag:${TAG}`, `tag:${TAG}`]);

  assert.match(e.ok(['ask', 'Should the release wait?', ...parts({ blocks: 'tag:release:0.3.0' })]), /^Q1 asked to the owner: holds cards 1 3$/m);
  assert.match(e.ok(['ask', 'Should the ticket wait?', ...parts({ blocks: 'release:0.3.0' })]), /holds release:0\.3\.0 \(no card yet\)/);

  for (const tag of ['tag:release:0.3.0', TAG]) assert.deepEqual(e.json(['list', 'cards', '--tag', tag]).cards.map((c) => c.no), [1, 3]);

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
