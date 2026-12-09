import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

function landedWithProbe(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'about page', '--c', '[run] green', '--words', 'add an about page']);
  const file = path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "import fs from 'node:fs';\nprocess.exit(fs.existsSync('about.txt') ? 0 : 1);\n");
  e.ok(['probe', '1', 'node {probes}/p/about.mjs']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'about.txt', 'about\n', '1: about page');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
}

test('whether a card and its probes are green is found without going through every recorded check run', withEnv({}, (e) => {
  landedWithProbe(e);
  const b = fold(e.events());
  b.runs.values = () => { throw new Error('every recorded check run was gone through'); };
  const card = b.cardOf(1);
  const st = b.cardStatus(card);
  assert.equal(st.satisfied, true);
  assert.deepEqual(st.items.map((x) => [x.type, x.ok]), [['criterion', true], ['probe', true]]);
  assert.equal(b.column(card), 'done');
}));
