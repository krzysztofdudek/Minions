import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile } from './helpers.mjs';

const OLD = `# Changelog

What changed between versions.

## 0.2.0 (2026-12-05)

### Added

- Something old.
`;

const words = ['--words', 'tak'];
const titled = (e, title) => e.json(['list', 'cards']).cards.find((c) => c.title === title);
const context = (e) => JSON.parse(e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) })).hookSpecificOutput.additionalContext;
const dispatches = (e) => e.json(['next']).moves.map((m) => m.cmd).join('\n');

function finish(e, no) {
  e.ok(['done', String(no), '--note', 'built']);
  e.ok(['see', String(no), '--note', 'looked', '--by', 'tester']);
}

test('writing a release closes its tag: the rules scoped to it stop reaching anyone, its unfinished cards keep the tag and are not taken by the engine, and nothing is filed under it again', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  commitFile(e.dir, 'CHANGELOG.md', OLD, 'changelog');
  e.ok(['add', 'shipped page', '--c', '[see] ok', '--tag', 'release:0.6.0', ...words]);
  finish(e, 1);
  e.ok(['add', 'idea for later', '--c', '[see] ok', '--tag', 'release:0.6.0', ...words]);
  e.ok(['set', 'engine.tags', 'release:0.6.0', ...words]);
  e.ok(['decide', 'the release keeps its old api', '--scope', 'tag:release:0.6.0', ...words]);
  assert.match(e.ok(['rules', 'tag:release:0.6.0']), /the release keeps its old api/);
  assert.match(context(e), /^- tag release:0\.6\.0: 1 rule /m);
  assert.match(dispatches(e), /dispatch 2\b/);

  e.ok(['release', '0.6.0', '--date', '2026-12-19']);
  assert.match(e.ok(['rules', 'tag:release:0.6.0']), /the release keeps its old api/, 'a release that is only printed closes nothing');

  e.ok(['release', '0.6.0', '--date', '2026-12-19', '--write', ...words]);
  assert.doesNotMatch(e.ok(['rules', 'tag:release:0.6.0']), /the release keeps its old api/);
  assert.doesNotMatch(context(e), /^- tag release:0\.6\.0: /m);
  assert.doesNotMatch(dispatches(e), /dispatch 2\b/);
  assert.deepEqual(titled(e, 'idea for later').tags, ['release:0.6.0']);
  assert.match(e.ok(['show', '2']), /waits outside the engine's tags/);
  const late = e.run(['add', 'late idea', '--c', '[see] ok', '--tag', 'release:0.6.0', ...words]);
  assert.equal(late.code, 1, late.all);
  assert.match(late.err, /the tag release:0\.6\.0 is closed/);
}));
