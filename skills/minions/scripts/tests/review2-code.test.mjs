import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, wtOf } from './helpers.mjs';

function criticalReported(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'payment form', '--c', '[run] green', '--class', 'critical', '--words', 'build the payment form']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'pay.txt', 'pay\n', '1: payment form');
  return wt;
}

test('the worker of a critical batch cannot open the review of its own batch and approve it with the code it is shown', withEnv({}, (e) => {
  const wt = criticalReported(e);
  const rep = e.ok(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  assert.match(rep, /waits for a review\. Your part is done\./);
  const opened = e.run(['review', 'B1'], { cwd: wt });
  const code = codeOf(opened.out);
  if (opened.code === 0 && code) {
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'everything' }));
    e.run(['verdict', 'V1', '--code', code], { cwd: wt });
  }
  assert.ok(!e.events().some((x) => x.do === 'batch.land'), `the worker approved and landed its own critical batch:\n${opened.all}`);
}));

test('the worker of a landed batch cannot open a debt review over its own work and clear the debt with the code it is shown', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--mode', 'balanced', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'settings page', '--c', '[run] green', '--c', '[see] reads well', '--words', 'build the settings page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'settings.txt', 'settings\n', '1: settings');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  assert.equal(e.json(['show', '1']).column, 'checking');
  const opened = e.run(['review', '--debt'], { env: { MINIONS_BY: 'w1' } });
  const code = codeOf(opened.out);
  if (opened.code === 0 && code) {
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'everything' }));
    e.run(['verdict', 'V1', '--code', code], { env: { MINIONS_BY: 'w1' } });
  }
  assert.notEqual(e.json(['show', '1']).column, 'done', `the worker cleared the [see] of its own card:\n${opened.all}`);
}));

test('an engine with no reviewer runner does not write a new review code on every tick', withEnv({}, (e) => {
  const wt = criticalReported(e);
  e.ok(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'workers only; I review by hand']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['_engine', '--once']);
  const after1 = e.events().length;
  e.ok(['_engine', '--once']);
  e.ok(['_engine', '--once']);
  const codes = e.events().filter((x) => x.do === 'review.code').length;
  assert.equal(e.events().length, after1, `${codes} review.code events after two idle ticks`);
}));
