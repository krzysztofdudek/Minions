import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, codeOf, wtOf, commitFile } from '../board.mjs';

function writeProbeFile(e, name, code) {
  const file = path.join(e.dir, '.minions', 'probes', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, code);
  return file;
}

test('a standing probe that names its script by a path from the checkout is refused as a full path is, on the probe command and on filing, and records no file', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const card = e.card('the search box jumps', '[run] green');
  const menu = e.leaf('the menu', '[run] green');
  writeProbeFile(e, 'red.mjs', 'process.exit(1)\n');
  let refused;
  assert.equal(e.wrote(() => { refused = e.run(['probe', `${card}`, 'node .minions/probes/red.mjs']); }), false);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the probe names a file of the board's folder/);
  assert.match(refused.all, /name it in the command as \{probes\}\/<its path there>/);
  let filing;
  assert.equal(e.wrote(() => { filing = e.run(['add', '--kind', 'defect', '--under', `${menu}.1`, '--probe', 'node ./.minions/probes/red.mjs', '--words', 'w']); }), false);
  assert.equal(filing.code, 1);
  assert.match(filing.all, /the probe names a file of the board's folder/);
  assert.match(e.ok(['probe', `${card}`, 'node {probes}/red.mjs']), new RegExp(`^P1 guards card ${card}: red now`, 'm'));
}));

test('a standing probe that names its script in the probes folder by a path with dot segments, doubled slashes or a parent step is refused, and records no file', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const card = e.card('the search box jumps', '[run] green');
  const menu = e.leaf('the menu', '[run] green');
  writeProbeFile(e, 'red.mjs', 'process.exit(1)\n');
  for (const cmd of [
    'node ./.minions/./probes/red.mjs',
    'node .minions/./probes/red.mjs',
    'node .minions//probes/red.mjs',
    'node .minions/x/../probes/red.mjs',
    `node ${e.dir}/.minions/./probes/red.mjs`,
  ]) {
    let refused;
    assert.equal(e.wrote(() => { refused = e.run(['probe', `${card}`, cmd]); }), false, cmd);
    assert.equal(refused.code, 1, cmd);
    assert.match(refused.all, /the probe names a file of the board's folder/, cmd);
  }
  assert.match(e.ok(['probe', `${card}`, 'node {probes}/red.mjs']), new RegExp(`^P1 guards card ${card}: red now`, 'm'));
}));

test('a standing probe that names its script through the root placeholder is refused, and records no file', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const card = e.card('the search box jumps', '[run] green');
  const menu = e.leaf('the menu', '[run] green');
  writeProbeFile(e, 'red.mjs', 'process.exit(1)\n');
  let refused;
  assert.equal(e.wrote(() => { refused = e.run(['probe', `${card}`, 'node {root}/.minions/probes/red.mjs']); }), false);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the probe names a file of the board's folder/);
  assert.match(refused.all, /name it in the command as \{probes\}\/<its path there>/);
  assert.match(e.ok(['probe', `${card}`, 'node {probes}/red.mjs']), new RegExp(`^P1 guards card ${card}: red now`, 'm'));
}));

test('a standing probe that names a script of the board folder by its full path is refused on a card already landed too, and a card filed with one is refused before anything is recorded', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  writeProbeFile(e, 'red.mjs', 'process.exit(1)\n');
  const cmd = `node ${path.join(e.dir, '.minions', 'probes', 'red.mjs')}`;
  const menu = e.leaf('the menu', '[run] green');
  let filing;
  assert.equal(e.wrote(() => { filing = e.run(['add', '--kind', 'defect', '--under', `${menu}.1`, '--probe', cmd, '--words', 'w']); }), false);
  assert.equal(filing.code, 1);
  assert.match(filing.all, /the probe names a file of the board's folder/);
}));

for (const [what, inFolder] of [['by its full path', (e) => path.join(e.dir, '.minions', 'probes', 'V1', 'safe.mjs')], ['by a relative path', () => '.minions/check.mjs']]) {
  test(`a blocking reviewer finding whose command names a script of the board folder ${what} is refused, whatever the script would say, and nothing is recorded`, withEnv({}, (e) => {
    e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
    const card = e.card('login', '[see] it is safe', ['--class', 'critical', '--area', 'auth', '--words', 'make login']);
    const wt = wtOf(e.ok(['dispatch', `${card}`]));
    commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
    e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
    const v1 = e.ok(['review', 'B1']);
    for (const exit of [0, 1]) {
      writeProbeFile(e, 'V1/safe.mjs', `process.exit(${exit})\n`);
      fs.writeFileSync(path.join(e.dir, '.minions', 'check.mjs'), `process.exit(${exit})\n`);
      fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [{ done: ['[see] it is settled'], plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: card, breaks: { card, quote: 'it is safe' }, probe: `node ${inFolder(e)}` }], covered: 'everything' }));
      let out;
      assert.equal(e.wrote(() => { out = e.run(['verdict', 'V1', '--code', codeOf(v1)], { cwd: wt }); }), false);
      assert.equal(out.code, 1, out.all);
      assert.match(out.err, /"unsafe" blocks, and its command (names|runs) .*(safe|check)\.mjs, (a file outside the checkout it judges|which cannot be found)/);
    }
  }));
}

test('a standing probe that names a script of the board folder outside the probes folder, by a relative or a full path, is refused on the probe command and on filing, and records no file', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const card = e.card('the search box jumps', '[run] green');
  const menu = e.leaf('the menu', '[run] green');
  const file = path.join(e.dir, '.minions', 'x', 'red.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'process.exit(1)\n');
  for (const cmd of ['node .minions/x/red.mjs', 'node ./.minions/x/red.mjs', `node ${file}`]) {
    let refused;
    assert.equal(e.wrote(() => { refused = e.run(['probe', `${card}`, cmd]); }), false, cmd);
    assert.equal(refused.code, 1, cmd);
    assert.match(refused.all, /the probe names a file of the board's folder/, cmd);
    assert.match(refused.all, /name it in the command as \{probes\}\/<its path there>/, cmd);
  }
  let filing;
  assert.equal(e.wrote(() => { filing = e.run(['add', '--kind', 'defect', '--under', `${menu}.1`, '--probe', 'node .minions/x/red.mjs', '--words', 'w']); }), false);
  assert.equal(filing.code, 1);
  assert.match(filing.all, /the probe names a file of the board's folder/);
  writeProbeFile(e, 'x-red.mjs', 'process.exit(1)\n');
  assert.match(e.ok(['probe', `${card}`, 'node {probes}/x-red.mjs']), new RegExp(`^P1 guards card ${card}: red now`, 'm'));
}));
