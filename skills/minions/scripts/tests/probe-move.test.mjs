import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, probeScript } from './helpers.mjs';

const count = (e, what) => e.events().filter((x) => x.do === what).length;
const probeLine = (e, label) => e.ok(['list', 'probes']).split('\n').find((l) => l.startsWith(`${label} `));

// card 1 carries probe P1: a script that exits 1 while its fault is there
function guarded(e) {
  e.ok(['init', 'keep the screens honest', '--words', 'keep the screens honest']);
  const fail = probeScript(e, 'fail1.mjs', 'process.exit(1)\n');
  e.ok(['add', '--plain', 'The owner would lose time.', 'with probe 1', '--kind', 'defect', '--probe', fail]);
}

function place(e, rel, text) {
  const file = path.join(e.dir, '.minions', 'probes', ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

test('a probe whose script moved below the probes folder is pointed at the new file when it holds the same text: the probe keeps its number and its card, and the record holds a move, not a retirement', withEnv({}, (e) => {
  guarded(e);
  const from = path.join(e.dir, '.minions', 'probes', 't', 'fail1.mjs');
  const to = place(e, 'checks/fail1.mjs', fs.readFileSync(from, 'utf8'));
  fs.rmSync(from);
  assert.match(e.ok(['probe', 'move', 'P1', 'checks/fail1.mjs']), /^P1 moved to \{probes\}\/checks\/fail1\.mjs: it still guards card 1, with the same text$/m);
  assert.ok(fs.existsSync(to));
  const [move] = e.events().filter((x) => x.do === 'probe.move');
  assert.equal(move.from, 't/fail1.mjs');
  assert.equal(move.to, 'checks/fail1.mjs');
  assert.equal(move.cmd, 'node {probes}/checks/fail1.mjs');
  assert.equal(count(e, 'probe.retire'), 0);
  assert.match(probeLine(e, 'P1'), /node \{probes\}\/checks\/fail1\.mjs$/);
  assert.doesNotMatch(probeLine(e, 'P1'), /retired/);
  assert.match(e.ok(['show', '1']), /probe P1: `node \{probes\}\/checks\/fail1\.mjs`/);
}));

test('a move to a file whose text differs from the recorded one is refused, retirement is named as the way, and nothing is recorded', withEnv({}, (e) => {
  guarded(e);
  place(e, 'checks/fail1.mjs', 'process.exit(0)\n');
  const r = e.run(['probe', 'move', 'P1', 'checks/fail1.mjs']);
  assert.equal(r.code, 1);
  assert.match(r.all, /the file at \{probes\}\/checks\/fail1\.mjs holds other text than P1 was recorded with/);
  assert.match(r.all, /probe retire P1 --words/);
  assert.equal(count(e, 'probe.move'), 0);
  assert.match(probeLine(e, 'P1'), /node \{probes\}\/t\/fail1\.mjs$/);
}));

test('a move is refused without a new path, for a file that is not there, for a path outside the probes folder, for the path the probe names already, and for a probe that names two files; nothing is recorded', withEnv({}, (e) => {
  guarded(e);
  place(e, 't/helper.mjs', 'export const unused = true;\n');
  place(e, 't/two.mjs', "import './helper.mjs';\nprocess.exit(1);\n");
  e.ok(['probe', '1', 'node {probes}/t/two.mjs']);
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
  assert.equal(count(e, 'probe.move'), 0);
}));

test('a probe whose command names its script through the home folder is moved like one that names it in full: the new path replaces the home name, and nothing is refused', withEnv({}, (e) => {
  guarded(e);
  const home = e.base;
  const rel = path.relative(home, path.join(e.dir, '.minions', 'probes')).split(path.sep).join('/');
  place(e, 't/fail2.mjs', 'process.exit(1);\n');
  e.ok(['probe', '1', 'node {probes}/t/fail2.mjs']);
  // the record as an older run left it: P2 names its script through the home folder and recorded no file
  const dir = path.join(e.dir, '.minions', 'events');
  for (const f of fs.readdirSync(dir)) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => {
      const x = JSON.parse(l);
      if (x.do === 'probe.add' && x.no === 2) Object.assign(x, { cmd: `node $HOME/${rel}/t/fail2.mjs`, files: [] });
      return JSON.stringify(x);
    });
    fs.writeFileSync(path.join(dir, f), `${lines.join('\n')}\n`);
  }
  const from = path.join(e.dir, '.minions', 'probes', 't', 'fail2.mjs');
  place(e, 'checks/fail2.mjs', fs.readFileSync(from, 'utf8'));
  // the tool reads the home folder the system way: from USERPROFILE on Windows, from HOME elsewhere, so both name the test's home
  const moved = e.run(['probe', 'move', 'P2', 'checks/fail2.mjs'], { env: { HOME: home, USERPROFILE: home } });
  assert.equal(moved.code, 0, moved.all);
  assert.match(moved.all, /P2 moved to \{probes\}\/checks\/fail2\.mjs/);
  assert.match(probeLine(e, 'P2'), /node \{probes\}\/checks\/fail2\.mjs$/);
}));
