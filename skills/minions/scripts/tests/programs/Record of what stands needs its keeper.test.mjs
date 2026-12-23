import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PATIENCE, SCRIPT, withEnv } from '../board.mjs';

const TRIAL = 'MINIONS_TEST_PRESENT';
// the tool as a person starts it: nobody hands it the module that keeps the new form
const alone = (e, args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: e.dir, env: { ...e.env({ [TRIAL]: undefined }), [TRIAL]: '1' }, encoding: 'utf8', timeout: PATIENCE });

test('the tool a person runs makes no board of the new form, whatever its environment says', withEnv({}, (e) => {
  const r = alone(e, ['init', 'ship it', '--words', 'go']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /MINIONS_TEST_PRESENT asks for a board that tries a new form of the record, which only the tests of Minions can read and write/);
  assert.ok(!fs.existsSync(path.join(e.dir, '.minions', 'record')));
  assert.ok(!fs.existsSync(path.join(e.dir, '.minions', 'events')));
}));

test('the tool a person runs reads no trial board and says so, and a program handed the keeper reads it', withEnv({ processes: true, env: { [TRIAL]: '1' } }, (e) => {
  e.board('ship it');
  const no = String(e.matter('paint the door'));
  assert.match(e.ok(['show', no]), /paint the door/);
  const r = alone(e, ['show', no]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /tries a new form of the record, which only the tests of Minions can read and write; nothing is read and nothing is written/);
}));
