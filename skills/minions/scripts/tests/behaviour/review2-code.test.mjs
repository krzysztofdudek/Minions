import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, wtOf } from '../board.mjs';

function criticalReported(e) {
  e.board('the goal', e.passing(script(e, 'ok.mjs', 'process.exit(0)\n')));
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const card = e.card('payment form', '[run] green', ['--tag', 'feature:work', '--class', 'critical', '--words', 'build the payment form']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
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
  assert.notEqual(e.thing('B1').state, 'landed', `the worker approved and landed its own critical batch:\n${opened.all}`);
}));

test('the worker of a landed batch cannot open a debt review over its own work and clear the debt with the code it is shown', withEnv({}, (e) => {
  e.board('the goal', ['--mode', 'balanced', ...e.passing(script(e, 'ok.mjs', 'process.exit(0)\n'))]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const card = e.card('settings page', ['[run] green', '[see] reads well'], ['--tag', 'feature:work', '--words', 'build the settings page']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'settings.txt', 'settings\n', '1: settings');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  assert.equal(e.thing(card).column, 'checking');
  const opened = e.run(['review', '--debt'], { env: { MINIONS_BY: 'w1' } });
  const code = codeOf(opened.out);
  if (opened.code === 0 && code) {
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'everything' }));
    e.run(['verdict', 'V1', '--code', code], { env: { MINIONS_BY: 'w1' } });
  }
  assert.notEqual(e.thing(card).column, 'done', `the worker cleared the [see] of its own card:\n${opened.all}`);
}));

test('an engine with no reviewer runner does not write a new review code on every tick', withEnv({}, (e) => {
  const wt = criticalReported(e);
  e.ok(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'workers only; I review by hand']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.round();
  assert.equal(e.wrote(() => {
    e.round();
    e.round();
  }), false, 'two idle ticks wrote to the record');
}));
