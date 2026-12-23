import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, wtOf } from '../board.mjs';

const MINUTE = 60000;

test('a batch whose worktree holds uncommitted changes younger than the stale limit is not stale and not offered for takeover', withEnv({}, (e) => {
  e.clock.shift(-120 * MINUTE);
  e.board('the goal');
  process.env.GIT_COMMITTER_DATE = new Date(Date.now() - 180 * MINUTE).toISOString();
  commitFile(e.dir, 'src/gone.txt', 'x\n', 'a file to delete');
  delete process.env.GIT_COMMITTER_DATE;
  const card = e.card('slow page', '[see] looks right', ['--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  e.clock.shift(120 * MINUTE);
  const stale = () => {
    const next = e.ok(['next']);
    const offered = /takeover B1/.test(next);
    assert.equal(new RegExp(`B1 \\(cards ${card}\\) gets no worker until you decide: it was handed out by hand, and for \\d+ min nothing came from it`).test(next), offered);
    assert.equal(e.json(['health']).stalled.value, offered ? 1 : 0);
    return offered;
  };
  assert.equal(stale(), true);

  const touched = (file, minutes) => {
    const at = new Date(Date.now() - minutes * MINUTE);
    fs.utimesSync(path.join(wt, file), at, at);
  };
  for (const file of ['new file ł.txt', 'README.md']) {
    fs.writeFileSync(path.join(wt, file), 'half written\n');
    assert.equal(stale(), false, file);
    touched(file, 45);
    assert.equal(stale(), true, file);
  }

  fs.rmSync(path.join(wt, 'src', 'gone.txt'));
  assert.equal(stale(), false, 'a deletion');
  touched('src', 45);
  assert.equal(stale(), true, 'an old deletion');
}));
