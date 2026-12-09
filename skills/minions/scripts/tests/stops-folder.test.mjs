import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './helpers.mjs';

const ENGINE_AGENTS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'engine-agents.test.mjs');

test('the stops of a test run leave nothing in the temporary folder: the test file keeps them in its own folder, and that folder goes when it ends', () => {
  const tmp = tmpDir();
  try {
    const env = { ...process.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp, SUITE_RUN: `stops-folder-${process.pid}` };
    delete env.SUITE_STOPS;
    // the runner sets NODE_TEST_CONTEXT for each test file, and a node --test under it skips every file
    delete env.NODE_TEST_CONTEXT;
    for (const k of Object.keys(env)) if (/^MINIONS_/.test(k)) delete env[k];
    const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern=each.stop.of.an.agent', ENGINE_AGENTS], { env, encoding: 'utf8', timeout: 240000 });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /^# pass [1-9]/m, `the stop test did not run: ${r.stdout}`);
    assert.deepEqual(fs.readdirSync(tmp), [], 'the test run left something in the temporary folder');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
