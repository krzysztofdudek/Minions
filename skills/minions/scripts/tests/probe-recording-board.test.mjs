import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, SCRIPT, tmpDir } from './helpers.mjs';

const TOOL = `node "${SCRIPT.split(path.sep).join('/')}"`;
const ASK = 'ask "Is the check right?" --context "what it does" --option "yes => go on" --recommend 1 --because "it is" --nothing-waits';

test('a probe command names the recording command of the tool that writes to the probe\'s board: a read, a help text or a command with a board of its own of another folder does not', async () => {
  const { recordingOnBoard } = await import('../lib/probes.mjs');
  const base = tmpDir('probe-recording-');
  try {
    const root = path.join(base, 'board');
    const other = path.join(base, 'other');
    const at = (cmd) => recordingOnBoard(root, cmd, base);
    assert.equal(at(`${TOOL} ${ASK}`), 'ask');
    assert.equal(at(`${TOOL} add "a title" --plain "p"`), 'add');
    assert.equal(at(`${TOOL} probes && ${TOOL} decide "x" --scope lead`), 'decide');
    assert.equal(at(`echo ok; ${TOOL} answer 3 "yes"`), 'answer');
    assert.equal(at(`${TOOL} ${ASK} --root {root}`), 'ask');
    assert.equal(at(`${TOOL} ${ASK} --root "${root}" | tee out.txt`), 'ask');
    assert.equal(at(`${TOOL} ${ASK} --root "${other}"`), null);
    assert.equal(at(`${TOOL} --root "${other}" add "a title" --plain "p"`), null);
    assert.equal(at(`${TOOL} init "the goal" --words go --root "${other}"`), null);
    assert.equal(at(`${TOOL} show 1`), null);
    assert.equal(at(`${TOOL} probes`), null);
    assert.equal(at(`${TOOL} ask --help`), null);
    assert.equal(at('grep -c minions notes.txt'), null);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a probe that runs ask on the board it belongs to is refused when it is added, records nothing, and a card filed with it is refused before anything is recorded', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  const refused = e.run(['probe', '1', `minions ${ASK}`]);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.all, /the probe runs ask, a command that records, on the board it belongs to, /);
  assert.match(refused.all, /do: write the command against a board made for the run: --root <a new temporary folder> on every command/);
  assert.equal(e.events().filter((x) => x.do === 'question').length, 0);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  const filing = e.run(['add', 'the search box jumps again', '--kind', 'defect', '--c', '[run] green', '--probe', `minions ${ASK}`, '--words', 'w']);
  assert.equal(filing.code, 1, filing.all);
  assert.match(filing.all, /the probe runs ask, a command that records/);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 1);
  const own = e.run(['probe', '1', `minions ${ASK} --root "${path.join(e.base, 'run-board')}"`]);
  assert.doesNotMatch(own.all, /the probe runs ask/);
}));
