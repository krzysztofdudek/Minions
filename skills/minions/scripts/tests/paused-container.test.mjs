import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, script, commitFile, markRunnable, SCRIPT } from './helpers.mjs';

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

test('a paused board starts no dev container: add --probe, probe, edit --probe and a check each say the container waits for the start, and nothing is built; after the start the container is used again', withEnv({}, (e) => {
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
  assert.match(text(checked), /the dev container of this checkout waits for the board's start: nothing is built/);

  assert.equal(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', '', 'no container command and no Docker command ran');

  assert.equal(tool(['start', '--words', 'go on']).status, 0);
  const menu = tool(['add', 'the menu breaks', '--plain', 'The menu breaks.', '--c', '[run] green', '--probe', 'sh -c "exit 1"', '--words', 'w']);
  assert.equal(menu.status, 0, text(menu));
  assert.equal(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', '', 'filing the card starts no container');
  tool(['probe', '2']);
  assert.match(fs.readFileSync(log, 'utf8'), /^devcontainer up --workspace-folder /m, 'once the board starts, the first run of its probe brings the dev container up again');
}));
