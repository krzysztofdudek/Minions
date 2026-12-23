import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, probeScript, commitFile, wtOf } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';

function landedWithProbe(e) {
  e.board('the goal', e.passing(script(e, 'ok.mjs', 'process.exit(0)\n')));
  const card = String(e.card('about page', '[run] green', ['--words', 'add an about page']));
  e.ok(['probe', card, probeScript(e, 'about.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('about.txt') ? 0 : 1);\n")]);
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
