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

test('a batch whose card has a probe named through the board folder reports green from its checkout once the board folder changes, and a probe named by a path from the checkout is refused', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the release line is told once', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  const file = path.join(e.dir, '.minions', 'probes', 'V1', 'board-ready.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "import fs from 'node:fs';\nimport path from 'node:path';\nimport { fileURLToPath } from 'node:url';\nconst here = path.dirname(fileURLToPath(import.meta.url));\nprocess.exit(fs.existsSync(path.join(here, '..', '..', 'ready')) ? 0 : 1);\n");
  const refused = e.run(['probe', '1', 'node .minions/probes/V1/board-ready.mjs']);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.all, /the probe names a file of the board's folder/);
  assert.match(e.ok(['probe', '1', 'node {probes}/V1/board-ready.mjs']), /^P1 guards card 1: red now/m);
  const wt = wtOf(e.ok(['dispatch', '1']));
  git(wt, 'commit', '-q', '--allow-empty', '-m', '1: release line');
  fs.writeFileSync(path.join(e.dir, '.minions', 'ready'), 'yes\n');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'green' } } }) });
  assert.doesNotMatch(out, /still fails/);
  assert.equal(e.events().filter((x) => x.do === 'batch.fail').length, 0);
  assert.ok(e.events().some((x) => x.do === 'batch.report'));
}));
