import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, script, commitFile, probeScript, markRunnable, SCRIPT, askTheRealDocker } from './helpers.mjs';

askTheRealDocker();

const SKIP = process.platform === 'win32' && 'the stand-ins are sh scripts';
const FAULT = 'import fs from "node:fs";\nprocess.exit(fs.existsSync("g.txt") ? 0 : 1);\n';
const PASSES = 'process.exit(0)\n';

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

// stand-ins for devcontainer and docker, which log each call: a dev container runs here as a plain shell, and the tool sees no /.dockerenv
function stubs(e) {
  const bin = path.join(e.base, 'container-bin');
  const log = path.join(e.base, 'container-calls.log');
  const hide = path.join(e.base, 'hide-dockerenv.cjs');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'devcontainer'), '#!/bin/sh\necho "devcontainer $*" >> "$STUB_LOG"\ncase "$1" in\n  up) exit 0 ;;\n  exec) shift; [ "$1" = --workspace-folder ] && { cd "$2" || exit 1; shift 2; }; while [ "$1" = --remote-env ]; do export "$2"; shift 2; done; exec "$@" ;;\n  *) exit 2 ;;\nesac\n');
  fs.writeFileSync(path.join(bin, 'docker'), '#!/bin/sh\necho "docker $*" >> "$STUB_LOG"\nexit 0\n');
  fs.writeFileSync(path.join(bin, 'timeout'), '#!/bin/sh\nwhile [ "$1" = -k ]; do shift 2; done; shift; exec "$@"\n');
  for (const name of ['devcontainer', 'docker', 'timeout']) markRunnable(path.join(bin, name));
  fs.writeFileSync(hide, "const fs = require('node:fs');\nconst exists = fs.existsSync;\nfs.existsSync = (p) => (p === '/.dockerenv' ? false : exists(p));\n");
  return { hide, log, PATH: [bin, process.env.PATH].join(path.delimiter) };
}

// NODE_OPTIONS reaches every process the tool starts, as a batch's probe runs in a check copy by a process of its own
function tool(e, args, stub) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: e.dir, encoding: 'utf8', timeout: 120000, env: e.env({ PATH: stub.PATH, STUB_LOG: stub.log, NODE_OPTIONS: `--require "${stub.hide}"` }) });
}

function containerCalls(stub) {
  return fs.existsSync(stub.log) ? fs.readFileSync(stub.log, 'utf8').trim().split('\n').filter(Boolean) : [];
}

function probeEvents(e) {
  return e.events().filter((x) => x.do === 'probe.add');
}

function runsOf(e, probeId) {
  return e.events().filter((x) => x.do === 'run' && x.probe === probeId);
}

test('add --probe in a checkout with a dev container files the card with its probe and no run, and starts no container', { skip: SKIP }, withEnv({}, (e) => {
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "first run" }\n', 'a dev container for the checkout');
  setup(e);
  const stub = stubs(e);
  const pr = probeScript(e, 'p.mjs', FAULT);
  const r = tool(e, ['add', 'guarded', '--c', 'works', '--area', 'g', '--probe', pr, '--words', 'w'], stub);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^P1 registered with no run yet: its first run, in its dev container, happens at dispatch or with .*probe 1, and it must show the fault$/m);
  assert.deepEqual(containerCalls(stub), [], 'filing started no container and no Docker process');
  const [filed] = probeEvents(e);
  assert.equal(filed.card, e.events().find((x) => x.do === 'card.add').id);
  assert.equal(filed.run, undefined, 'the probe has no run yet');
  assert.equal(filed.cmd, pr);
  assert.equal(runsOf(e, filed.id).length, 0);
}));

test('probe <card> runs the first run of a probe filed in a dev container, in that container, and it shows the fault', { skip: SKIP }, withEnv({}, (e) => {
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "first run" }\n', 'a dev container for the checkout');
  setup(e);
  const stub = stubs(e);
  tool(e, ['add', 'guarded', '--c', 'works', '--area', 'g', '--probe', probeScript(e, 'p.mjs', FAULT), '--words', 'w'], stub);
  const r = tool(e, ['probe', '1'], stub);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^P1 guards card 1: red now \(R\d+, exit 1\)$/m);
  assert.ok(containerCalls(stub).some((c) => c.startsWith('devcontainer exec ')), 'the first run went through the dev container');
  const [filed] = probeEvents(e);
  const [run] = runsOf(e, filed.id);
  assert.equal(run.exit, 1);
  assert.equal(run.expect, 'fail');
  // once it has shown its fault, the probe is no longer waiting for a first run
  const again = tool(e, ['probe', '1'], stub);
  assert.notEqual(again.status, 0);
  assert.match(again.stdout + again.stderr, /probe needs a card and a command/);
}));

test('dispatch runs the first run of a probe filed in a dev container, in the checkout of the batch, before any work', { skip: SKIP }, withEnv({}, (e) => {
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "first run" }\n', 'a dev container for the checkout');
  setup(e);
  const stub = stubs(e);
  tool(e, ['add', 'guarded', '--c', 'works', '--area', 'g', '--probe', probeScript(e, 'p.mjs', FAULT), '--words', 'w'], stub);
  assert.deepEqual(containerCalls(stub), [], 'filing started no container');
  const r = tool(e, ['dispatch', '1'], stub);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /before any work/);
  assert.ok(containerCalls(stub).some((c) => c.startsWith('devcontainer exec ')), 'the first run went through the dev container');
  const [filed] = probeEvents(e);
  const [run] = runsOf(e, filed.id);
  assert.ok(run, 'the first run is recorded for the probe');
  assert.equal(run.exit, 1);
}));

test('a first run that passes is refused by probe <card>, and the probe stays recorded without a run of its own', { skip: SKIP }, withEnv({}, (e) => {
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "first run" }\n', 'a dev container for the checkout');
  setup(e);
  const stub = stubs(e);
  tool(e, ['add', 'guarded', '--c', 'works', '--area', 'g', '--probe', probeScript(e, 'p.mjs', PASSES), '--words', 'w'], stub);
  const r = tool(e, ['probe', '1'], stub);
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /P1 of card 1: the probe passes already: it shows nothing \(R\d+\)/);
  const [filed] = probeEvents(e);
  assert.equal(filed.run, undefined);
  const [run] = runsOf(e, filed.id);
  assert.equal(run.exit, 0);
}));

test('add --probe in a checkout with no dev container runs the probe at once, as before', { skip: SKIP }, withEnv({}, (e) => {
  setup(e);
  const stub = stubs(e);
  const r = tool(e, ['add', 'guarded', '--c', 'works', '--area', 'g', '--probe', probeScript(e, 'p.mjs', FAULT), '--words', 'w'], stub);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^P1 registered: red now \(R\d+\)$/m);
  assert.deepEqual(containerCalls(stub), [], 'no dev container is involved');
  const [filed] = probeEvents(e);
  const run = e.events().find((x) => x.do === 'run' && x.id === filed.run);
  assert.equal(run?.exit, 1, 'the probe was run at once and showed its fault');
}));

test('a check that is not a probe, in a checkout with a dev container, starts no dev container, and its command runs as before', { skip: SKIP }, withEnv({}, (e) => {
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "check" }\n', 'a dev container for the checkout');
  const board = path.join(e.base, 'board');
  const mark = path.join(e.base, 'check-ran.txt');
  const chk = script(e, 'mark.mjs', `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(mark)}, "ran\\n");\n`);
  e.ok(['init', 'the goal of the board', '--words', 'go', '--root', board, '--check', `fast=${chk}`]);
  const stub = stubs(e);
  const r = tool(e, ['run', 'fast', '--root', board], stub);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(mark, 'utf8'), 'ran\n', 'the check ran as before');
  assert.deepEqual(containerCalls(stub), [], 'the check started no dev container and no Docker process');
}));

test('the first probe in a checkout whose check ran brings its dev container up, and filing that probe starts none', { skip: SKIP }, withEnv({}, (e) => {
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "check" }\n', 'a dev container for the checkout');
  setup(e);
  const stub = stubs(e);
  const checked = tool(e, ['run', 'fast'], stub);
  assert.equal(checked.status, 0, checked.stderr);
  assert.deepEqual(containerCalls(stub), [], 'the check started no dev container');
  const added = tool(e, ['add', 'guarded', '--c', 'works', '--area', 'g', '--probe', probeScript(e, 'p.mjs', FAULT), '--words', 'w'], stub);
  assert.equal(added.status, 0, added.stderr);
  assert.match(added.stdout, /^P1 registered with no run yet: /m);
  assert.deepEqual(containerCalls(stub), [], 'filing the probe started no dev container');
  const r = tool(e, ['probe', '1'], stub);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(containerCalls(stub).includes(`devcontainer up --workspace-folder ${e.dir}`), containerCalls(stub).join('\n'));
}));
