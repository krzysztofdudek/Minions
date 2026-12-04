import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('gate --tag is ready or not ready over the cards of that series only', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'alpha shipped', '--done', '--note', 'checked by hand', '--tag', 'alpha', '--words', 'w']);
  e.ok(['add', 'beta open', '--c', '[see] looks right', '--tag', 'beta', '--words', 'w']);
  const alpha = e.run(['gate', '--tag', 'alpha']);
  assert.equal(alpha.code, 0);
  assert.match(alpha.out, /^ready$/m);
  const beta = e.run(['gate', '--tag', 'beta']);
  assert.equal(beta.code, 1);
  assert.match(beta.out, /^open: 2 ready$/m);
  assert.match(beta.out, /^not ready: 1 open card$/m);
  assert.match(e.run(['gate']).out, /^not ready: 1 open card$/m);
  e.ok(['add', 'alpha open', '--c', '[see] looks right', '--tag', 'alpha', '--words', 'w']);
  const alpha2 = e.run(['gate', '--tag', 'alpha']);
  assert.equal(alpha2.code, 1);
  assert.match(alpha2.out, /^open: 3 ready$/m);
  assert.match(alpha2.out, /^not ready: 1 open card$/m);
}));

test('gate --tag: the review debt of another series does not count', { todo: 'gate counts the review debt of every series, not only the series named' }, withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'alpha shipped', '--done', '--note', 'checked by hand', '--tag', 'alpha', '--words', 'w']);
  e.ok(['add', 'beta landed', '--c', '[see] looks right', '--area', 'b', '--tag', 'beta', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'b.txt', 'b\n', '2: b');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  assert.match(e.run(['gate']).out, /debt 1 cards/);
  const alpha = e.run(['gate', '--tag', 'alpha']);
  assert.equal(alpha.code, 0);
  assert.match(alpha.out, /^ready$/m);
}));
