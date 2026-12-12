import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, wtOf, commitFile, git } from './helpers.mjs';
import { boardSummary } from '../lib/hub.mjs';

test('the hub\'s For you shows a shown result with the branch it stays on', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'review.standard', 'before', '--words', 'w']);
  e.ok(['add', 'a prototype of the screen', '--result', 'show', '--c', '[see] it reads well', '--plain', 'A first look at the new screen.', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'proto.html', '<p>proto</p>\n', '1: the prototype');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'open the link' } }, links: ['http://example.test/proto'] }) });
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'proto.html', not_covered: 'nothing else' }));
  e.ok(['verdict', 'V1', '--code', code]);
  const kept = git(e.dir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/minions/*/show-B1-*');
  assert.ok(kept, 'the result is kept on a branch of its own');
  const look = boardSummary(e.dir).items.find((w) => w.kind === 'look');
  assert.ok(look, 'the shown result waits on the owner');
  assert.equal(look.branch, kept, 'the hub item carries the branch the result stays on');
}));
