import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, script, OTHERS_ENV, SCRIPT } from '../board.mjs';

const words = ['--words', 'yes'];
const open = (e) => e.json(['list', 'cards']).cards.filter((c) => c.kind === 'defect' && c.column !== 'dropped').map((c) => c.title);

test('a run on the target that began before a defect was closed files nothing for its result, and files another result it failed', withEnv({}, (e) => {
  const said = path.join(e.base, 'said.txt');
  e.board('a shop', ['--check', 'fast=exit 1']);
  e.ok(['set', 'checks.fast.outcomes', 'command cat cases.txt', ...words]);
  commitFile(e.dir, 'cases.txt', 'failed menu\n', 'the menu breaks');
  const pages = e.leaf('the pages open', ['[run] the menu opens', '[run] the till opens']);
  e.run(['probe', String(pages), '--test', 'menu', '--check', 'fast', '--criterion', '1']);
  e.run(['probe', String(pages), '--test', 'till', '--check', 'fast', '--criterion', '2']);
  e.run(['run', 'fast']);
  const [first] = e.json(['list', 'cards']).cards.filter((c) => c.kind === 'defect');
  assert.match(first.title, /"menu" fails/);
  commitFile(e.dir, 'cases.txt', 'failed menu\nfailed till\n', 'the till breaks too');
  // while the check runs, somebody else closes the defect
  const held = script(e, 'held.mjs', `import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const args = ${JSON.stringify([SCRIPT, '--root', e.dir, 'drop', String(first.no), '--why', 'mended by hand', ...words])};
fs.writeFileSync(${JSON.stringify(said)}, spawnSync(process.execPath, args, { encoding: 'utf8', env: ${OTHERS_ENV} }).stdout);
process.exitCode = 1;
`);
  e.ok(['set', 'checks.fast.cmd', held, ...words]);
  e.run(['run', 'fast']);
  assert.match(fs.readFileSync(said, 'utf8'), new RegExp(`${first.no} .*dropped`));
  assert.equal(open(e).length, 1);
  assert.match(open(e)[0], /"till" fails/);
}));
