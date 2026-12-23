import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts, ruledByLead } from './helpers.mjs';

test("a ruling that reaches nobody is off the owner's line and off list decisions; list decisions --all still shows it", withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--c', 'works', '--words', 'w']);
  ruledByLead(e, 'a note for the record', ['once']);
  assert.deepEqual(e.state().decided, []);
  assert.doesNotMatch(e.ok(['list', 'decisions']), /a note for the record/);
  assert.match(e.ok(['list', 'decisions', '--all']), /^D1 \(lead\): a note for the record/m);
}));

test("an answer with no scope reaches the card the question holds: it sits under the card's decisions, and Overturn keeps it there", withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--c', 'works', '--words', 'w']);
  e.ok(['ask', 'which size?', ...parts({ blocks: '1' })]);
  e.ok(['answer', 'Q1', 'large', '--words', 'large']);
  assert.match(e.ok(['show', '1']), /^ {2}D1 \(owner: "large"\) \[card 1\]: which size\? Answer: large$/m);
  assert.match(e.ok(['list', 'decisions']), /^D1 \(owner: "large"\) \[card 1\]: which size\? Answer: large · reaches every brief holding card 1 or a card that came from it$/m);
  e.ok(['overturn', 'D1', '--words', 'no, small']);
  assert.match(e.ok(['show', '1']), /^ {2}D1 \(owner: "large"\) \[card 1\]: which size\? Answer: large · ended by D2$/m);
  assert.match(e.ok(['show', '1']), /^ {2}D2 \(owner: "no, small"\) \[card 1\]: D1 no longer holds · ended$/m);
}));

test('a ruling that answers a question stands under the card the question holds, and stays there once overturned', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--c', 'works', '--words', 'w']);
  e.ok(['ask', 'which size?', ...parts({ blocks: '1' })]);
  e.ok(['answer', 'Q1', 'large', '--scope', 'once', '--words', 'large']);
  assert.match(e.ok(['show', '1']), /^ {2}D1 \(owner: "large"\): which size\? Answer: large · reaches nobody \(recorded once\)$/m);
  assert.doesNotMatch(e.ok(['list', 'decisions']), /which size/);
  e.ok(['overturn', 'D1', '--words', 'no, small']);
  assert.match(e.ok(['show', '1']), /^ {2}D1 \(owner: "large"\): which size\? Answer: large · reaches nobody \(recorded once\) · ended by D2$/m);
  assert.match(e.ok(['show', '1']), /^ {2}D2 \(owner: "no, small"\): D1 no longer holds · reaches nobody \(recorded once\) · ended$/m);
}));

test('a rule reworded with decide --replaces keeps what it lets into Ready and until when it holds, unless the new one says otherwise; ending it keeps neither', withEnv({ git: false }, (e) => {
  e.ok(['init', 'rules', '--words', 'go']);
  e.ok(['add', 'a card', '--c', '[see] ok', '--tag', 'x', '--words', 'w']);
  e.ok(['add', 'the end', '--c', '[see] ok', '--words', 'w']);
  e.ok(['decide', 'let the owner-less ones in', '--scope', 'tag:x', '--scope', 'worker', '--accepts', 'by:lead', '--until', '2', '--words', 'a rule']);
  const rule = (text) => e.events().find((x) => x.do === 'decision' && x.text === text);
  const first = rule('let the owner-less ones in');
  e.ok(['decide', 'the same, reworded', '--scope', 'tag:x', '--scope', 'worker', '--replaces', 'D1', '--words', 'reword it']);
  const reworded = rule('the same, reworded');
  assert.equal(reworded.accepts, 'by:lead');
  assert.equal(reworded.until, first.until);
  assert.deepEqual(reworded.scope, ['tag:x', 'worker']);
  e.ok(['decide', 'now only ideas', '--scope', 'tag:x', '--scope', 'worker', '--replaces', 'D2', '--accepts', 'kind:idea', '--words', 'only ideas']);
  assert.equal(rule('now only ideas').accepts, 'kind:idea');
  assert.equal(rule('now only ideas').until, first.until);
  e.ok(['decide', 'Ended D3: now only ideas', '--scope', 'once', '--replaces', 'D3', '--words', 'end it']);
  const ended = e.events().filter((x) => x.do === 'decision').at(-1);
  assert.equal(ended.accepts, undefined);
  assert.equal(ended.until, undefined);
}));
