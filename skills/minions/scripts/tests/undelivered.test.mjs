import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, probeScript, codeOf } from './helpers.mjs';

const PLAIN = 'Invoices would show the tax, so a customer sees what he pays.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a command lists the agreed requirements no done card delivers', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--words', 'y in 2.2.0']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--tag', 'feature:x', '--words', 'agreed']);
  e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', '1', '--words', 'agreed']);
  e.ok(['add', 'the tax line on screen', '--from', '2', '--c', '[see] shown', '--words', 'w']);
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--tag', 'feature:y', '--words', 'agreed']);
  e.ok(['add', 'a proposed requirement', '--kind', 'requirement', '--tag', 'feature:y', '--plain', PLAIN]);
  e.ok(['add', 'a delivered requirement', '--kind', 'requirement', '--tag', 'feature:y', '--words', 'agreed']);
  e.ok(['add', 'a card of it', '--from', '6', '--done', '--note', 'shipped', '--words', 'w']);
  e.ok(['cut', '6', '--finished', '--note', 'nothing more']);
  e.ok(['tick', '6', '--words', 'delivered']);
  e.ok(['add', 'a pruned requirement', '--kind', 'requirement', '--tag', 'feature:y', '--words', 'agreed']);
  e.ok(['prune', '8', 'all of it', '--why', 'not sold', '--words', 'tnij']);
  e.ok(['add', 'a card of no requirement', '--c', '[see] shown', '--words', 'w']);
  assert.equal(e.json(['show', '6']).stage, 'delivered', e.ok(['show', '6']));

  const out = e.ok(['requirements', '--undelivered']);
  assert.equal(out.split('\n').slice(0, 4).join('\n'), [
    'agreed and not delivered: 3 requirements',
    '1 · invoices show the tax · under tag feature:x · 1 card cut, 0 done, cutting not finished: 2 (agreed)',
    '2 · the tax per line · under requirement 1 (invoices show the tax) · 1 card cut, 0 done, cutting not finished: 3 (ready)',
    '4 · credit notes · under tag feature:y · no card cut from it yet',
  ].join('\n'), 'proposed, delivered and pruned requirements are not listed, nor a card that is its own requirement');
  assert.match(out, /the session proposes the cards for what is missing/);
  assert.deepEqual(e.json(['requirements', '--undelivered']).undelivered.map((r) => r.card), [1, 2, 4]);
  assert.deepEqual(e.json(['requirements', '--undelivered', 'feature:y']).undelivered.map((r) => r.card), [4]);
  assert.deepEqual(e.json(['requirements', '--undelivered', '1']).undelivered.map((r) => [r.card, r.cut]), [[1, [{ card: 2, column: 'agreed' }]], [2, [{ card: 3, column: 'ready' }]]]);
  e.ok(['add', 'credit note screen', '--from', '4', '--done', '--note', 'shipped', '--words', 'w']);
  e.ok(['cut', '4', '--finished', '--note', 'nothing more']);
  e.ok(['tick', '4', '--words', 'delivered']);
  assert.equal(e.ok(['requirements', '--undelivered', 'feature:y']), 'every agreed requirement under tag feature:y is delivered\n');
}));

test('the reviewer\'s brief holds exactly the requirements and criteria of the batch\'s cards, the prunings in reach and what the tool already guards', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e "process.exit(0)"']);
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
  e.ok(['prune', '1', 'rounding the tax per line', '--why', 'the client rounds once per invoice', '--words', 'raz na fakturę']);
  e.ok(['prune', 'tag:feature:y', 'credit notes in another currency', '--why', 'one currency is sold', '--words', 'jedna waluta']);

  const wt = wtOf(e.ok(['dispatch', '3', '6']));
  commitFile(wt, 'card-3.txt', 'x\n', '3: work');
  e.ok(['report', 'B2', '--done', 'all', '--note', 'card-3.txt'], { cwd: wt });
  const d = e.ok(['review', '--debt']);
  const brief = e.ok(['brief', d.match(/^(V\d+) open/m)[1]]);
  const lines = brief.split('\n');
  const at = lines.indexOf('## What you check');
  assert.ok(at >= 0, brief);
  const end = lines.findIndex((l, i) => i > at && l.startsWith('## '));
  const shown = lines.slice(at + 1, end).filter(Boolean);
  assert.match(shown[0], /^This list is finite: the requirements below, the criteria of the cards in scope above, the prunings under Pruned in reach of your cards, and what the tool already guards\. Nothing outside it is yours to enforce/);
  assert.deepEqual(shown.slice(1, 7), [
    'Requirements the cards deliver:',
    '- 2 · the tax per line   [agreed] · cards here: 3',
    '   1. [see] each line shows its rate',
    '- 1 · invoices show the tax   [agreed] · cards here: 3',
    '   1. [owner] every invoice shows its tax',
    '- card 6 came from no requirement: it is its own, and its criteria above are its boundary',
  ], 'the requirements of the cards in scope, nearest first, and not requirement 4 of a card outside it');
  assert.equal(shown[7], 'What the tool already guards, not yours to check again:');
  assert.match(shown[8], /^- the landing check fast runs on every landing; what ran is under What the tool saw$/);
  assert.match(shown[9], /^- 1 standing probe run on the target, 1 of them on cards under these requirements:$/);
  assert.equal(shown[10], `   P1 (card 7): \`${guard}\``);
  assert.equal(shown.length, 11, shown.join('\n'));
  assert.doesNotMatch(brief, /credit note/, 'nothing of a branch no card in scope stands on');
  assert.match(brief, /^- X1 on requirement 1 \(invoices show the tax\): rounding the tax per line is out · why: the client rounds once per invoice$/m);
  assert.match(brief, /^3\. Hunt for what the proof does not show, inside what you check: the requirements and criteria of the cards in scope, the prunings in reach and what the tool already guards\./m);
}));
