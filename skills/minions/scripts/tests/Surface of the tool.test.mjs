import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEnv } from './helpers.mjs';
import { COMMANDS } from '../lib/commands.mjs';
import { FIXED } from '../lib/config.mjs';

const PRINTER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'scripts', 'Print the surface.mjs');

function printed() {
  const r = spawnSync(process.execPath, [PRINTER], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.split('\n').filter(Boolean);
}

const surfaceEntries = (o) => o.branches.flatMap((b) => b.entries).filter((x) => x.kind === 'surface').map((x) => x.text);

test('the surface lists every command, flag, setting and page route of the tool, and outside shows each one no agreed requirement names', withEnv({}, (e) => {
  const items = printed();
  assert.equal(new Set(items).size, items.length, 'each item once');
  for (const name of Object.keys(COMMANDS)) assert.ok(items.includes(`minions ${name}`), `the command ${name}`);
  for (const key of Object.keys(FIXED)) assert.ok(items.includes(`minions set ${key}`), `the setting ${key}`);
  for (const item of ['minions --root', 'minions --words', 'minions dispatch --here', 'minions outside --repo', 'minions set checks.<name>.cmd', 'minions set models.reviewer.critical', 'minions set runner.worker.timeout', 'page /', 'page /state', 'page /act', 'page /log/…', 'page /fonts/…', 'hub /b/…', 'hub /events']) assert.ok(items.includes(item), item);

  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'surface.cmd', `node "${PRINTER}"`, '--words', 'w']);
  const left = [...items.filter((i) => i === 'minions run' || i.startsWith('minions run --')), 'minions set pr.visit', 'page /'];
  assert.ok(left.length > 3 && items.includes('minions runner') && items.includes('minions runs') && items.includes('minions set pr.visit.max'));
  const doc = path.join(e.base, 'tool.md');
  fs.writeFileSync(doc, `${items.filter((i) => !left.includes(i)).map((i) => `- ${i}`).join('\n')}\n`);
  e.ok(['add', 'the tool', '--kind', 'requirement', '--plain', 'What the tool offers.', '--doc', doc, '--words', 'agreed']);
  let o = e.json(['outside']);
  assert.deepEqual(surfaceEntries(o).sort(), [...left].sort(), 'minions runner, minions set pr.visit.max and page /state do not name what is left out');
  assert.equal(o.totals.surface, left.length);

  e.ok(['add', 'running a check', '--kind', 'requirement', '--plain', 'One check runs with minions run (minions run --cmd, minions run --test, minions run --detach, minions run --not-covered), the setting minions set pr.visit says how often a pull request is looked at, and page / shows the board.', '--words', 'agreed']);
  o = e.json(['outside']);
  assert.deepEqual(surfaceEntries(o), []);
  assert.equal(o.totals.surface, 0);
}));
