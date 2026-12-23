import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, wtOf } from '../board.mjs';

const probes = (e) => e.json(['list', 'probes']).probes;
const titles = (e) => e.json(['list', 'cards']).cards.map((c) => c.title);
const FILED = 'the header (criterion 1): the test "the header stays on its row" fails';
const found = (leaf, probe) => ({ under: `${leaf}.1`, test: 'the header stays on its row', difficulty: 'ordinary', probe });

test('a probe that names the main checkout is refused on a card not yet landed, with the way to write it; the same probe written against the current directory is registered', withEnv({}, (e) => {
  e.board('the goal', e.passing(script(e, 'ok.mjs', 'process.exit(0)\n')));
  const no = e.card('the search box jumps', '[run] green', ['--words', 'w']);
  fs.writeFileSync(path.join(e.dir, 'check.mjs'), 'process.exit(1);\n');
  const refused = e.run(['probe', String(no), `node ${e.dir}/check.mjs`]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the probe names the main checkout, /);
  assert.match(refused.all, /do: write the command against \{dir\}, the checkout the probe runs in, instead of /);
  assert.deepEqual(probes(e), []);
  assert.match(e.ok(['probe', String(no), 'node {dir}/check.mjs']), new RegExp(`^P1 guards card ${no}: red now`, 'm'));
}));

test('a card filed with a probe that names the main checkout is refused before anything is recorded', withEnv({}, (e) => {
  e.board('the goal', e.passing(script(e, 'ok.mjs', 'process.exit(0)\n')));
  const leaf = e.leaf('the search box jumps', '[run] green');
  let filing;
  assert.equal(e.wrote(() => { filing = e.run(['add', '--under', `${leaf}.1`, '--kind', 'defect', '--probe', `node ${e.dir}/check.mjs`, '--words', 'w']); }), false);
  assert.equal(filing.code, 1);
  assert.match(filing.all, /the probe names the main checkout, /);
}));

test('a probe a worker reports that names the main checkout does not refuse the report: its card is filed without the probe, and the report says why', withEnv({}, (e) => {
  e.board('g');
  const leaf = e.leaf('the header', '[see] ok');
  const no = e.card('page', '[see] looks right', ['--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  fs.mkdirSync(path.join(wt, 'shots'));
  fs.writeFileSync(path.join(wt, 'shots', 'pin.png'), 'png');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', `${no}: page`);
  const input = JSON.stringify({ cards: { [no]: { state: 'done', proof: 'shots/pin.png' } }, found: [found(leaf, `node ${e.dir}/check.mjs`)] });
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input });
  assert.match(out, /the probe names the main checkout, .*card filed without it: write the command against \{dir\}, the checkout the probe runs in/);
  assert.ok(titles(e).includes(FILED));
  assert.deepEqual(probes(e), []);
}));

test('a probe that gives the board folder as a bare argument is registered on a card not landed, and one that names a file in the main checkout through the placeholder is refused', withEnv({}, (e) => {
  e.board('the goal', e.passing(script(e, 'ok.mjs', 'process.exit(0)\n')));
  const no = e.card('the search box jumps', '[run] green', ['--words', 'w']);
  const refused = e.run(['probe', String(no), 'node {root}/check.mjs']);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the probe names the main checkout, /);
  const file = path.join(e.dir, '.minions', 'probes', 'x', 'reads-record.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "import fs from 'node:fs';\nimport path from 'node:path';\nprocess.exit(fs.existsSync(path.join(process.argv[2], '.minions')) ? 1 : 2);\n");
  assert.match(e.ok(['probe', String(no), 'node {probes}/x/reads-record.mjs {root}']), new RegExp(`^P1 guards card ${no}: red now`, 'm'));
}));

test('a relative path that holds the board folder name inside a longer path does not name the main checkout', async () => {
  const { namesMainCheckout } = await import('../../lib/probes.mjs');
  assert.equal(namesMainCheckout('/app', 'node src/app/check.mjs'), false);
  assert.equal(namesMainCheckout('/workspace', 'node packages/workspace/check.mjs'), false);
  assert.equal(namesMainCheckout('/app', 'node /app/check.mjs'), true);
});

test('a probe that names a script by its full path outside the board is refused on the probe command and on filing, a worker\'s found card is filed without it, and a tool on the path is still taken', withEnv({}, (e) => {
  e.board('the goal', e.passing(script(e, 'ok.mjs', 'process.exit(0)\n')));
  const leaf = e.leaf('the header', '[see] ok');
  const no = e.card('the search box', '[run] green', ['--area', 'ui', '--words', 'w']);
  const red = path.join(e.base, 'elsewhere', 'red.mjs');
  fs.mkdirSync(path.dirname(red), { recursive: true });
  fs.writeFileSync(red, 'process.exit(1)\n');
  const refused = e.run(['probe', String(no), `node ${red}`]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the probe names .*red\.mjs by its full path, outside the board's folder/);
  assert.match(refused.all, /do: write it under .* and name it in the command as \{probes\}\/<its path there>/);
  const menu = e.leaf('the menu jumps', '[run] green');
  let filing;
  assert.equal(e.wrote(() => { filing = e.run(['add', '--under', `${menu}.1`, '--kind', 'defect', '--probe', `node ${red}`, '--words', 'w']); }), false);
  assert.equal(filing.code, 1);
  assert.match(filing.all, /by its full path, outside the board's folder/);
  assert.deepEqual(probes(e), []);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  git(wt, 'commit', '-q', '--allow-empty', '-m', `${no}: search box`);
  const input = JSON.stringify({ cards: { [no]: { state: 'done', proof: 'green' } }, found: [found(leaf, `node ${red}`)] });
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input }), /by its full path, outside the board's folder.*card filed without it/);
  assert.ok(titles(e).includes(FILED));
  assert.deepEqual(probes(e), []);
  const footer = e.card('the footer jumps', '[run] green', ['--words', 'w']);
  assert.match(e.ok(['probe', String(footer), `${process.execPath} -e "process.exit(1)"`]), new RegExp(`^P1 guards card ${footer}: red now`, 'm'));
}));

test('a probe that changes into the board folder or reads a file through it is refused on a card not yet landed, and a bare argument to a script is registered', withEnv({}, (e) => {
  e.board('the goal', e.passing(script(e, 'ok.mjs', 'process.exit(0)\n')));
  const no = e.card('the readme lacks a title', '[run] green', ['--words', 'w']);
  for (const cmd of ['cd {root} && grep -q "a title" README.md', 'git -C {root} show HEAD:README.md', 'cat "{root}"/README.md']) {
    const refused = e.run(['probe', String(no), cmd]);
    assert.equal(refused.code, 1, cmd);
    assert.match(refused.all, /the probe names the main checkout, /, cmd);
  }
  assert.deepEqual(probes(e), []);
  const file = path.join(e.dir, '.minions', 'probes', 'x', 'red.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'process.exit(1)\n');
  assert.match(e.ok(['probe', String(no), 'node {probes}/x/red.mjs {root}']), new RegExp(`^P1 guards card ${no}: red now`, 'm'));
}));
