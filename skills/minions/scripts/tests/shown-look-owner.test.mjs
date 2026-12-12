import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, wtOf, commitFile, git } from './helpers.mjs';

test('a review that gives a shown result its look puts its card on the owner\'s list with its kept branch, until the owner has looked', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'review.standard', 'before', '--words', 'w']);
  e.ok(['add', 'a prototype of the screen', '--result', 'show', '--c', '[see] it reads well', '--plain', 'A first look at the new screen.', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'proto.html', '<p>proto</p>\n', '1: the prototype');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'open the link' } }, links: ['http://example.test/proto'] }) });
  assert.match(e.ok(['owner']), /^waiting on you: nothing$/m);
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'proto.html', not_covered: 'nothing else' }));
  e.ok(['verdict', 'V1', '--code', code]);
  const kept = git(e.dir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/minions/*/show-B1-*');
  assert.ok(kept, 'the result is kept on a branch of its own');
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.ok(git(e.dir, 'branch', '--list', kept), 'the branch stays while the owner has not looked');
  const owner = e.ok(['owner']);
  assert.match(owner, /^waiting on you$/m);
  assert.match(owner, /^1\. 1 {3}→ .*\n {3}A finished result waits for you to look at it: A first look at the new screen\.\n {3}It is kept apart until you have looked\.\n {3}To look at it: http:\/\/example\.test\/proto\n/m);
  assert.deepEqual(e.json(['owner']).waiting.filter((w) => w.kind === 'look').map((w) => [w.card, w.branch]), [[1, kept]]);
  e.ok(['see', '1', '--note', 'it reads well', '--words', 'I looked at it']);
  assert.doesNotMatch(e.ok(['owner']), /A finished result waits/);
  assert.equal(git(e.dir, 'branch', '--list', kept), '', 'the branch goes once the owner has looked');
}));
