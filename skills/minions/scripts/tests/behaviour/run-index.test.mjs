import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';

function landedWithProbe(e) {
  e.board('the goal', e.passing(script(e, 'ok.mjs', 'process.exit(0)\n')));
  const card = String(e.card('about page', '[run] green', ['--words', 'add an about page']));
  const file = path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "import fs from 'node:fs';\nprocess.exit(fs.existsSync('about.txt') ? 0 : 1);\n");
  e.ok(['probe', card, 'node {probes}/p/about.mjs']);
  const wt = wtOf(e.ok(['dispatch', card]));
  commitFile(wt, 'about.txt', 'about\n', 'about page');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  return Number(card);
}

test('whether a card and its probes are green is found without going through every recorded check run', withEnv({}, (e) => {
  const no = landedWithProbe(e);
  const b = engineCtx(e.dir, e.env()).board();
  b.runs.values = () => { throw new Error('every recorded check run was gone through'); };
  const card = b.cardOf(no);
  const st = b.cardStatus(card);
  assert.equal(st.satisfied, true);
  assert.deepEqual(st.items.map((x) => [x.type, x.ok]), [['criterion', true], ['probe', true]]);
  assert.equal(b.column(card), 'done');
}));
