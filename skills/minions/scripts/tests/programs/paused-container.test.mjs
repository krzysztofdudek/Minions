import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, script, commitFile, SCRIPT, askTheRealDocker, handedIn } from '../board.mjs';
import { containerStandIns } from '../container-stand-ins.mjs';
import { CONTAINER_DOWN } from '../../lib/runs.mjs';

askTheRealDocker();

// stand-ins for the dev container's command and for Docker: each call is written to a log, and nothing starts
function stubs(e) {
  const stand = containerStandIns(path.join(e.base, 'containers'));
  return { bin: stand.bin, log: path.join(stand.state, 'calls'), stand };
}

// a test runs inside its dev container, where /.dockerenv tells the tool it is inside one already: the file is hidden for the tool here
function hiddenMarker(e) {
  const hide = path.join(e.base, 'hide-dockerenv.cjs');
  fs.writeFileSync(hide, "const fs = require('node:fs');\nconst exists = fs.existsSync;\nfs.existsSync = (p) => (p === '/.dockerenv' ? false : exists(p));\n");
  return hide;
}

const text = (r) => r.stdout + r.stderr;
const probeRuns = (e) => e.json(['list', 'runs']).runs.map((r) => e.thing(r.label)).filter((r) => r.check === 'probe');
const cards = (e) => e.json(['list', 'cards']).cards;
const okFast = (e) => e.passing(script(e, 'ok.mjs', 'process.exit(0)\n'));
const defect = (leaf, probe) => ['add', '--under', `${leaf}.1`, '--kind', 'defect', '--probe', probe, '--words', 'w'];

test('a paused board starts no dev container: add --probe, probe and edit --probe say the container waits for the start, a check says nothing about it, and nothing is built; after the start the container is used again', withEnv({}, (e) => {
  const { bin, log } = stubs(e);
  const hide = hiddenMarker(e);
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "paused" }\n', 'dev container');
  e.board('the goal', okFast(e));
  const page = e.card('the page breaks', '[run] green', ['--words', 'w']);
  const form = e.leaf('the form breaks', '[run] green');
  const menuLeaf = e.leaf('the menu breaks', '[run] green');
  const env = e.env({ PATH: [bin, process.env.PATH].join(path.delimiter) });
  const tool = (args) => spawnSync(process.execPath, ['-r', hide, SCRIPT, ...args], { cwd: e.dir, encoding: 'utf8', env });

  assert.equal(tool(['stop', '--hard', '--words', 'the machine needs its memory']).status, 0);

  const before = cards(e).length;
  const added = tool(defect(form, 'sh -c "exit 1"'));
  assert.equal(added.status, 1, text(added));
  assert.match(text(added), /the dev container of this checkout waits for the board's start: nothing is built; no card is filed/);
  assert.equal(cards(e).length, before, 'the card with the probe is not filed');

  const probed = tool(['probe', String(page), 'sh -c "exit 1"']);
  assert.equal(probed.status, 1, text(probed));
  assert.match(text(probed), /the probe shows nothing \(R\d+\): the dev container of this checkout waits for the board's start: nothing is built/);

  const edited = tool(['edit', String(page), '--probe', 'sh -c "exit 1"', '--words', 'w']);
  assert.notEqual(edited.status, 0, text(edited));
  assert.match(text(edited), /the dev container of this checkout waits for the board's start: nothing is built/);

  const checked = tool(['run', 'fast']);
  assert.equal(checked.status, 0, text(checked));
  assert.doesNotMatch(text(checked), /dev container/, 'a check starts no dev container, so a paused board says nothing about one');

  const beyondListing = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n').filter((l) => l && !/^docker (ps -aq|images --format .*)$/.test(l));
  assert.deepEqual(beyondListing(), [], 'nothing ran but the listing that ends the folder of the check');

  assert.equal(tool(['start', '--words', 'go on']).status, 0);
  const menu = tool(defect(menuLeaf, 'sh -c "exit 1"'));
  assert.equal(menu.status, 0, text(menu));
  assert.deepEqual(beyondListing(), [], 'filing the card starts no container');
  tool(['probe', menu.stdout.match(/^(\d+) /m)[1]]);
  // on Windows a dev-container probe is refused before any container is brought up
  if (process.platform !== 'win32') assert.match(fs.readFileSync(log, 'utf8'), /^devcontainer up --workspace-folder /m, 'once the board starts, the first run of its probe brings the dev container up again');
}));

// a scene with one card whose probe runs in the checkout's dev container, dispatched, its work committed; the marker of being inside a container is hidden for every process
function pausedScene(e) {
  const { bin, log } = stubs(e);
  const hide = hiddenMarker(e);
  e.board('the goal', okFast(e));
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const leaf = e.leaf('a file is missing', '[run] green');
  const out = e.ok(defect(leaf, 'sh -c "test -f a.txt || exit 1"'));
  const no = Number(out.match(/^(\d+) /m)[1]);
  const probe = out.match(/\b(P\d+) registered/)[1];
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "paused" }\n', 'dev container');
  const env = e.env({ PATH: [bin, process.env.PATH].join(path.delimiter), NODE_OPTIONS: `--require ${hide}` });
  const tool = (args, { cwd = e.dir, input } = {}) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env, input });
  const d = tool(['dispatch', String(no)]);
  const wt = text(d).match(/^B\d+ open: .* · (.+)$/m)?.[1];
  assert.ok(wt, text(d));
  commitFile(wt, 'a.txt', '1\n', '1: a');
  return { tool, wt, log, no, probe };
}

test('on a paused board a landing whose probe would need the dev container waits for the start: the batch is not sent back, and it lands after the start', withEnv({}, (e) => {
  const { tool, wt, log, no, probe } = pausedScene(e);
  // Windows refuses a dev-container probe on a running board, so there the batch is reported after the pause, where the probe waits as on the other systems
  const windows = process.platform === 'win32';
  if (windows) assert.equal(tool(['stop', '--hard', '--words', 'the machine needs its memory']).status, 0);
  const reported = text(tool(['report', 'B1', '-'], { cwd: wt, input: handedIn([no]) }));
  if (windows) assert.match(reported, new RegExp(`B1 waits: ${probe} not run`));
  else {
    assert.match(reported, /ready to land/);
    assert.equal(tool(['stop', '--hard', '--words', 'the machine needs its memory']).status, 0);
  }
  fs.rmSync(log, { force: true });
  const land = tool(['land', 'B1']);
  assert.match(text(land), new RegExp(`B1 waits: ${probe} not run, the dev container of this checkout waits for the board's start: nothing is built \\(R\\d+\\); main was not touched; the check runs again at the next landing`));
  assert.equal(e.thing('B1').state, 'reported', 'nothing is sent back and nothing lands');
  assert.doesNotMatch(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', /^devcontainer /m, 'no dev container was brought up or entered while the board was paused');
  assert.equal(tool(['start', '--words', 'go on']).status, 0);
  const landed = tool(['land', 'B1']);
  // once the board runs, Windows refuses the probe, and a probe that cannot look holds the batch: it is not sent back, and nothing lands
  if (windows) {
    assert.match(text(landed), new RegExp(`B1 waits: ${probe} not run`));
    assert.equal(e.thing('B1').state, 'reported', text(landed));
  } else assert.equal(e.thing('B1').state, 'landed', text(landed));
}));

test('a report on a paused board waits at its probe instead of sending the batch back, and files every found card, the one with a probe too', withEnv({}, (e) => {
  const { tool, wt, log, no, probe } = pausedScene(e);
  const menu = e.leaf('the menu breaks', '[see] the menu opens and shows its items');
  const built = Number(e.ok(['add', '--under', `${menu}.1`, '--words', 'w']).match(/^(\d+) /m)[1]);
  const footer = e.leaf('the footer is wrong', '[run] the footer shows the current year');
  e.ok(['done', String(built), '--note', 'built']);
  assert.equal(tool(['stop', '--hard', '--words', 'the machine needs its memory']).status, 0);
  fs.rmSync(log, { force: true });
  const found = [
    { under: `${menu}.1`, test: 'the menu opens', kind: 'defect', difficulty: 'ordinary', probe: 'sh -c "exit 1"' },
    { under: `${footer}.1`, test: 'the footer is current', kind: 'defect', difficulty: 'mechanical' },
  ];
  const rep = tool(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', no_test: 'no test of the suite can show this fault' } }, found }) });
  assert.equal(rep.status, 0, text(rep));
  const added = text(rep).match(/(P\d+) registered with no run yet: the dev container of this checkout waits for the board's start: nothing is built; its first run, in its dev container, happens after the start/)?.[1];
  assert.ok(added, text(rep));
  assert.match(text(rep), new RegExp(`B1 waits: ${probe} not run, the dev container of this checkout waits for the board's start: nothing is built \\(R\\d+\\); the check runs again at the next landing\\. Your part is done\\.`));
  assert.doesNotMatch(text(rep), /back to you/);
  assert.equal(e.thing('B1').state, 'reported', 'the batch is not sent back');
  const titles = cards(e).map((c) => c.title);
  assert.ok(titles.includes('the menu breaks (criterion 1): the test "the menu opens" fails') && titles.includes('the footer is wrong (criterion 1): the test "the footer is current" fails'), titles.join(' | '));
  const second = e.state().record.find((x) => x.do === 'probe.add' && `P${x.no}` === added);
  assert.ok(second, added);
  assert.equal(second.run, undefined, 'the found card\'s probe has no run yet');
  assert.doesNotMatch(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', /^devcontainer /m, 'no dev container was brought up or entered while the board was paused');
}));

test('a board that turns its probes\' container off runs a probe of a checkout with a dev container on the machine: no dev container is brought up or entered for it', withEnv({}, (e) => {
  const { bin, log } = stubs(e);
  const hide = hiddenMarker(e);
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "host probes" }\n', 'dev container');
  e.board('the goal', okFast(e));
  e.ok(['set', 'probes.container', 'off', '--words', 'the machine runs the probes']);
  const env = e.env({ PATH: [bin, process.env.PATH].join(path.delimiter), NODE_OPTIONS: `--require ${hide}` });
  const tool = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: e.dir, encoding: 'utf8', env });
  const form = e.leaf('the form breaks', '[run] green');
  const added = tool(defect(form, 'sh -c "exit 1"'));
  assert.equal(added.status, 0, text(added));
  const runs = probeRuns(e);
  assert.equal(runs.length, 1, 'the probe ran once, at the add, on the machine');
  assert.equal(runs[0].exit, 1, 'its own exit: the fault is there');
  assert.doesNotMatch(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', /^devcontainer /m, 'no dev container was brought up or entered');
}));

// the stand-ins of a dev container whose `up` fails: Docker is not there to bring it up
function brokenStubs(e) {
  const made = stubs(e);
  made.stand.set('up-fails');
  return made;
}

// a scene with one card whose probe runs in the checkout's dev container, which cannot be brought up: the card is dispatched and its work committed
function brokenScene(e) {
  const { bin, log } = brokenStubs(e);
  const hide = hiddenMarker(e);
  e.board('the goal', okFast(e));
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const leaf = e.leaf('a file is missing', '[run] green');
  const out = e.ok(defect(leaf, 'sh -c "test -f a.txt || exit 1"'));
  const no = Number(out.match(/^(\d+) /m)[1]);
  const probe = out.match(/\b(P\d+) registered/)[1];
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "broken" }\n', 'dev container');
  const env = e.env({ PATH: [bin, process.env.PATH].join(path.delimiter), NODE_OPTIONS: `--require ${hide}` });
  const tool = (args, { cwd = e.dir, input } = {}) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env, input });
  const d = tool(['dispatch', String(no)]);
  const wt = text(d).match(/^B\d+ open: .* · (.+)$/m)?.[1];
  assert.ok(wt, text(d));
  commitFile(wt, 'a.txt', '1\n', '1: a');
  return { tool, wt, log, no, probe };
}

test('a dev container that cannot be brought up: its probe says so in plain words and is not red, and the landing waits instead of sending the batch back', withEnv({}, (e) => {
  const { tool, wt, no, probe } = brokenScene(e);
  // Windows refuses a dev-container probe before any container is brought up: there the probe shows nothing, its run logs the refusal, and nothing lands
  if (process.platform === 'win32') {
    const probed = tool(['probe', String(no), 'sh -c "exit 1"']);
    assert.equal(probed.status, 1, text(probed));
    assert.match(text(probed), /the probe shows nothing \(R\d+\): it exits 125, not 1/);
    assert.doesNotMatch(text(probed), /could not be brought up/);
    tool(['report', 'B1', '-'], { cwd: wt, input: handedIn([no]) });
    tool(['land', 'B1']);
    assert.notEqual(e.thing('B1').state, 'landed', 'nothing lands while the probe is refused');
    const run = probeRuns(e).filter((x) => x.exit === 125).at(-1);
    assert.ok(run, 'the run of the probe ended with the refusal code');
    assert.match(e.ok(['log', run.label]), /Dev-container probes are not supported on Windows/);
  } else {
    const probed = tool(['probe', String(no), 'sh -c "exit 1"']);
    assert.equal(probed.status, 1, text(probed));
    assert.match(text(probed), /the probe shows nothing \(R\d+\): the dev container of this checkout could not be brought up: a failure of the environment, not a fault of the probe; nothing is recorded/);
    assert.doesNotMatch(text(probed), /RED/);
    const reported = text(tool(['report', 'B1', '-'], { cwd: wt, input: handedIn([no]) }));
    assert.match(reported, new RegExp(`B1 waits: ${probe} not run, the dev container of this checkout could not be brought up: a failure of the environment, not a fault of the probe \\(R\\d+\\); the check runs again at the next landing\\. Your part is done\\.`));
    assert.doesNotMatch(reported, /back to you|RED/);
    const land = tool(['land', 'B1']);
    assert.match(text(land), new RegExp(`B1 waits: ${probe} not run, the dev container of this checkout could not be brought up: a failure of the environment, not a fault of the probe \\(R\\d+\\); main was not touched; the check runs again at the next landing`));
    assert.equal(e.thing('B1').state, 'reported', 'nothing is sent back and nothing lands');
    const run = probeRuns(e).filter((x) => x.exit === CONTAINER_DOWN).at(-1);
    assert.ok(run, 'the run of the probe ended with the environment code');
    assert.match(e.ok(['log', run.label]), /^the dev container of this checkout could not be brought up: a failure of the environment, not a fault of the probe$/m);
  }
}));
