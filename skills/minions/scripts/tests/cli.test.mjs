import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

test('help, version and unknown commands', withEnv({}, (e) => {
  assert.match(e.ok(['--version']), /^minions \d+\.\d+\.\d+/);
  assert.match(e.ok(["help"]), /  add "<title>"/);
  assert.match(e.ok(['help', 'dispatch']), /^minions dispatch <cards>/);
  const r = e.run(['frobnicate']);
  assert.equal(r.code, 2);
  assert.match(r.err, /^minions: unknown command frobnicate\ntry: minions help/);
}));

test('no record: the refusal lists records below', withEnv({}, (e) => {
  const r = e.run(['next']);
  assert.equal(r.code, 1);
  assert.match(r.err, /minions: no record here or above/);
  fs.mkdirSync(path.join(e.dir, 'sub'));
  e.ok(['init', 'goal of sub', '--words', 'go'], { cwd: path.join(e.dir, 'sub') });
  const r2 = e.run(['next']);
  assert.equal(r2.code, 1);
  assert.match(r2.err, /records below: sub/);
  assert.match(r2.err, /try: minions next --root sub/);
  assert.match(e.ok(['next', '--root', 'sub']), /Minions · goal of sub/);
  assert.match(e.ok(['next'], { cwd: path.join(e.dir, 'sub') }), /Minions · goal of sub/);
}));

test('refusals print try with the caller values and exit 1; missing arguments exit 2', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const r = e.run(['goal', 'a new goal']);
  assert.equal(r.code, 1);
  assert.equal(r.err, 'minions: the goal is the owner\'s: it needs his exact words\ntry: minions goal "a new goal" --words "<the owner\'s exact words>"\n');
  const r2 = e.run(['add']);
  assert.equal(r2.code, 2);
  const r3 = e.run(['show', 'B9']);
  assert.equal(r3.code, 1);
  assert.match(r3.err, /there is no batch B9/);
  const j = e.json(['next']);
  assert.ok(Array.isArray(j.lines));
}));
