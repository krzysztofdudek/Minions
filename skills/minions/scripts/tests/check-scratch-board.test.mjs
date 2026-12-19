import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, SCRIPT } from './helpers.mjs';

test('a check that builds a board of its own writes into that board and not into the one that runs it', withEnv({}, async (e) => {
  const scratch = path.join(e.base, 'scratch');
  const bare = path.join(e.base, 'bare');
  for (const d of [scratch, bare]) fs.mkdirSync(d);
  const build = script(e, 'build.mjs', `import { execFileSync } from 'node:child_process';
const m = (cwd, ...args) => execFileSync(process.execPath, [${JSON.stringify(SCRIPT)}, ...args], { cwd, encoding: 'utf8' });
m(${JSON.stringify(scratch)}, 'init', 'scratch goal', '--words', 'go');
m(${JSON.stringify(scratch)}, 'add', 'scratch card', '--for', 'owner', '--plain', 'Something goes wrong for you.', '--why', 'a check');
m(${JSON.stringify(bare)}, 'add', 'from a folder with no board', '--for', 'owner', '--plain', 'Something goes wrong for you.', '--why', 'a check');
`);
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['run', 'build', '--cmd', build]);
  const record = (dir) => fs.readdirSync(path.join(dir, '.minions', 'events')).map((n) => fs.readFileSync(path.join(dir, '.minions', 'events', n), 'utf8')).join('');
  const owner = record(e.dir);
  assert.ok(!owner.includes('scratch card'), owner);
  assert.ok(record(scratch).includes('scratch card'));
  assert.ok(owner.includes('from a folder with no board'), 'a folder with no board still reaches the board that runs the check');
}));
