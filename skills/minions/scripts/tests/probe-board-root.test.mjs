import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a command that names the board folder by a path from its own folder runs from the board root; a command that names a file of the checkout or the placeholder does not', async () => {
  const { runsFromBoardRoot } = await import('../lib/probes.mjs');
  assert.equal(runsFromBoardRoot('node .minions/probes/V145-4cp80pqv/one-release-line.mjs {dir}'), true);
  assert.equal(runsFromBoardRoot('node ./.minions/probes/V1/check.mjs'), true);
  assert.equal(runsFromBoardRoot('node {probes}/V1/check.mjs {root}'), false);
  assert.equal(runsFromBoardRoot('node src/.minions/check.mjs'), false);
  assert.equal(runsFromBoardRoot('node check.mjs --out=.minions/tmp'), false);
  assert.equal(runsFromBoardRoot('node {dir}/.minions/check.mjs'), false);
});

test('a batch whose card has a probe that names the board folder by a relative path reports green from its checkout: the probe runs from the board root, where its file is', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the release line is told once', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  const file = path.join(e.dir, '.minions', 'probes', 'V1', 'board-ready.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "import fs from 'node:fs';\nprocess.exit(fs.existsSync('.minions/ready') ? 0 : 1);\n");
  assert.match(e.ok(['probe', '1', 'node .minions/probes/V1/board-ready.mjs']), /^P1 guards card 1: red now/m);
  const wt = wtOf(e.ok(['dispatch', '1']));
  git(wt, 'commit', '-q', '--allow-empty', '-m', '1: release line');
  fs.writeFileSync(path.join(e.dir, '.minions', 'ready'), 'yes\n');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'green' } } }) });
  assert.doesNotMatch(out, /still fails/);
  assert.equal(e.events().filter((x) => x.do === 'batch.fail').length, 0);
  assert.ok(e.events().some((x) => x.do === 'batch.report'));
}));
