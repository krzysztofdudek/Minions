import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { withEnv, script, commitFile, codeOf } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

function criticalReported(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'payment form', '--c', '[run] green', '--class', 'critical', '--words', 'build the payment form']);
  const wt = e.ok(['dispatch', '1']).match(/· (\S+)$/m)[1];
  commitFile(wt, 'pay.txt', 'pay\n', '1: payment form');
  return wt;
}

function filesUnder(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...filesUnder(p));
    else if (ent.isFile()) out.push(p);
  }
  return out;
}

test('the worker of a critical batch cannot open the review of its own batch and approve it with the code it is shown', { todo: 'review prints a fresh code to whoever opens it, the worker included, so the code keeps nothing from the worker' }, withEnv({}, (e) => {
  const wt = criticalReported(e);
  const rep = e.ok(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  assert.match(rep, /waits for a review \(minions review B1\)/);
  const opened = e.run(['review', 'B1'], { cwd: wt });
  const code = codeOf(opened.out);
  if (opened.code === 0 && code) {
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'everything' }));
    e.run(['verdict', 'V1', '--code', code], { cwd: wt });
  }
  assert.ok(!e.events().some((x) => x.do === 'batch.land'), `the worker approved and landed its own critical batch:\n${opened.all}`);
}));

test('the worker of a landed batch cannot open a debt review over its own work and clear the debt with the code it is shown', { todo: 'review --debt prints a fresh code to whoever opens it, the worker of a covered batch included' }, withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--mode', 'balanced', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'settings page', '--c', '[run] green', '--c', '[see] reads well', '--words', 'build the settings page']);
  const wt = e.ok(['dispatch', '1']).match(/· (\S+)$/m)[1];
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

test('while the engine\'s reviewer runs, no file of the record holds its review code in clear', { todo: 'local/agents/A<n>.json keeps the runner argv, and with it the prompt and the code, for as long as the reviewer runs' }, withEnv({}, async (e) => {
  const wt = criticalReported(e);
  e.ok(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  const started = path.join(e.base, 'reviewer-started');
  const go = path.join(e.base, 'reviewer-go');
  const reviewer = script(e, 'reviewer.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(started)}, String(process.pid));\nconst end = Date.now() + 20000;\nwhile (!fs.existsSync(${JSON.stringify(go)}) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));\n`);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'use it']);
  e.ok(['set', 'runner.reviewer.cmd', `${reviewer} {prompt}`, '--words', 'use it']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['_engine', '--once']);
  const until = Date.now() + 15000;
  while (!fs.existsSync(started) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
  assert.ok(fs.existsSync(started), 'the engine started no reviewer');
  try {
    const hashes = e.events().filter((x) => x.do === 'review.open' || x.do === 'review.code').map((x) => x.code).filter(Boolean);
    const leaks = [];
    for (const f of filesUnder(path.join(e.dir, '.minions'))) {
      const text = fs.readFileSync(f, 'utf8');
      for (const m of text.matchAll(/--code ([a-z0-9]{6})/g)) {
        if (hashes.includes(crypto.createHash('sha256').update(m[1]).digest('hex'))) leaks.push(`${path.relative(e.dir, f)}: ${m[1]}`);
      }
    }
    assert.deepEqual(leaks, []);
  } finally {
    fs.writeFileSync(go, 'go');
    const pid = Number(fs.readFileSync(started, 'utf8'));
    const end = Date.now() + 15000;
    while (pidAlive(pid) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  }
}));

test('an engine with no reviewer runner does not write a new review code on every tick', { todo: 'startReviewer appends review.code before it knows a reviewer can start; with no reviewer runner each tick writes one, and each write wakes the engine again' }, withEnv({}, (e) => {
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
