import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, probeScript, codeOf } from './helpers.mjs';

const PLAIN = 'Invoices would show the tax, so a customer sees what he pays.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
// each board here is taken out of tracing, so a card with no agreed requirement behind it is accepted as before

test('the reviewer\'s brief holds exactly the requirements and criteria of the batch\'s cards, the prunings in reach and what the tool already guards, where the probe of a done card guards nothing', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e "process.exit(0)"']);
  e.ok(['trace', 'out', '--words', 'this board traces nothing']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--words', 'y in 2.2.0']);
  e.ok(['set', 'engine.tags', 'release:2.2.0', '--words', 'on']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--tag', 'feature:x', '--c', '[owner] every invoice shows its tax', '--words', 'agreed']);
  e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', '1', '--c', '[see] each line shows its rate', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '2', '--c', '[see] the tax line is shown', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--tag', 'feature:y', '--c', '[owner] a credit note cancels', '--words', 'agreed']);
  e.ok(['add', 'a credit note screen', '--from', '4', '--c', '[see] shown', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'a loose card', '--c', '[see] it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'a guarded card', '--from', '2', '--c', '[run] it holds', '--area', 'g', '--words', 'w']);
  const guard = probeScript(e, 'guard.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('guard.txt') ? 0 : 1);\n");
  e.ok(['probe', '7', guard]);
  const first = wtOf(e.ok(['dispatch', '7']));
  commitFile(first, 'guard.txt', 'x\n', '7: guard');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'guard.txt'], { cwd: first });
  assert.equal(e.json(['show', '7']).column, 'done', e.ok(['show', '7']));
  const earlier = e.ok(['review', '--debt']);
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'V1.json'), JSON.stringify({ covered: 'all', not_covered: 'none', findings: [] }));
  e.ok(['verdict', 'V1', '--code', codeOf(earlier)]);
  const wt = wtOf(e.ok(['dispatch', '3', '6']));
  e.ok(['prune', '1', 'rounding the tax per line', '--why', 'the client rounds once per invoice', '--words', 'raz na fakturę']);
  e.ok(['prune', 'tag:feature:y', 'credit notes in another currency', '--why', 'one currency is sold', '--words', 'jedna waluta']);

  commitFile(wt, 'card-3.txt', 'x\n', '3: work');
  e.ok(['report', 'B2', '--done', 'all', '--note', 'card-3.txt'], { cwd: wt });
  const d = e.ok(['review', '--debt']);
  const brief = e.ok(['brief', d.match(/^(V\d+) open/m)[1]]);
  const lines = brief.split('\n');
  const at = lines.indexOf('## What you check');
  assert.ok(at >= 0, brief);
  const end = lines.findIndex((l, i) => i > at && l.startsWith('## '));
  const shown = lines.slice(at + 1, end).filter(Boolean);
  assert.deepEqual(shown, [
    'Only this, and the prunings in reach:',
    '- card 6: names no requirement, its criteria above',
    '- requirement 2 · the tax per line   [agreed] · cards here: 3',
    '   1. [see] each line shows its rate',
    '- requirement 1 · invoices show the tax   [agreed] · cards here: 3',
    '   1. [owner] every invoice shows its tax',
    'Guarded already, not yours to check again: the check fast on every landing',
  ], 'the requirements of the cards in scope, nearest first, and not requirement 4 of a card outside it');
  assert.doesNotMatch(brief, /credit note/, 'nothing of a branch no card in scope stands on');
  assert.match(brief, /^- X1 on requirement 1 \(invoices show the tax\): rounding the tax per line is out, the rest of the branch stays at work · why: the client rounds once per invoice$/m);
  assert.match(brief, /^3\. Hunt for what the proof does not show, inside What you check\./m);
}));
