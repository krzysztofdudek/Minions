import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, script, commitFile, markRunnable, SCRIPT, askTheRealDocker } from './helpers.mjs';
import { CONTAINER_DOWN } from '../lib/runs.mjs';

askTheRealDocker();

// stand-ins for the dev container's command and for Docker: each call is written to a log, and nothing starts
function stubs(e) {
  const bin = path.join(e.base, 'container-bin');
  const log = path.join(e.base, 'container-calls.log');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['devcontainer', 'docker']) {
    fs.writeFileSync(path.join(bin, name), `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(log)}, [${JSON.stringify(name)}, ...process.argv.slice(2)].join(' ') + '\\n');\n`, { mode: 0o755 });
    markRunnable(path.join(bin, name));
  }
  return { bin, log };
}

// a test runs inside its dev container, where /.dockerenv tells the tool it is inside one already: the file is hidden for the tool here
function hiddenMarker(e) {
  const hide = path.join(e.base, 'hide-dockerenv.cjs');
  fs.writeFileSync(hide, "const fs = require('node:fs');\nconst exists = fs.existsSync;\nfs.existsSync = (p) => (p === '/.dockerenv' ? false : exists(p));\n");
  return hide;
}

const text = (r) => r.stdout + r.stderr;

test('a paused board starts no dev container: add --probe, probe and edit --probe say the container waits for the start, a check says nothing about it, and nothing is built; after the start the container is used again', withEnv({}, (e) => {
  const { bin, log } = stubs(e);
  const hide = hiddenMarker(e);
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "paused" }\n', 'dev container');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the page breaks', '--plain', 'The page breaks when a card is added.', '--c', '[run] green', '--words', 'w']);
  const env = e.env({ PATH: [bin, process.env.PATH].join(path.delimiter) });
  const tool = (args) => spawnSync(process.execPath, ['-r', hide, SCRIPT, ...args], { cwd: e.dir, encoding: 'utf8', env });

  assert.equal(tool(['pause', '--words', 'the machine needs its memory']).status, 0);

  const added = tool(['add', 'the form breaks', '--plain', 'The form breaks.', '--c', '[run] green', '--probe', 'sh -c "exit 1"', '--words', 'w']);
  assert.equal(added.status, 1, text(added));
  assert.match(text(added), /the dev container of this checkout waits for the board's start: nothing is built; no card is filed/);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 1, 'the card with the probe is not filed');

  const probed = tool(['probe', '1', 'sh -c "exit 1"']);
  assert.equal(probed.status, 1, text(probed));
  assert.match(text(probed), /the probe shows nothing \(R\d+\): the dev container of this checkout waits for the board's start: nothing is built/);

  const edited = tool(['edit', '1', '--probe', 'sh -c "exit 1"', '--words', 'w']);
  assert.notEqual(edited.status, 0, text(edited));
  assert.match(text(edited), /the dev container of this checkout waits for the board's start: nothing is built/);

  const checked = tool(['run', 'fast']);
  assert.equal(checked.status, 0, text(checked));
  assert.doesNotMatch(text(checked), /dev container/, 'a check starts no dev container, so a paused board says nothing about one');

  assert.equal(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', '', 'no container command and no Docker command ran');

  assert.equal(tool(['start', '--words', 'go on']).status, 0);
  const menu = tool(['add', 'the menu breaks', '--plain', 'The menu breaks.', '--c', '[run] green', '--probe', 'sh -c "exit 1"', '--words', 'w']);
  assert.equal(menu.status, 0, text(menu));
  assert.equal(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', '', 'filing the card starts no container');
  tool(['probe', '2']);
  // on Windows a dev-container probe is refused before any container is brought up
  if (process.platform !== 'win32') assert.match(fs.readFileSync(log, 'utf8'), /^devcontainer up --workspace-folder /m, 'once the board starts, the first run of its probe brings the dev container up again');
}));

// a scene with one card whose probe runs in the checkout's dev container, dispatched, its work committed; the marker of being inside a container is hidden for every process
function pausedScene(e) {
  const { bin, log } = stubs(e);
  const hide = hiddenMarker(e);
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'a file is missing', '--plain', 'A file is missing.', '--c', '[run] green', '--probe', 'sh -c "test -f a.txt || exit 1"', '--words', 'w']);
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "paused" }\n', 'dev container');
  const env = e.env({ PATH: [bin, process.env.PATH].join(path.delimiter), NODE_OPTIONS: `--require ${hide}` });
  const tool = (args, { cwd = e.dir, input } = {}) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env, input });
  const d = tool(['dispatch', '1']);
  const wt = text(d).match(/^B\d+ open: .* · (.+)$/m)?.[1];
  assert.ok(wt, text(d));
  commitFile(wt, 'a.txt', '1\n', '1: a');
  return { tool, wt, log };
}

test('on a paused board a landing whose probe would need the dev container waits for the start: the batch is not sent back, and it lands after the start', withEnv({}, (e) => {
  const { tool, wt, log } = pausedScene(e);
  // Windows refuses a dev-container probe on a running board, so there the batch is reported after the pause, where the probe waits as on the other systems
  const windows = process.platform === 'win32';
  if (windows) assert.equal(tool(['pause', '--words', 'the machine needs its memory']).status, 0);
  const reported = text(tool(['report', 'B1', '--done', 'all'], { cwd: wt }));
  if (windows) assert.match(reported, /B1 waits: P1 not run/);
  else {
    assert.match(reported, /ready to land/);
    assert.equal(tool(['pause', '--words', 'the machine needs its memory']).status, 0);
  }
  fs.rmSync(log, { force: true });
  const at = e.events().length;
  const land = tool(['land', 'B1']);
  assert.match(text(land), /B1 waits: P1 not run, the dev container of this checkout waits for the board's start: nothing is built \(R\d+\); main was not touched; the check runs again at the next landing/);
  assert.deepEqual(e.events().slice(at).filter((x) => x.do === 'batch.fail' || x.do === 'batch.land'), [], 'nothing is sent back and nothing lands');
  assert.doesNotMatch(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', /^devcontainer /m, 'no dev container was brought up or entered while the board was paused');
  assert.equal(tool(['start', '--words', 'go on']).status, 0);
  const landed = tool(['land', 'B1']);
  // once the board runs, Windows refuses the probe, and a probe that cannot look holds the batch: it is not sent back, and nothing lands
  if (windows) {
    assert.match(text(landed), /B1 waits: P1 not run/);
    assert.ok(!e.events().slice(at).some((x) => x.do === 'batch.fail' || x.do === 'batch.land'), text(landed));
  } else assert.ok(e.events().some((x) => x.do === 'batch.land'), text(landed));
}));

test('a report on a paused board waits at its probe instead of sending the batch back, and files every found card, the one with a probe too', withEnv({}, (e) => {
  const { tool, wt, log } = pausedScene(e);
  e.ok(['add', 'a menu', '--plain', 'A menu.', '--c', '[see] the menu opens and shows its items', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  assert.equal(tool(['pause', '--words', 'the machine needs its memory']).status, 0);
  fs.rmSync(log, { force: true });
  const breaks = { card: 2, quote: 'the menu opens and shows its items' };
  const found = [
    { title: 'the menu breaks', plain: 'The menu breaks when it opens.', why: 'seen while working', kind: 'defect', difficulty: 'ordinary', breaks, probe: 'sh -c "exit 1"' },
    { title: 'the footer is wrong', plain: 'The footer shows the wrong year.', why: 'seen while working', kind: 'defect', difficulty: 'mechanical', breaks, criteria: ['[run] the footer shows the current year'] },
  ];
  const rep = tool(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, found }) });
  assert.equal(rep.status, 0, text(rep));
  assert.match(text(rep), /P2 registered with no run yet: the dev container of this checkout waits for the board's start: nothing is built; its first run, in its dev container, happens after the start/);
  assert.match(text(rep), /B1 waits: P1 not run, the dev container of this checkout waits for the board's start: nothing is built \(R\d+\); the check runs again at the next landing\. Your part is done\./);
  assert.doesNotMatch(text(rep), /back to you/);
  assert.deepEqual(e.events().filter((x) => x.do === 'batch.fail'), [], 'the batch is not sent back');
  const titles = e.events().filter((x) => x.do === 'card.add').map((x) => x.title);
  assert.ok(titles.includes('the menu breaks') && titles.includes('the footer is wrong'), titles.join(' | '));
  const p2 = e.events().find((x) => x.do === 'probe.add' && x.no === 2);
  assert.equal(p2?.run, undefined, 'the found card\'s probe has no run yet');
  assert.doesNotMatch(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', /^devcontainer /m, 'no dev container was brought up or entered while the board was paused');
}));

test('a board that turns its probes\' container off runs a probe of a checkout with a dev container on the machine: no dev container is brought up or entered for it', withEnv({}, (e) => {
  const { bin, log } = stubs(e);
  const hide = hiddenMarker(e);
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "host probes" }\n', 'dev container');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'probes.container', 'off', '--words', 'the machine runs the probes']);
  const env = e.env({ PATH: [bin, process.env.PATH].join(path.delimiter), NODE_OPTIONS: `--require ${hide}` });
  const tool = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: e.dir, encoding: 'utf8', env });
  const added = tool(['add', 'the form breaks', '--plain', 'The form breaks.', '--c', '[run] green', '--probe', 'sh -c "exit 1"', '--words', 'w']);
  assert.equal(added.status, 0, text(added));
  const runs = e.events().filter((x) => x.do === 'run' && x.check === 'probe');
  assert.equal(runs.length, 1, 'the probe ran once, at the add, on the machine');
  assert.equal(runs[0].exit, 1, 'its own exit: the fault is there');
  assert.doesNotMatch(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', /^devcontainer /m, 'no dev container was brought up or entered');
}));

// the stand-ins of a dev container whose `up` fails: Docker is not there to bring it up
function brokenStubs(e) {
  const { bin, log } = stubs(e);
  fs.writeFileSync(path.join(bin, 'devcontainer'), `#!${process.execPath}\nconst fs = require('node:fs');\nfs.appendFileSync(${JSON.stringify(log)}, ['devcontainer', ...process.argv.slice(2)].join(' ') + '\\n');\nprocess.exit(process.argv[2] === 'up' ? 1 : 0);\n`, { mode: 0o755 });
  markRunnable(path.join(bin, 'devcontainer'));
  return { bin, log };
}

// a scene with one card whose probe runs in the checkout's dev container, which cannot be brought up: the card is dispatched and its work committed
function brokenScene(e) {
  const { bin, log } = brokenStubs(e);
  const hide = hiddenMarker(e);
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'a file is missing', '--plain', 'A file is missing.', '--c', '[run] green', '--probe', 'sh -c "test -f a.txt || exit 1"', '--words', 'w']);
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "broken" }\n', 'dev container');
  const env = e.env({ PATH: [bin, process.env.PATH].join(path.delimiter), NODE_OPTIONS: `--require ${hide}` });
  const tool = (args, { cwd = e.dir } = {}) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env });
  const d = tool(['dispatch', '1']);
  const wt = text(d).match(/^B\d+ open: .* · (.+)$/m)?.[1];
  assert.ok(wt, text(d));
  commitFile(wt, 'a.txt', '1\n', '1: a');
  return { tool, wt, log };
}

test('a dev container that cannot be brought up: its probe says so in plain words and is not red, and the landing waits instead of sending the batch back', withEnv({}, (e) => {
  const { tool, wt } = brokenScene(e);
  // Windows refuses a dev-container probe before any container is brought up: there the probe shows nothing, its run logs the refusal, and nothing lands
  if (process.platform === 'win32') {
    const probed = tool(['probe', '1', 'sh -c "exit 1"']);
    assert.equal(probed.status, 1, text(probed));
    assert.match(text(probed), /the probe shows nothing \(R\d+\): it exits 125, not 1/);
    assert.doesNotMatch(text(probed), /could not be brought up/);
    tool(['report', 'B1', '--done', 'all'], { cwd: wt });
    tool(['land', 'B1']);
    assert.ok(!e.events().some((x) => x.do === 'batch.land'), 'nothing lands while the probe is refused');
    const run = e.events().filter((x) => x.do === 'run' && x.check === 'probe' && x.exit === 125).at(-1);
    assert.ok(run, 'the run of the probe ended with the refusal code');
    assert.match(e.ok(['log', `R${run.no}`]), /Dev-container probes are not supported on Windows/);
  } else {
    const probed = tool(['probe', '1', 'sh -c "exit 1"']);
    assert.equal(probed.status, 1, text(probed));
    assert.match(text(probed), /the probe shows nothing \(R\d+\): the dev container of this checkout could not be brought up: a failure of the environment, not a fault of the probe; nothing is recorded/);
    assert.doesNotMatch(text(probed), /RED/);
    const reported = text(tool(['report', 'B1', '--done', 'all'], { cwd: wt }));
    assert.match(reported, /B1 waits: P1 not run, the dev container of this checkout could not be brought up: a failure of the environment, not a fault of the probe \(R\d+\); the check runs again at the next landing\. Your part is done\./);
    assert.doesNotMatch(reported, /back to you|RED/);
    const at = e.events().length;
    const land = tool(['land', 'B1']);
    assert.match(text(land), /B1 waits: P1 not run, the dev container of this checkout could not be brought up: a failure of the environment, not a fault of the probe \(R\d+\); main was not touched; the check runs again at the next landing/);
    assert.deepEqual(e.events().slice(at).filter((x) => x.do === 'batch.fail' || x.do === 'batch.land'), [], 'nothing is sent back and nothing lands');
    const run = e.events().filter((x) => x.do === 'run' && x.check === 'probe' && x.exit === CONTAINER_DOWN).at(-1);
    assert.ok(run, 'the run of the probe ended with the environment code');
    assert.match(e.ok(['log', `R${run.no}`]), /^the dev container of this checkout could not be brought up: a failure of the environment, not a fault of the probe$/m);
  }
}));
