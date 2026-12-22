import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Env, script, commitFile, jsonWhenWhole, oneLocalDay, until } from './helpers.mjs';
import { WORKER, runner } from './engine-kit.mjs';
import { pidAlive } from '../lib/util.mjs';

async function story(e) {
  const steps = [];
  const step = (args, opts) => {
    const r = e.run(args, opts);
    steps.push({ args, code: r.code, out: r.out, err: r.err });
    return r;
  };
  const pass = script(e, 'pass.mjs', 'console.log("checked"); process.exit(0)\n');
  step(['--version']);
  step(['help', 'dispatch']);
  step(['frobnicate']);
  step(['next']);
  e.loop = step(['init', 'the goal', '--words', 'go', '--check', `fast=${pass}`]).out.match(/ · loop ([a-z0-9]+)/)[1];
  step(['goal', 'another goal']);
  step(['add']);
  step(['add', 'first card', '--plain', 'The owner sees it.', '--c', '[run] the check is green', '--area', 'a', '--words', 'make it']);
  step(['add', 'second card', '--plain', 'The owner sees it too.', '--c', '[run] the check is green', '--words', 'and this']);
  step(['list', '--json']);
  const open = step(['dispatch', '1']);
  const wt = open.out.match(/^B\d+ open: .* · (.+)$/m)?.[1];
  if (wt) {
    commitFile(wt, 'card-1.txt', 'x\n', '1: work');
    step(['run', 'fast'], { cwd: wt });
    step(['report', 'B1', '-'], { cwd: wt, input: '{ not json' });
    step(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'a loose end', plain: 'The owner loses a minute.', kind: 'defect', difficulty: 'mechanical' }] }) });
  }
  step(['show', '1', '--json']);
  step(['next']);
  step(['health']);
  step(['owner']);
  // the engine, a pass at a time: one starts an agent, which is a process of its own both ways, the next hears its end and lands its work
  step(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', WORKER), '--words', 'use the script']);
  step(['set', 'land.auto', 'false', '--words', 'wait']);
  step(['add', 'third card', '--plain', 'The owner sees it as well.', '--c', '[run] the check is green', '--tag', 'feature:work', '--words', 'and that']);
  step(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  step(['_engine', '--once']);
  step(['engine', 'on', '--words', 'drive']);
  step(['_engine', '--once']);
  const [agent] = events(e).filter((x) => x.do === 'agent.start');
  await jsonWhenWhole(path.join(e.dir, '.minions', 'local', 'agents', `A${agent.no}.result.json`), 'the worker ends');
  await until('the wrapper of the worker ends', () => !pidAlive(agent.pid));
  step(['set', 'land.auto', 'true', '--words', 'land']);
  step(['_engine', '--once']);
  step(['engine', 'off', '--words', 'stop']);
  step(['next']);
  return steps;
}

function events(e) {
  const dir = path.join(e.dir, '.minions', 'events');
  return fs.readdirSync(dir).sort().flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)));
}

const VARYING = /(?<!\d)\d\d:\d\d:\d\d(?!\d)|\b[0-9a-f]{7,64}\b|\d{4}-\d\d-\d\dT[\d:.]+Z|\b\d+(\.\d+)? ?(ms|s)\b|(?<=--code )[a-z0-9]+/g;
// how long a check took is measured, so two runs of one script differ in it
const MEASURED = /"secs":\d+(\.\d+)?/g;
const PROCESS = /"pid":\d+/g;

function same(e, value) {
  const writer = events(e)[0].id.split('.')[0];
  const text = JSON.stringify(value).split(JSON.stringify(e.base).slice(1, -1)).join('<base>').split(e.loop).join('<loop>').split(writer).join('<writer>');
  return JSON.parse(text.replace(MEASURED, '"secs":"<v>"').replace(PROCESS, '"pid":"<v>"').replace(VARYING, '<v>'));
}

test('a script gives the same output, exit codes and events whether its commands run in the test process or as processes', oneLocalDay(async () => {
  const inside = new Env();
  const apart = new Env({ processes: true });
  try {
    const a = same(inside, await story(inside));
    const b = same(apart, await story(apart));
    assert.ok(a.some((s) => s.code === 0) && a.some((s) => s.code === 1) && a.some((s) => s.code === 2));
    assert.ok(a.some((s) => /landed at/.test(s.out)), 'the script reaches a landing');
    const passes = a.filter((s) => s.args[0] === '_engine').map((s) => s.out);
    assert.equal(passes.length, 3);
    assert.match(passes[1], /A1 worker \S+ started on B2/, 'a pass starts an agent');
    assert.match(passes[2], /A1 ended: done[^]*B2 landed at/, 'a pass lands its work');
    assert.deepEqual(a, b);
    const ea = same(inside, events(inside));
    const eb = same(apart, events(apart));
    assert.ok(ea.length > 5);
    assert.deepEqual(ea, eb);
  } finally {
    await inside.cleanup();
    await apart.cleanup();
  }
}));
