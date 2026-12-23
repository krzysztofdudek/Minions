import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { withEnv, script, git, commitFile, wtOf, until, SCRIPT, PATIENCE } from '../board.mjs';
import { askLanding, takeTurn } from '../../lib/landqueue.mjs';
import { engineCtx } from '../../lib/engine.mjs';

// each run notes its start and end, waits while the file `hold` lies there, and is red with broken.txt in the tree
function board(e) {
  const log = path.join(e.base, 'checks.log');
  const hold = path.join(e.base, 'hold');
  const check = script(e, 'check.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(log)}, 'start\\n');\nwhile (fs.existsSync(${JSON.stringify(hold)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);\nfs.appendFileSync(${JSON.stringify(log)}, 'end\\n');\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n`);
  e.board('the goal', e.passing(check));
  e.ok(['set', 'wip', '6', '--words', 'four at once']);
  return { hold, checks: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []) };
}

function handBatch(e, no, file) {
  const card = e.card(`card ${no}`, '[run] it works', ['--area', `a${no}`]);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, file, `${no}\n`, `${card}: ${file}`);
  return wt;
}

const state = (e, no) => e.json(['show', `B${no}`]).state;

function start(e, args, cwd) {
  const child = spawn(process.execPath, [SCRIPT, ...args], { cwd, env: e.env() });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  return new Promise((r) => child.on('close', (code) => r({ code, out })));
}

test('Two landings in one repository never run their merge and checks at once; a landing asked for while another runs ends at once and lands next, together with the others under one check, one at a time when that is red', withEnv({}, async (e) => {
  const { hold, checks } = board(e);
  const wts = ['one.txt', 'two.txt', 'broken.txt', 'four.txt'].map((f, i) => handBatch(e, i + 1, f));
  fs.writeFileSync(hold, '');
  const first = start(e, ['report', 'B1', '--done', 'all'], wts[0]);
  await until('the first landing runs its check', () => checks().length === 1);
  for (const no of [2, 3, 4]) {
    const r = spawnSync(process.execPath, [SCRIPT, 'report', `B${no}`, '--done', 'all'], { cwd: wts[no - 1], env: e.env(), encoding: 'utf8', timeout: PATIENCE });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`^B${no} lands next: a landing runs in this repository \\(B1, pid \\d+\\) and takes B${no} when it is done\\. Your part is done; see: .*show B${no}$`, 'm'));
  }
  assert.equal(checks().length, 1);
  fs.rmSync(hold);
  const { code, out } = await first;
  assert.equal(code, 0, out);
  assert.match(out, /^B2 B3 B4 together: landing check fast RED \(R\d+\); main was not touched; they land one at a time$/m);
  assert.match(out, /^B3 back to you: landing check fast RED /m);
  assert.ok(out.indexOf('B2 B3 B4 together') < out.indexOf('B1 landed at'), 'its own answer comes last');
  assert.deepEqual([1, 2, 3, 4].map((no) => state(e, no)), ['landed', 'landed', 'back', 'landed']);
  checks().forEach((line, i) => assert.equal(line, i % 2 ? 'end' : 'start', 'two checks ran at once'));
  assert.ok(fs.existsSync(path.join(e.dir, 'two.txt')) && !fs.existsSync(path.join(e.dir, 'broken.txt')));
}));

test('a landing whose process is gone leaves nothing stuck: the next one asked for lands what waited for it too', withEnv({}, (e) => {
  const { checks } = board(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  const wts = ['one.txt', 'two.txt', 'three.txt'].map((f, i) => handBatch(e, i + 1, f));
  wts.forEach((wt, i) => e.ok(['report', `B${i + 1}`, '--done', 'all'], { cwd: wt }));
  const batches = [...engineCtx(e.dir, e.env()).board().batches.values()];
  for (const b of batches.slice(0, 2)) askLanding(e.dir, { root: e.dir, batch: b.id, by: 'console', auto: false });
  takeTurn(e.dir, {});
  const turn = path.join(path.resolve(e.dir, git(e.dir, 'rev-parse', '--git-common-dir')), 'minions-land.turn', 'owner');
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  fs.writeFileSync(turn, fs.readFileSync(turn, 'utf8').replace(/^\d+/, String(gone)));
  assert.match(e.ok(['land', 'B3']), /^B1 B2 landed together at /m);
  assert.deepEqual([1, 2, 3].map((no) => state(e, no)), ['landed', 'landed', 'landed']);
  assert.equal(checks().filter((x) => x === 'start').length, 2);
}));
