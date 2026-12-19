import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a probe that names the main checkout is refused on a card not yet landed, with the way to write it; the same probe written against the current directory is registered', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  fs.writeFileSync(path.join(e.dir, 'check.mjs'), 'process.exit(1);\n');
  const refused = e.run(['probe', '1', `node ${e.dir}/check.mjs`]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the probe names the main checkout, /);
  assert.match(refused.all, /do: write the command against \{dir\}, the checkout the probe runs in, instead of /);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  assert.match(e.ok(['probe', '1', 'node {dir}/check.mjs']), /^P1 guards card 1: red now/m);
}));

test('a card filed with a probe that names the main checkout is refused before anything is recorded', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const filing = e.run(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] green', '--probe', `node ${e.dir}/check.mjs`, '--words', 'w']);
  assert.equal(filing.code, 1);
  assert.match(filing.all, /the probe names the main checkout, /);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 0);
}));

test('a probe a worker reports that names the main checkout does not refuse the report: its card is filed without the probe, and the report says why', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'page', '--c', '[see] looks right', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.mkdirSync(path.join(wt, 'shots'));
  fs.writeFileSync(path.join(wt, 'shots', 'pin.png'), 'png');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: page');
  const input = JSON.stringify({
    cards: { 1: { state: 'done', proof: 'shots/pin.png' } },
    found: [{ breaks: { card: 1, quote: 'looks right' }, plain: 'The owner would lose time.', title: 'header overlaps', why: 'on small screens', kind: 'defect', area: 'ui', probe: `node ${e.dir}/check.mjs` }],
  });
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input });
  assert.match(out, /the probe names the main checkout, .*card filed without it: write the command against \{dir\}, the checkout the probe runs in/);
  assert.ok(e.events().some((x) => x.do === 'card.add' && x.title === 'header overlaps'));
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
}));

test('a probe that gives the board folder as a bare argument is registered on a card not landed, and one that names a file in the main checkout through the placeholder is refused', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  const refused = e.run(['probe', '1', 'node {root}/check.mjs']);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the probe names the main checkout, /);
  const file = path.join(e.dir, '.minions', 'probes', 'x', 'reads-record.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "import fs from 'node:fs';\nimport path from 'node:path';\nprocess.exit(fs.existsSync(path.join(process.argv[2], '.minions')) ? 1 : 2);\n");
  assert.match(e.ok(['probe', '1', 'node {probes}/x/reads-record.mjs {root}']), /^P1 guards card 1: red now/m);
}));

test('a relative path that holds the board folder name inside a longer path does not name the main checkout', async () => {
  const { namesMainCheckout } = await import('../lib/probes.mjs');
  assert.equal(namesMainCheckout('/app', 'node src/app/check.mjs'), false);
  assert.equal(namesMainCheckout('/workspace', 'node packages/workspace/check.mjs'), false);
  assert.equal(namesMainCheckout('/app', 'node /app/check.mjs'), true);
});

test('a probe that names a script by its full path outside the board is refused on the probe command and on filing, a worker\'s found card is filed without it, and a tool on the path is still taken', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the search box', '--c', '[run] green', '--area', 'ui', '--words', 'w']);
  const red = path.join(e.base, 'elsewhere', 'red.mjs');
  fs.mkdirSync(path.dirname(red), { recursive: true });
  fs.writeFileSync(red, 'process.exit(1)\n');
  const refused = e.run(['probe', '1', `node ${red}`]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the probe names .*red\.mjs by its full path, outside the board's folder/);
  assert.match(refused.all, /do: write it under .* and name it in the command as \{probes\}\/<its path there>/);
  const filing = e.run(['add', 'the menu jumps', '--kind', 'defect', '--c', '[run] green', '--probe', `node ${red}`, '--words', 'w']);
  assert.equal(filing.code, 1);
  assert.match(filing.all, /by its full path, outside the board's folder/);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 1);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  const wt = wtOf(e.ok(['dispatch', '1']));
  git(wt, 'commit', '-q', '--allow-empty', '-m', '1: search box');
  const input = JSON.stringify({
    cards: { 1: { state: 'done', proof: 'green' } },
    found: [{ breaks: { card: 1, quote: 'green' }, plain: 'The owner would lose time.', title: 'header overlaps', why: 'on small screens', kind: 'defect', area: 'ui', probe: `node ${red}` }],
  });
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input }), /by its full path, outside the board's folder.*card filed without it/);
  assert.ok(e.events().some((x) => x.do === 'card.add' && x.title === 'header overlaps'));
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  e.ok(['add', 'the footer jumps', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  assert.match(e.ok(['probe', '3', `${process.execPath} -e "process.exit(1)"`]), /^P1 guards card 3: red now/m);
}));

test('a probe that changes into the board folder or reads a file through it is refused on a card not yet landed, and a bare argument to a script is registered', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the readme lacks a title', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  for (const cmd of ['cd {root} && grep -q "a title" README.md', 'git -C {root} show HEAD:README.md', 'cat "{root}"/README.md']) {
    const refused = e.run(['probe', '1', cmd]);
    assert.equal(refused.code, 1, cmd);
    assert.match(refused.all, /the probe names the main checkout, /, cmd);
  }
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  const file = path.join(e.dir, '.minions', 'probes', 'x', 'red.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'process.exit(1)\n');
  assert.match(e.ok(['probe', '1', 'node {probes}/x/red.mjs {root}']), /^P1 guards card 1: red now/m);
}));
