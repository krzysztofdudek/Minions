import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, git } from './helpers.mjs';
import { world, remoteTip } from './sync-kit.mjs';

test('sync carries the record through the remote that deliver.remote names, not the upstream or origin of the branch', withEnv({ git: false }, (e) => {
  const w = world(e, ['one'], { join: false });
  const { one, origin, line } = w;
  const mirror = path.join(e.base, 'mirror.git');
  git(e.base, 'init', '-q', '--bare', mirror);
  git(one.dir, 'remote', 'add', 'mirror', mirror);
  one.m.ok(['set', 'deliver.remote', 'mirror', '--words', 'carry through the mirror']);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'from one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const out = one.m.ok(['sync']);
  assert.match(out, /pushed to mirror$/m);
  assert.equal(remoteTip(mirror, line), git(one.dir, 'rev-parse', `refs/${line}`));
  assert.equal(remoteTip(origin, line), null);
}));
