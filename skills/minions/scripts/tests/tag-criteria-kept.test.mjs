import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const OLD_WORD = /\bseries\b/i;
const silent = (text, what) => assert.doesNotMatch(text, OLD_WORD, what);

test('any tag, one with a family too, takes a title and criteria and is closed by the console, never by an agent', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', 'release:0.3.0', '--words', 'w']);
  const agent = e.run(['tag', 'release:0.3.0', '--title', 'Third', '--c', '[owner] ships', '--by', 'agentA']);
  assert.equal(agent.code, 1);
  assert.match(agent.err, /giving the tag release:0\.3\.0 a title or criteria is the console's: this call comes from agentA/);
  assert.match(e.ok(['tag', 'release:0.3.0', '--title', 'Third', '--c', '[owner] ships']), /^tag release:0\.3\.0 declared: 0\/1 done · 1 criterion of its own$/m);
  assert.match(e.ok(['next']), /^tags: release:0\.3\.0 0\/1$/m);
  e.ok(['dispatch', '1']);
  silent(e.ok(['brief', 'B1']), 'brief');
  assert.match(e.run(['tag', 'release:0.3.0', '--close', '--by', 'agentA']).err, /closing the tag release:0\.3\.0 is the console's: this call comes from agentA/);
  assert.match(e.ok(['tick', 'release:0.3.0', '--words', 'it ships']), /^ticked tag release:0\.3\.0$/m);
  e.ok(['cancel', 'B1', '--why', 'the release ships without it']);
  e.ok(['drop', '1', '--why', 'the release ships without it', '--words', 'w']);
  assert.match(e.ok(['tag', 'release:0.3.0', '--close', '--words', 'done']), /^tag release:0\.3\.0 closed$/m);
  assert.doesNotMatch(e.ok(['next']), /^tags:/m);
  assert.match(e.ok(['tag', 'release:0.3.0', '--reopen', '--words', 'again']), /^tag release:0\.3\.0 open again$/m);
  assert.deepEqual(e.events().filter((x) => x.do === 'series'), []);
  assert.deepEqual(e.events().filter((x) => x.do === 'tick').map((x) => x.tag), ['release:0.3.0']);
  silent(e.ok(['owner']) + e.ok(['filed', '--all']), 'owner and filed');
}));
