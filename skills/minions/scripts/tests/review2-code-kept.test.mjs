import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { withEnv, script, commitFile, codeOf, PATIENCE, wtOf } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

function criticalReported(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'payment form', '--c', '[run] green', '--class', 'critical', '--words', 'build the payment form']);
  const wt = wtOf(e.ok(['dispatch', '1']));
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

test('while the engine\'s reviewer runs, no file of the record holds its review code in clear', withEnv({}, async (e) => {
  const wt = criticalReported(e);
  e.ok(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  const started = path.join(e.base, 'reviewer-started');
  const go = path.join(e.base, 'reviewer-go');
  const reviewer = script(e, 'reviewer.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(started)}, String(process.pid));\nconst end = Date.now() + ${PATIENCE};\nwhile (!fs.existsSync(${JSON.stringify(go)}) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));\n`);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'use it']);
  e.ok(['set', 'runner.reviewer.cmd', `${reviewer} {prompt}`, '--words', 'use it']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['_engine', '--once']);
  const until = Date.now() + PATIENCE;
  while (!fs.existsSync(started) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
  assert.ok(fs.existsSync(started), 'the engine started no reviewer');
  try {
    const codes = e.events().filter((x) => x.do === 'review.code');
    assert.ok(codes.length, 'the engine gave its reviewer no code');
    const leaks = [];
    for (const f of filesUnder(path.join(e.dir, '.minions'))) {
      const text = fs.readFileSync(f, 'utf8');
      for (const m of new Set(text.match(/(?<![a-z0-9])[a-z0-9]{12}(?![a-z0-9])/g) ?? [])) {
        if (codes.some((x) => x.code === crypto.createHash('sha256').update(`${x.review}:${m}`).digest('hex'))) leaks.push(`${path.relative(e.dir, f)}: ${m}`);
      }
    }
    assert.deepEqual(leaks, []);
  } finally {
    fs.writeFileSync(go, 'go');
    const pid = Number(fs.readFileSync(started, 'utf8'));
    const end = Date.now() + PATIENCE;
    while (pidAlive(pid) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  }
}));
