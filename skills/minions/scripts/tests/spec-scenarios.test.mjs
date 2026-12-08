import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEnv, script, commitFile, wtOf, git } from './helpers.mjs';
import { of } from './engine-kit.mjs';

const TOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const SPEC = 'docs/Specification/13 Tests.md';

test('two batches that each add a scenario at the end of the test specification both land, the second after a merge of the target that git finishes by itself, and neither takes a number', withEnv({}, async (e) => {
  const spec = fs.readFileSync(path.join(TOP, SPEC), 'utf8');
  assert.doesNotMatch(spec, /^\d+\. /m);
  commitFile(e.dir, '.gitattributes', fs.readFileSync(path.join(TOP, '.gitattributes'), 'utf8'), 'the attributes');
  commitFile(e.dir, SPEC, spec, 'the test specification');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  const added = [];
  const wts = [1, 2].map((no) => {
    e.ok(['add', `card ${no}`, '--c', '[run] green', '--area', `a${no}`, '--words', 'w']);
    const wt = wtOf(e.ok(['dispatch', String(no)]));
    added.push(`- Scenario of card ${no}: what it holds.`);
    commitFile(wt, SPEC, `${spec.replace(/\n*$/, '\n')}${added.at(-1)}\n`, `${no}: a scenario`);
    return wt;
  });
  assert.match(e.run(['report', 'B1', '--done', 'all'], { cwd: wts[0] }).all, /B1 landed at /);
  assert.match(e.run(['report', 'B2', '--done', 'all'], { cwd: wts[1] }).all, /merge main into your branch/);
  git(wts[1], 'merge', '-q', '-m', '2: catch up with main', 'main');
  assert.match(e.run(['report', 'B2', '--done', 'all'], { cwd: wts[1] }).all, /B2 landed at /);
  assert.deepEqual(of(e, 'batch.fail'), []);
  const landed = fs.readFileSync(path.join(e.dir, SPEC), 'utf8');
  for (const line of added) assert.equal(landed.split('\n').filter((l) => l === line).length, 1);
  assert.doesNotMatch(landed, /^(<<<<<<<|=======|>>>>>>>)/m);
}));
