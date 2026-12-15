import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const PLAIN = 'Only you can do it.';

function filed(e) {
  e.ok(['init', 'g', '--intake', 'open', '--words', 'go']);
  e.ok(['add', 'deploy to production', '--for', 'owner', '--plain', PLAIN, '--why', 'slip', '--by', 'agentA']);
}

test('the agent that filed an owner\'s task hands it back while nobody has taken it: it waits for the owner as an idea, and his daily line says so', withEnv({ git: false }, (e) => {
  filed(e);
  assert.equal(e.json(['show', '1']).column, 'owner');
  assert.match(e.ok(['edit', '1', '--for', 'agents', '--by', 'agentA']), /^1 edited: for · 1 ideas \(waits for the owner: /m);
  assert.equal(e.json(['show', '1']).column, 'ideas');
  const day = e.json(['board']).intake;
  assert.deepEqual(day.cards.map((c) => [c.no, c.did, c.undo]), [[1, 'handed', null]]);
  assert.match(e.ok(['owner']), /^the lead's intake of the last day: 1 card given back to the agents \(1\)/m);
  assert.doesNotMatch(e.ok(['next']), /intake of the last day/, 'the daily line is the owner\'s, read in owner, not a list in next');
}));

test('only the agent that filed it hands an owner\'s task back: another agent is refused and nothing is recorded', withEnv({ git: false }, (e) => {
  filed(e);
  const other = e.run(['edit', '1', '--for', 'agents', '--by', 'agentB']);
  assert.equal(other.code, 1);
  assert.match(other.err, /card 1 is the owner's own task, added by agentA: only the agent that added it hands it back to the agents/);
  assert.equal(e.events().filter((x) => x.do === 'card.edit').length, 0);
  assert.equal(e.json(['show', '1']).column, 'owner');
  assert.equal(e.json(['board']).intake, null);
}));

test('once the owner has taken it, an agent cannot hand it back; his own words can, and that change is his, so it is not in the day line', withEnv({ git: false }, (e) => {
  filed(e);
  e.ok(['accept', '1', '--words', 'I take it']);
  const taken = e.run(['edit', '1', '--for', 'agents', '--by', 'agentA']);
  assert.equal(taken.code, 1);
  assert.match(taken.err, /on an accepted card, making card 1 work for an agent is the console's: this call comes from agentA, not the session that leads the board; nothing is recorded/);
  assert.equal(e.json(['show', '1']).column, 'owner');
  e.ok(['edit', '1', '--for', 'agents', '--words', 'give it to them']);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.equal(e.json(['board']).intake, null);
}));

test('a task the owner ticked stays his: the agent that filed it cannot hand it back', withEnv({ git: false }, (e) => {
  filed(e);
  e.ok(['tick', '1', '--words', 'deployed it']);
  const r = e.run(['edit', '1', '--for', 'agents', '--by', 'agentA']);
  assert.equal(r.code, 1);
  assert.match(r.err, /card 1 is done: the owner's tick closed it, so it stays his/);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('the value of --for in edit is owner or agents; add still takes owner only', withEnv({ git: false }, (e) => {
  filed(e);
  const bad = e.run(['edit', '1', '--for', 'lead', '--by', 'agentA']);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /--for takes owner, or agents to hand the task back to the agents; got lead/);
  const add = e.run(['add', 'another', '--for', 'agents', '--plain', PLAIN, '--why', 'w', '--by', 'agentA']);
  assert.equal(add.code, 1);
  assert.match(add.err, /--for takes owner: the card is the owner's own task; got agents/);
}));
