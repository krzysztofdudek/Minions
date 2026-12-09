import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

// scripts/test.sh makes this file in the machine's temporary folder, at the path the dev container sees too, before it runs the suite there
const MACHINE_FILE = process.env.MACHINE_TMP_FILE;

test('scripts/test.sh: the dev container sees a file of the machine\'s temporary folder, and a process started there finds it as a probe finds its board', { skip: MACHINE_FILE ? false : 'only a run of scripts/test.sh names the file' }, () => {
  assert.equal(fs.existsSync(MACHINE_FILE), true, `${MACHINE_FILE} is not in the dev container`);
  const probe = spawnSync(process.execPath, ['-e', 'process.exit(require("node:fs").existsSync(process.argv[1]) ? 0 : 1)', MACHINE_FILE], { encoding: 'utf8' });
  assert.equal(probe.status, 0, probe.stderr);
});
