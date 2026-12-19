import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, codeOf, wtOf, commitFile } from './helpers.mjs';

function writeProbeFile(e, name, code) {
  const file = path.join(e.dir, '.minions', 'probes', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, code);
  return file;
}

test('a standing probe that names its script by a path from the checkout is refused as a full path is, on the probe command and on filing, and records no file', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  writeProbeFile(e, 'red.mjs', 'process.exit(1)\n');
  const refused = e.run(['probe', '1', 'node .minions/probes/red.mjs']);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the probe names a file of the board's folder/);
  assert.match(refused.all, /name it in the command as \{probes\}\/<its path there>/);
  const filing = e.run(['add', 'the menu jumps', '--kind', 'defect', '--c', '[run] green', '--probe', 'node ./.minions/probes/red.mjs', '--words', 'w']);
  assert.equal(filing.code, 1);
  assert.match(filing.all, /the probe names a file of the board's folder/);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 1);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  assert.match(e.ok(['probe', '1', 'node {probes}/red.mjs']), /^P1 guards card 1: red now/m);
}));

test('a standing probe that names its script in the probes folder by a path with dot segments, doubled slashes or a parent step is refused, and records no file', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  writeProbeFile(e, 'red.mjs', 'process.exit(1)\n');
  for (const cmd of [
    'node ./.minions/./probes/red.mjs',
    'node .minions/./probes/red.mjs',
    'node .minions//probes/red.mjs',
    'node .minions/x/../probes/red.mjs',
    `node ${e.dir}/.minions/./probes/red.mjs`,
  ]) {
    const refused = e.run(['probe', '1', cmd]);
    assert.equal(refused.code, 1, cmd);
    assert.match(refused.all, /the probe names a file of the board's folder/, cmd);
  }
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  assert.match(e.ok(['probe', '1', 'node {probes}/red.mjs']), /^P1 guards card 1: red now/m);
}));

test('a standing probe that names its script through the root placeholder is refused, and records no file', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  writeProbeFile(e, 'red.mjs', 'process.exit(1)\n');
  const refused = e.run(['probe', '1', 'node {root}/.minions/probes/red.mjs']);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the probe names a file of the board's folder/);
  assert.match(refused.all, /name it in the command as \{probes\}\/<its path there>/);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  assert.match(e.ok(['probe', '1', 'node {probes}/red.mjs']), /^P1 guards card 1: red now/m);
}));

test('a standing probe that names a script of the board folder by its full path is refused on a card already landed too, and a card filed with one is refused before anything is recorded', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  writeProbeFile(e, 'red.mjs', 'process.exit(1)\n');
  const cmd = `node ${path.join(e.dir, '.minions', 'probes', 'red.mjs')}`;
  const filing = e.run(['add', 'the menu jumps', '--kind', 'defect', '--c', '[run] green', '--probe', cmd, '--words', 'w']);
  assert.equal(filing.code, 1);
  assert.match(filing.all, /the probe names a file of the board's folder/);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 0);
}));

test('a reviewer finding whose probe names a script of the board folder by its full path becomes a card without the probe, and no probe is recorded', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  writeProbeFile(e, 'V1/safe.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('safe.txt') ? 0 : 1);\n");
  const v1 = e.ok(['review', 'B1']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: 1, probe: `node ${path.join(e.dir, '.minions', 'probes', 'V1', 'safe.mjs')}` }], covered: 'everything' }));
  const out = e.ok(['verdict', 'V1', '--code', codeOf(v1)], { cwd: wt });
  assert.match(out, /"unsafe": the probe names a file of the board's folder/);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
}));

test('a reviewer finding whose probe names a script of the board folder by a relative path outside the probes folder runs from the board root, and a script that exits 0 confirms nothing', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  fs.writeFileSync(path.join(e.dir, '.minions', 'check.mjs'), 'process.exit(0)\n');
  const v1 = e.ok(['review', 'B1']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: 1, probe: 'node .minions/check.mjs' }], covered: 'everything' }));
  const out = e.ok(['verdict', 'V1', '--code', codeOf(v1)], { cwd: wt });
  assert.match(out, /"unsafe": its probe passes \(R\d+\): it becomes a card, not a blocker/);
  assert.doesNotMatch(out, /confirmed finding/);
}));

test('a standing probe that names a script of the board folder outside the probes folder, by a relative or a full path, is refused on the probe command and on filing, and records no file', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  const file = path.join(e.dir, '.minions', 'x', 'red.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'process.exit(1)\n');
  for (const cmd of ['node .minions/x/red.mjs', 'node ./.minions/x/red.mjs', `node ${file}`]) {
    const refused = e.run(['probe', '1', cmd]);
    assert.equal(refused.code, 1, cmd);
    assert.match(refused.all, /the probe names a file of the board's folder/, cmd);
    assert.match(refused.all, /name it in the command as \{probes\}\/<its path there>/, cmd);
  }
  const filing = e.run(['add', 'the menu jumps', '--kind', 'defect', '--c', '[run] green', '--probe', 'node .minions/x/red.mjs', '--words', 'w']);
  assert.equal(filing.code, 1);
  assert.match(filing.all, /the probe names a file of the board's folder/);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 1);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  writeProbeFile(e, 'x-red.mjs', 'process.exit(1)\n');
  assert.match(e.ok(['probe', '1', 'node {probes}/x-red.mjs']), /^P1 guards card 1: red now/m);
}));

test('a confirmed reviewer finding whose probe names a script of the board folder outside the probes folder is filed without a guard probe, even when that probe fails', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  fs.writeFileSync(path.join(e.dir, '.minions', 'check.mjs'), 'process.exit(1)\n');
  const v1 = e.ok(['review', 'B1']);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [{ done: ['[see] it is settled'], plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: 1, breaks: { card: 1, quote: 'it is safe' }, probe: 'node .minions/check.mjs' }], covered: 'everything' }));
  const out = e.ok(['verdict', 'V1', '--code', codeOf(v1)], { cwd: wt });
  assert.match(out, /"unsafe": the probe names a file of the board's folder, .*it is filed without its probe/);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
}));
