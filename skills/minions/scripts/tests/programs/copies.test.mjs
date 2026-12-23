import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, SCRIPT } from '../board.mjs';
import { engineLoop } from '../../lib/engine.mjs';
import { engineTool } from '../../lib/batches.mjs';
import { toolCommand } from '../../lib/copies.mjs';
import { Refusal } from '../../lib/util.mjs';

const SCRIPTS = path.dirname(SCRIPT);

function copyTool(e, name, { change = false } = {}) {
  const dir = path.join(e.base, name, 'skills', 'minions', 'scripts');
  fs.cpSync(SCRIPTS, dir, { recursive: true, filter: (f) => !f.startsWith(path.join(SCRIPTS, 'tests')) });
  if (change) fs.appendFileSync(path.join(dir, 'lib', 'util.mjs'), '\nexport const ANOTHER_BUILD = 1;\n');
  return path.join(dir, 'minions.mjs');
}

function runFrom(e, script, args) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: e.dir, env: e.env(), encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const shown = (f) => f.split(path.sep).join('/');
const READS = (e) => [['show', '1'], ['next'], ['brief', 'B1'], ['health'], ['owner'], ['release', '0.3.0', '--date', '2026-12-07']];

async function withEngine(e, fn) {
  const ac = new AbortController();
  const loop = engineLoop(e.dir, { signal: ac.signal, log: () => {}, via: 'test' });
  try {
    return await fn();
  } finally {
    ac.abort();
    await loop;
  }
}

test('while an engine runs, a write from a copy of minions whose code differs is refused with the engine\'s tool, also at the same version; a copy of the same code and every read pass', withEnv({}, async (e) => {
  e.board('the goal');
  const one = e.matter('one', ['--c', 'works', '--words', 'w']);
  e.ok(['dispatch', String(one)]);
  const other = copyTool(e, 'other build', { change: true });
  const same = copyTool(e, 'same build');
  await withEngine(e, async () => {
    assert.equal(runFrom(e, other, ['--version']).out, runFrom(e, SCRIPT, ['--version']).out);
    let r;
    const wrote = e.wrote(() => { r = runFrom(e, other, ['add', 'two', '--result', 'record', '--c', 'works', '--words', 'w']); });
    assert.equal(r.code, 1);
    assert.equal(wrote, false);
    assert.equal(r.err, `minions: an engine runs this board from another copy of minions (${shown(SCRIPT)}), whose code differs from this one (${shown(other)}): nothing is recorded\ntry: ${toolCommand(SCRIPT)} add two --result record --c works --words w\n`);
    const fromSame = runFrom(e, same, ['add', 'three', '--result', 'record', '--c', 'works', '--words', 'w']);
    assert.equal(fromSame.code, 0, fromSame.err);
    assert.equal(fromSame.err, '');
    for (const args of READS(e)) {
      const read = runFrom(e, other, args);
      assert.equal(read.code, 0, `${args.join(' ')}: ${read.err}`);
      assert.doesNotMatch(read.err, /copy of minions|warning/, args.join(' '));
    }
    const written = runFrom(e, other, ['release', '0.3.0', '--date', '2026-12-07', '--write', '--words', 'w']);
    assert.equal(written.code, 1);
    assert.match(written.err, /^minions: an engine runs this board from another copy of minions/);
  });
  assert.deepEqual(e.json(['list', 'cards']).cards.map((c) => c.title).sort(), ['one', 'three']);
}));

test('while an engine runs, a release preview without --write passes from a copy whose code differs; release --write is refused like any write', withEnv({}, async (e) => {
  e.board('the goal');
  const one = e.matter('one', ['--c', 'works', '--words', 'w']);
  e.ok(['dispatch', String(one)]);
  const other = copyTool(e, 'other build', { change: true });
  await withEngine(e, async () => {
    let preview;
    assert.equal(e.wrote(() => { preview = runFrom(e, other, ['release', '0.4.0', '--json']); }), false);
    assert.doesNotMatch(preview.err, /copy of minions/, preview.err);
    let write;
    assert.equal(e.wrote(() => { write = runFrom(e, other, ['release', '0.4.0', '--write', '--words', 'w']); }), false);
    assert.match(write.err, /an engine runs this board from another copy of minions/);
  });
}));

test('with no engine running, a write from a copy whose code differs from the last writer\'s is recorded with one warning naming both copies; reads say nothing', withEnv({}, (e) => {
  e.board('the goal');
  const one = e.matter('one', ['--c', 'works', '--words', 'w']);
  e.ok(['dispatch', String(one)]);
  const other = copyTool(e, 'other build', { change: true });
  for (const args of READS(e)) {
    const read = runFrom(e, other, args);
    assert.equal(read.code, 0, `${args.join(' ')}: ${read.err}`);
    assert.doesNotMatch(read.err, /copy of minions|warning/, args.join(' '));
  }
  const r = runFrom(e, other, ['add', 'two', '--result', 'record', '--c', 'works', '--words', 'w']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, `minions: warning: this copy of minions (${shown(other)}) runs other code than the copy that last wrote to this record (${shown(SCRIPT)})\n`);
  assert.ok(e.json(['list', 'cards']).cards.some((c) => c.title === 'two'));
  assert.equal(runFrom(e, other, ['add', 'three', '--result', 'record', '--c', 'works', '--words', 'w']).err, '');
}));

test('a prompt names a tool whose path holds a space in single quotes, which a shell runs as it stands; a path with a single quote is refused', { skip: process.platform === 'win32' }, withEnv({}, (e) => {
  const spaced = copyTool(e, 'Jan Kowalski');
  const tool = engineTool(spaced);
  assert.equal(tool, `node '${shown(spaced)}'`);
  const r = spawnSync('sh', ['-c', `${tool} --version`], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^minions \d/);
  assert.throws(() => engineTool(path.join(e.base, "O'Brien", 'minions.mjs')), (err) => err instanceof Refusal && /single quote/.test(err.message));
}));
