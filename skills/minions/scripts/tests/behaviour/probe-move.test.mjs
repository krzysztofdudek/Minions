import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, probeScript } from '../board.mjs';

const listed = (e, label) => e.json(['list', 'probes']).probes.find((p) => p.label === label);
const commands = (e) => e.json(['list', 'probes']).probes.map((p) => p.cmd);
const probeLine = (e, label) => e.ok(['list', 'probes']).split('\n').find((l) => l.startsWith(`${label} `));

// the card carries probe P1: a script that exits 1 while its fault is there
function guarded(e) {
  e.board('keep the screens honest', ['--words', 'keep the screens honest']);
  const fail = probeScript(e, 'fail1.mjs', 'process.exit(1)\n');
  const leaf = e.leaf('with probe 1');
  return Number(e.ok(['add', '--under', `${leaf}.1`, '--kind', 'defect', '--probe', fail]).match(/^(\d+) /m)[1]);
}

function place(e, rel, text) {
  const file = path.join(e.dir, '.minions', 'probes', ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

test('a probe whose script moved below the probes folder is pointed at the new file when it holds the same text: the probe keeps its number and its card, and the record holds a move, not a retirement', withEnv({}, (e) => {
  const no = guarded(e);
  assert.match(probeLine(e, 'P1'), /node \{probes\}\/t\/fail1\.mjs$/);
  const from = path.join(e.dir, '.minions', 'probes', 't', 'fail1.mjs');
  const to = place(e, 'checks/fail1.mjs', fs.readFileSync(from, 'utf8'));
  fs.rmSync(from);
  assert.match(e.ok(['probe', 'move', 'P1', 'checks/fail1.mjs']), new RegExp(`^P1 moved to \\{probes\\}/checks/fail1\\.mjs: it still guards card ${no}, with the same text$`, 'm'));
  assert.ok(fs.existsSync(to));
  assert.equal(listed(e, 'P1').cmd, 'node {probes}/checks/fail1.mjs');
  assert.equal(listed(e, 'P1').retired, false);
  assert.equal(commands(e).length, 1, 'a move keeps the probe and adds none');
  assert.match(probeLine(e, 'P1'), /node \{probes\}\/checks\/fail1\.mjs$/);
  assert.doesNotMatch(probeLine(e, 'P1'), /retired/);
  assert.match(e.ok(['show', String(no)]), /probe P1: `node \{probes\}\/checks\/fail1\.mjs`/);
}));

test('a move to a file whose text differs from the recorded one is refused, retirement is named as the way, and nothing is recorded', withEnv({}, (e) => {
  guarded(e);
  place(e, 'checks/fail1.mjs', 'process.exit(0)\n');
  let r;
  assert.equal(e.wrote(() => { r = e.run(['probe', 'move', 'P1', 'checks/fail1.mjs']); }), false);
  assert.equal(r.code, 1);
  assert.match(r.all, /the file at \{probes\}\/checks\/fail1\.mjs holds other text than P1 was recorded with/);
  assert.match(r.all, /probe retire P1 --why/);
  assert.match(probeLine(e, 'P1'), /node \{probes\}\/t\/fail1\.mjs$/);
}));

test('a move is refused without a new path, for a file that is not there, for a path outside the probes folder, for the path the probe names already, and for a probe that names two files; nothing is recorded', withEnv({}, (e) => {
  const no = guarded(e);
  place(e, 't/helper.mjs', 'export const unused = true;\n');
  place(e, 't/two.mjs', "import './helper.mjs';\nprocess.exit(1);\n");
  e.ok(['probe', String(no), 'node {probes}/t/two.mjs']);
  const before = commands(e);
  const usage = e.run(['probe', 'move', 'P1']);
  assert.equal(usage.code, 2);
  assert.match(usage.all, /probe move needs a probe and the new path of its script/);
  for (const [args, said] of [
    [['probe', 'move', 'P1', 'checks/missing.mjs'], /there is no file at \{probes\}\/checks\/missing\.mjs/],
    [['probe', 'move', 'P1', '../outside.mjs'], /is no path below the board's probes folder/],
    [['probe', 'move', 'P1', '{probes}/t/fail1.mjs'], /P1 names \{probes\}\/t\/fail1\.mjs already/],
    [['probe', 'move', 'P2', 'checks/two.mjs'], /P2 names 2 files of the board's folder/],
  ]) {
    const r = e.run(args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.all, said, args.join(' '));
  }
  assert.deepEqual(commands(e), before);
}));
