import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, git } from './helpers.mjs';
import { world, remoteTip } from './sync-kit.mjs';

test('sync carries the record through the remote of the branch, not through the one deliver.remote names', withEnv({ git: false }, (e) => {
  const w = world(e, ['one'], { join: false });
  const { one, origin, line } = w;
  const mirror = path.join(e.base, 'mirror.git');
  git(e.base, 'init', '-q', '--bare', mirror);
  git(one.dir, 'remote', 'add', 'mirror', mirror);
  one.m.ok(['set', 'deliver.remote', 'mirror', '--words', 'carry through the mirror']);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'from one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const out = one.m.ok(['sync']);
  assert.match(out, /pushed to origin$/m);
  assert.equal(remoteTip(origin, line), git(one.dir, 'rev-parse', `refs/${line}`));
  assert.equal(remoteTip(mirror, line), null);
}));

test('sync carries the record to origin when deliver.remote names a remote the workspace does not have', withEnv({ git: false }, (e) => {
  const w = world(e, ['one'], { join: false });
  const { one, origin, line } = w;
  one.m.ok(['set', 'deliver.remote', 'upstream', '--words', 'the code goes to upstream']);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'from one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const out = one.m.ok(['sync']);
  assert.match(out, /pushed to origin$/m);
  assert.equal(remoteTip(origin, line), git(one.dir, 'rev-parse', `refs/${line}`));
}));
