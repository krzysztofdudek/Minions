import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile } from './helpers.mjs';

test('runner: preset is an act of the console and writes the template; runner test starts it and shows its reply; an empty model drops its option', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.equal(e.run(['runner', 'preset', 't3-workflow', '--by', 'agentA']).code, 1);
  const out = e.ok(['runner', 'preset', 't3-workflow', '--role', 'reviewer', '--words', 'use t3']);
  assert.match(out, /runner t3-workflow set for reviewer: minions _t3-workflow \{repo\} .* · output t3-json · session remote$/m);
  assert.equal(e.json(['config'])['runner.reviewer.usage'], undefined);
  assert.equal(e.json(['config'])['runner.worker.usage'], undefined);
  const fake = script(e, 'fake.mjs', "console.log(JSON.stringify({ result: process.argv.slice(2).join('|') }));\n");
  e.ok(['set', 'runner.worker.cmd', `${fake} {prompt} --model {model} --dir {dir}`, '--words', 'fake']);
  const t = e.ok(['runner', 'test', 'worker']);
  assert.match(t, /Reply with the single word: ready\|--dir\|/);
  assert.doesNotMatch(t, /--model/);
  const { buildArgv, launchSpec } = await import('../lib/runners.mjs');
  assert.deepEqual(buildArgv('x -p {prompt} -m {model} --cwd "{dir}"', { prompt: 'a b', model: '', dir: '/d e' }), ['x', '-p', 'a b', '--cwd', '/d e']);
  assert.deepEqual(buildArgv('x --model={model} -p {prompt}', { prompt: 'p', model: 'm' }), ['x', '--model=m', '-p', 'p']);
  const bin = path.join(e.base, 'winbin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'agent.cmd'), '@echo off\n');
  const w = launchSpec(['agent', '-p', 'hello there'], { PATH: bin, PATHEXT: '.EXE;.cmd', ComSpec: 'cmd.exe' }, 'win32');
  assert.equal(w.verbatim, true);
  assert.deepEqual(w.argv.slice(0, 4), ['cmd.exe', '/d', '/s', '/c']);
  assert.match(w.argv[4], /^""[^"]*agent\.cmd" "-p" "hello there""$/);
  fs.writeFileSync(path.join(bin, 'agent'), '#!/bin/sh\n');
  const shim = launchSpec(['agent', '-p', 'x'], { Path: path.join(e.base, 'elsewhere'), PATH: bin, PATHEXT: '.EXE;.cmd', ComSpec: 'cmd.exe' }, 'win32');
  assert.match(shim.argv[4] ?? '', /agent\.cmd"/, 'the .cmd beside an npm shell shim is run, from the PATH a child gets');
}));

test('gate --tag counts the review debt of that series only', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'other series card', '--c', '[see] ok', '--area', 'o', '--tag', 'other', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'o.txt', 'o\n', '1: o');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.run(['gate']).out, /not ready: .*debt 1 card\b/);
  assert.equal(e.run(['gate', '--tag', 'rel']).code, 0);
  assert.match(e.run(['gate', '--tag', 'other']).out, /not ready: .*debt 1 card\b/);
}));
