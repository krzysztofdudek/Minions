import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('help lists no standing probe command, and the settings are gone', withEnv({}, (e) => {
  const help = e.ok(['help']);
  assert.doesNotMatch(help, /^ {2}probes\b/m, 'no command of its own lists the standing probes');
  assert.doesNotMatch(help, /probe restore|probe retire <P> --decision/);
  assert.match(help, /list \[cards\|findings\|batches\|runs\|probes\|/, 'the probes are still listed by list');
  for (const [args, said] of [
    [['probes'], /unknown command probes/],
    [['probe', 'restore', 'P1', '--decision', 'D1', '--card', '2', '--why', 'x'], /probe has no option --decision, --card/],
    [['probe', 'retire', 'P1', '--decision', 'D1', '--why', 'x'], /probe has no option --decision/],
  ]) {
    const r = e.run(args);
    assert.notEqual(r.code, 0, args.join(' '));
    assert.match(r.all, said, args.join(' '));
  }

  e.ok(['init', 'g', '--words', 'go']);
  const config = e.json(['config']);
  for (const key of ['probes.when', 'probes.recent', 'land.probes']) {
    assert.equal(key in config, false, `${key} is not shown`);
    const set = e.run(['set', key, key === 'land.probes' ? 'all' : '5', '--words', 'w']);
    assert.equal(set.code, 1, key);
    assert.match(set.all, /is not a setting any more/, key);
  }
  assert.match(e.ok(['health']), /^probes: none run at a landing yet/m);
}));
