import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, probeScript } from './helpers.mjs';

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
