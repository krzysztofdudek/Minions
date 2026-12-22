import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, wtOf } from './helpers.mjs';

test('a review that gives a shown result its look puts its card on the owner\'s list with what to look at, until the owner has looked', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'review.standard', 'before', '--words', 'w']);
  e.ok(['add', 'a prototype of the screen', '--result', 'show', '--c', '[see] it reads well', '--plain', 'A first look at the new screen.', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(wt, 'proto.html'), '<p>proto</p>\n');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'open the link' } }, links: ['http://example.test/proto'] }) });
  assert.match(e.ok(['owner']), /^waiting on you: nothing$/m);
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'proto.html', not_covered: 'nothing else' }));
  e.ok(['verdict', 'V1', '--code', code]);
  assert.equal(e.json(['show', '1']).column, 'done');
  const owner = e.ok(['owner']);
  assert.match(owner, /^waiting on you$/m);
  assert.match(owner, /^1\. 1 {3}→ .*\n {3}A finished result waits for you to look at it: A first look at the new screen\.\n {3}To look at it: http:\/\/example\.test\/proto\n/m);
  assert.deepEqual(e.json(['owner']).waiting.filter((w) => w.kind === 'look').map((w) => [w.card, w.branch]), [[1, null]]);
  e.ok(['see', '1', '--note', 'it reads well', '--words', 'I looked at it']);
  assert.doesNotMatch(e.ok(['owner']), /A finished result waits/);
}));
