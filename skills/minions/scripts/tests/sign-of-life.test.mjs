import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile } from './helpers.mjs';

const ago = (minutes) => new Date(Date.now() - minutes * 60000);

function age(e, minutes) {
  const dir = path.join(e.dir, '.minions', 'events');
  for (const f of fs.readdirSync(dir)) {
    const file = path.join(dir, f);
    const lines = fs.readFileSync(file, 'utf8').split('\n').map((l) => (l ? JSON.stringify({ ...JSON.parse(l), at: ago(minutes).toISOString() }) : l));
    fs.writeFileSync(file, lines.join('\n'));
  }
}

test('a batch whose worktree holds uncommitted changes younger than the stale limit is not stale and not offered for takeover', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  process.env.GIT_COMMITTER_DATE = ago(180).toISOString();
  commitFile(e.dir, 'src/gone.txt', 'x\n', 'a file to delete');
  delete process.env.GIT_COMMITTER_DATE;
  e.ok(['add', 'slow page', '--c', '[see] looks right', '--area', 'ui', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  age(e, 120);
  const stale = () => {
    const next = e.ok(['next']);
    const offered = /takeover B1/.test(next);
    assert.equal(/B1 \(cards 1\) gets no worker until you decide: it was handed out by hand, and for \d+ min nothing came from it/.test(next), offered);
    assert.equal(e.json(['health']).stalled.value, offered ? 1 : 0);
    return offered;
  };
  assert.equal(stale(), true);

  const touched = (file, minutes) => fs.utimesSync(path.join(wt, file), ago(minutes), ago(minutes));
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
