import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const numberOf = (out) => out.match(/^(\d+) ready/m)[1];
const dispatches = (e) => e.json(['next']).moves.map((m) => m.cmd).join('\n');

test('a Ready card with no criterion waits for the lead, who writes what done means: no call is raised to shape it, the engine leaves it, and next names it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'release:0.4.0', '--words', 'the release is on']);
  const inside = numberOf(e.ok(['add', 'in the release', '--plain', 'The owner would lose time.', '--tag', 'release:0.4.0', '--words', 'w']));
  e.ok(['_engine', '--once']);
  assert.deepEqual(e.events().filter((x) => x.do === 'lead.open'), [], 'no call writes what done means');
  assert.doesNotMatch(dispatches(e), new RegExp(`dispatch ${inside}\\b`));
  const next = e.json(['next']).moves.find((m) => /no criterion/.test(m.text));
  assert.equal(next.text, `1 ready card has no criterion and waits for the lead, who writes what done means: ${inside}`);
  assert.match(next.cmd, new RegExp(`edit ${inside} --c`));
  assert.match(e.ok(['show', inside]), /^held by: the session that leads the board, which writes what done means for it$/m);
}));
