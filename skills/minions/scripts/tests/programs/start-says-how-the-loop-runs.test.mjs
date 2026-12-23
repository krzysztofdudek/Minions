import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const context = (e) => JSON.parse(e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) })).hookSpecificOutput.additionalContext;
const starts = (e) => [context(e), e.ok(['next'])];
const words = ['--words', 'w'];

test('Switching the engine off takes one line of why, and the start says since when, who and why, and that the watch reaches nobody', withEnv({ git: false }, (e) => {
  e.board('g');
  for (const page of starts(e)) {
    assert.doesNotMatch(page, /^the engine is off/m);
    assert.match(page, /reach no session/);
  }
  for (let i = 0; i < 40; i++) e.ok(['decide', `rule ${i} ${'x'.repeat(150)}`, '--scope', 'lead', ...words]);
  assert.match(context(e), /reach no session/);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
  e.ok(['engine', 'on', ...words]);

  for (const bad of [[], ['--why', '  '], ['--why', 'one\ntwo']]) {
    const r = e.run(['engine', 'off', ...bad]);
    assert.equal(r.code, 1, JSON.stringify(bad));
    assert.match(r.err, /one line/);
    assert.match(r.err, /engine off --why "<one line>"/);
  }
  assert.match(e.ok(['next']), / · engine on$/m);

  assert.match(e.ok(['engine', 'off', '--why', 'the tests are being moved']), /^engine off$/m);
  const line = /^the engine is off since \d{4}-\d\d-\d\d \d\d:\d\d UTC, switched off by the session that leads the board: the tests are being moved$/m;
  for (const page of starts(e)) {
    assert.match(page, line);
    assert.equal(page.match(/^.*this board has no lead thread, so the watch's events reach no session.*→ .*watch thread here.*$/gm).length, 1);
  }

  const again = e.ok(['engine', 'off', '--why', 'another reason']);
  assert.match(again, /^the engine is off already: off since .* the tests are being moved$/m);
  assert.match(e.ok(['next']), line);

  e.ok(['engine', 'on', ...words]);
  e.ok(['engine', 'off', '--words', 'stop it\nfor now']);
  for (const page of starts(e)) assert.match(page, /switched off by the owner: stop it for now$/m);

  e.ok(['watch', 'thread', 'thread-1']);
  for (const page of starts(e)) assert.doesNotMatch(page, /reach no session/);
}));

test('The start page lists each row of the model table that differs from the tool\'s default', withEnv({ git: false }, (e) => {
  e.board('g');
  e.ok(['runner', 'preset', 't3-workflow', ...words]);
  for (const page of starts(e)) assert.doesNotMatch(page, /not the default/);
  e.ok(['set', 'agents.worker.hard', 'claude-sonnet-5-6 effort=low', ...words]);
  e.ok(['set', 'agents.reviewer.ordinary', 'claude-haiku-5-5 effort=max', ...words]);
  e.ok(['set', 'agents.reviewer.mechanical', 'claude-haiku-5-5 provider=codex effort=medium', ...words]);
  for (const page of starts(e)) {
    assert.deepEqual(page.match(/^model table, not the default: .*$/gm), [
      'model table, not the default: reviewer.mechanical = claude-haiku-5-5 provider=codex effort=medium, worker.hard = claude-sonnet-5-6 effort=low',
    ]);
  }
}));
