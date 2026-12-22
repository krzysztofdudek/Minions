import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../helpers.mjs';
import { world } from '../sync-kit.mjs';

test('on another machine show of the card names the machine that holds the log and the day it goes', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'the card', '--c', '[see] there', '--area', 'a', '--words', 'w']);
  const opened = one.m.ok(['dispatch', '1', '--here']).match(/^(B[\w-]+) open/m)[1];
  one.m.ok(['run', 'hello', '--cmd', 'node -e "console.log(1)"']);
  one.m.ok(['report', opened, '--done', 'all']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.match(two.m.ok(['show', '1']), /^log on .+, goes \d{4}-\d\d-\d\d: .*report of /m);
  assert.doesNotMatch(two.m.ok(['show', '1']), /^log here/m);
}));
