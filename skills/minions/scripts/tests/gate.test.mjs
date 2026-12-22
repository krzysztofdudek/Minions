import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, parts } from './helpers.mjs';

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

test('gate --tag: the review debt of another series does not count', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'alpha shipped', '--done', '--note', 'checked by hand', '--tag', 'alpha', '--words', 'w']);
  e.ok(['add', 'beta landed', '--c', '[see] looks right', '--area', 'b', '--tag', 'beta', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'b.txt', 'b\n', '2: b');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  assert.match(e.run(['gate']).out, /debt 1 card\b/);
  const alpha = e.run(['gate', '--tag', 'alpha']);
  assert.equal(alpha.code, 0);
  assert.match(alpha.out, /^ready$/m);
}));

test('gate: a question put off until the tag, or a tag under it, holds no release; gate --tag lists it as waiting after the release', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['tag', 'rel', '--title', 'The release', '--words', 'w']);
  e.ok(['tag', 'part', '--parent', 'rel', '--words', 'w']);
  e.ok(['add', 'rel work', '--c', '[see] ok', '--tag', 'rel', '--plain', 'the release work is left to do']);
  e.ok(['add', 'part work', '--c', '[see] ok', '--tag', 'part', '--plain', 'the part work is left to do']);
  e.ok(['ask', '--scope', 'once', 'Should this wait?', ...parts()]);
  e.ok(['ask', '--scope', 'once', 'Should that wait?', ...parts()]);
  e.ok(['later', 'Q1', '--until', 'rel', '--words', 'after the release']);
  e.ok(['later', 'Q2', '--until', 'part', '--words', 'after the part']);
  const rel = e.run(['gate', '--tag', 'rel']);
  assert.equal(rel.code, 0, rel.all);
  assert.match(rel.out, /^ready$/m);
  assert.match(rel.out, /^waiting after the release, not holding it: Q1 \(put off until the cards of rel are done\) Q2 \(put off until the cards of part are done\)$/m);
  const gate = e.run(['gate']);
  assert.equal(gate.code, 0, gate.all);
  assert.match(gate.out, /^ready$/m);
  assert.doesNotMatch(gate.out, /questions:/);
}));

test('gate --tag: a question put off until the release is still waiting after it once the cards of the release are done', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['tag', 'rel', '--title', 'The release', '--words', 'w']);
  e.ok(['add', 'rel work', '--c', '[see] ok', '--tag', 'rel', '--plain', 'the release work is left to do', '--words', 'w']);
  e.ok(['ask', '--scope', 'once', 'Should this wait?', ...parts()]);
  e.ok(['later', 'Q1', '--until', 'rel', '--words', 'after the release']);
  e.ok(['done', '1', '--note', 'n']);
  e.ok(['see', '1', '--note', 'looked'], { env: { MINIONS_BY: 'other' } });
  const rel = e.run(['gate', '--tag', 'rel']);
  assert.equal(rel.code, 0, rel.all);
  assert.match(rel.out, /^ready$/m);
  assert.match(rel.out, /^waiting after the release, not holding it: Q1 \(put off until the cards of rel are done\)$/m);
  assert.doesNotMatch(rel.out, /open question/);
}));

test('gate: a question put off to a day or to a card holds no release, in the release gate or in a tag\'s gate; one not put off that blocks a card still holds both', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['tag', 'rel', '--title', 'The release', '--words', 'w']);
  e.ok(['add', 'rel work', '--c', '[see] ok', '--tag', 'rel', '--plain', 'the release work is left to do']);
  e.ok(['ask', '--scope', 'once', 'Should this wait for a day?', ...parts()]);
  e.ok(['ask', '--scope', 'once', 'Should that wait for a card?', ...parts()]);
  e.ok(['ask', 'Should this hold the release?', ...parts({ blocks: '1' })]);
  e.ok(['later', 'Q1', '--until', '2999-01-01', '--words', 'not yet']);
  e.ok(['later', 'Q2', '--until', '1', '--words', 'after the work']);
  for (const args of [['gate'], ['gate', '--tag', 'rel']]) {
    const g = e.run(args);
    assert.equal(g.code, 1, args.join(' '));
    assert.doesNotMatch(g.out, /Q1|Q2/, args.join(' '));
    assert.match(g.out, /^questions: Q3$/m, args.join(' '));
    assert.match(g.out, /^not ready: .*1 open question blocking a card$/m, args.join(' '));
  }
}));
