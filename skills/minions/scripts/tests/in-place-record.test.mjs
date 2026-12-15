import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, explainFailure, script, until } from './helpers.mjs';
import { runner, PROMPT_SEEN } from './engine-kit.mjs';

// the words a command line hands the tool, quotes taken off as a POSIX shell takes them
const wordsOf = (line) => [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

test('a batch worked in place on a board whose record sits in a subfolder of its checkout: the prompt it is dispatched with names the record, and the commands of its brief find the board as written', withEnv({}, explainFailure((e) => {
  const chk = script(e, 'check.mjs', "console.log('all good');\n");
  const folder = path.join(e.dir, 'Topics', 'Notes');
  fs.mkdirSync(folder, { recursive: true });
  e.ok(['init', 'notes of a topic', '--words', 'go', '--check', `fast=${chk}`], { cwd: folder });
  e.ok(['add', 'write what we found', '--c', 'it works', '--words', 'w'], { cwd: folder });

  const out = e.ok(['dispatch', '1', '--here'], { cwd: folder });
  const prompt = out.split('\n').find((l) => l.startsWith('You are a Minions worker.'));
  const [, dir, command] = prompt.match(/ Go to (.+?) and run: (minions brief B\d+(?: --root (?:"[^"]*"|'[^']*'|\S+))?)\. Do what it prints\./);
  assert.equal(fs.realpathSync(dir), fs.realpathSync(e.dir), prompt);

  const brief = e.ok(wordsOf(command).slice(1), { cwd: dir });
  assert.match(brief, /^# Worker brief · batch B1$/m);
  const run = brief.match(/`minions (run fast[^`]*)`/);
  assert.ok(run, brief);
  const checked = e.ok(wordsOf(run[1]), { cwd: dir });
  assert.match(checked, /fast/, checked);
  assert.doesNotMatch(checked, /no record here|records below/, checked);
})));

test('a worker the engine starts on a batch worked in place gets a prompt that names the folder its record sits in', withEnv({}, async (e) => {
  const folder = path.join(e.dir, 'Topics', 'Notes');
  fs.mkdirSync(folder, { recursive: true });
  const chk = script(e, 'ok.mjs', 'process.exit(0)\n');
  e.ok(['init', 'notes of a topic', '--words', 'go', '--local', '--check', `fast=${chk}`], { cwd: folder });
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', PROMPT_SEEN), '--words', 'use the script'], { cwd: folder });
  e.ok(['engine', 'on', '--words', 'drive'], { cwd: folder });
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on'], { cwd: folder });
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on'], { cwd: folder });
  e.ok(['add', '--tag', 'feature:work', 'write what we found', '--c', 'it works', '--area', 'a', '--words', 'w'], { cwd: folder });
  e.ok(['dispatch', '1', '--here'], { cwd: folder });
  e.ok(['takeover', 'B1', '--why', 'the session lets the engine have it'], { cwd: folder });
  const tick = e.run(['_engine', '--once', '--root', folder]);

  const seen = path.join(e.dir, 'Topics', 'prompt-B1.txt');
  await until(() => `the worker of the batch starts and gets its prompt; the round said: ${tick.all}; the batch: ${e.run(['show', 'B1'], { cwd: folder }).all}`, () => fs.existsSync(seen));
  const prompt = fs.readFileSync(seen, 'utf8');
  assert.ok(prompt.includes(`brief B1 --root ${fs.realpathSync.native(folder).split(path.sep).join('/')}. Do what it prints.`), prompt);
}));
