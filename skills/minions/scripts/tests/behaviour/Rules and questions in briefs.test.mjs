import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf, codeOf } from '../board.mjs';
import { DECIDE_STUCK, DECIDE_VERDICT, DECIDE_FINDING } from '../../lib/briefs.mjs';

const RULE = /^- D1 \(owner: "round half up"\): totals round half up$/m;
const SAID = "Decide within the owner's rules: the ones below and the general rules of the person you run for count the same. Where neither settles it, or two settle it differently, ";

test("the worker, batch reviewer and finding review briefs print the board's rules that reach them, count the person's general rules the same and say how to hand in what neither settles", withEnv({}, (e) => {
  e.board('g');
  e.ok(['decide', 'totals round half up', '--scope', 'all', '--words', 'round half up']);
  const one = e.card('totals', '[see] the total adds up', ['--class', 'critical']);
  const wt = wtOf(e.ok(['dispatch', String(one)]));
  const worker = e.ok(['brief', 'B1'], { cwd: wt });
  commitFile(wt, 'totals.txt', 'x\n', 'totals');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const opened = e.ok(['review', 'B1']);
  const reviewer = e.ok(['brief', 'V1', '--code', codeOf(opened)]);
  const finding = { title: 'the file is empty', plain: 'The file is empty.', why: 'it holds no line', blocks: true, about: one, breaks: { card: one, quote: 'the total adds up' }, done: ['[see] it holds lines'] };
  e.ok(['verdict', 'V1', '-', '--code', codeOf(opened)], { cwd: wt, input: JSON.stringify({ findings: [finding], covered: 'all' }) });
  const again = e.ok(['review', 'B1', '--finding', 'V1.1', '--why', 'it holds one']);
  const judged = e.ok(['brief', 'V2', '--code', codeOf(again)]);
  for (const [brief, line, way] of [[worker, DECIDE_STUCK, 'report the card stuck with the question, and go on with the rest of the batch.'], [reviewer, DECIDE_VERDICT, 'put the question into your verdict as a finding with "blocks": false and "beyond": true, and judge the rest.'], [judged, DECIDE_FINDING, 'say "stands" and put the question into "because".']]) {
    assert.equal(line, SAID + way);
    assert.ok(brief.split('\n').includes(line), way);
    assert.match(brief, RULE);
    assert.ok(brief.indexOf(line) < brief.indexOf('totals round half up'), 'the rules it speaks of stand below it');
    assert.doesNotMatch(brief, /A doubt is yours|by the reading that keeps what exists|this brief decides/);
  }
}));
