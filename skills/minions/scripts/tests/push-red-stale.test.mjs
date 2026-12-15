import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git } from './helpers.mjs';
import { setup, of } from './engine-kit.mjs';
import { fakeGh, bareRemote, landCard, firstRed } from './push-kit.mjs';

test('push: a red run of a commit that five newer commits were pushed after is read while their runs still go', withEnv({}, async (e) => {
  setup(e);
  bareRemote(e);
  const gh = fakeGh(e, 'pending');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  const flake = firstRed(e, gh.env, (c) => gh.setFor(c, 'failure'));
  await landCard(e, 'make it', gh.env);
  const one = git(e.dir, 'rev-parse', 'HEAD');
  for (let i = 0; i < 5; i++) await landCard(e, `make more ${i}`, gh.env);
  gh.setFor(one, 'failure');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`CI of ${one.slice(0, 7)} on origin/next is red: filed card \\d+: CI fails on next`));
  assert.deepEqual(of(e, 'ci').map((c) => [c.commit, c.state]), [[flake, 'red'], [one, 'red']]);
  assert.equal(e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title)).length, 1);
}));
