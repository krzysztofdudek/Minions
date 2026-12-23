import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { git, withEnv } from '../board.mjs';
import { syncInBackground } from '../../lib/sync.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const HOOK_FILES = {
  claude: ['hooks/claude-hooks.json', 'PreCompact'],
  codex: ['hooks/codex-hooks.json', 'PreCompact'],
  copilot: ['com.github.copilot/hooks/hooks.json', 'preCompact'],
  cursor: ['hooks/cursor-hooks.json', 'preCompact'],
};
const PAGE = /^The tool: .+ Minions board at /;

const commandsOf = (file, event) => JSON.parse(fs.readFileSync(path.join(REPO, file), 'utf8')).hooks[event]
  .flatMap((x) => x.hooks ?? [x]).flatMap((x) => (x.command ? [x.command] : [x.bash, x.powershell]));
const summary = (e, opts = {}) => e.ok(['hook', 'summary', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }), ...opts });
const start = (e, input = {}) => e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir, ...input }) });

test('summary: the hook file of each program that announces a summary calls the tool, which marks the console', withEnv({}, (e) => {
  e.board('the goal');
  for (const [platform, [file, event]] of Object.entries(HOOK_FILES)) {
    for (const command of commandsOf(file, event)) {
      const [script, ...args] = command.replace(/^node /, '').replace(/"?\$\{[A-Z_]+\}\/([^" ]+)"?/, '$1').split(' ');
      assert.deepEqual(args, ['hook', 'summary', '--platform', platform], file);
      const input = JSON.stringify(platform === 'cursor' ? { workspace_roots: [e.dir] } : { cwd: e.dir });
      const r = spawnSync(process.execPath, [path.join(REPO, script), ...args], { cwd: e.dir, input, env: e.env(), encoding: 'utf8' });
      assert.deepEqual([r.status, r.stdout], [0, ''], file);
      assert.match(e.ok(['next']), PAGE, `${file}: the next command prints no page`);
      assert.doesNotMatch(e.ok(['next']), PAGE, file);
    }
  }
}));

test('summary: the console\'s next command prints the start page before its own answer and clears the mark, and a session start after a summary clears it too', withEnv({}, (e) => {
  e.board('the goal');
  const answer = e.ok(['list', 'decisions']);

  summary(e);
  assert.ok(!PAGE.test(e.ok(['list', 'decisions'], { env: { MINIONS_BY: 'w1' } })), 'another caller takes no page');
  assert.ok(!PAGE.test(e.ok(['list', 'decisions', '--json'])), 'a program reads --json');
  const first = e.ok(['list', 'decisions']);
  assert.match(first, PAGE);
  assert.match(first, /\nGoal: the goal\n/);
  assert.ok(first.endsWith(`\n\n${answer}`), first);
  assert.equal(e.ok(['list', 'decisions']), answer);

  summary(e);
  start(e, { source: 'compact' });
  assert.equal(e.ok(['list', 'decisions']), answer);

  summary(e);
  start(e, { source: 'startup' });
  assert.match(e.ok(['list', 'decisions']), PAGE);

  summary(e, { env: { MINIONS_BY: 'w1' } });
  assert.equal(e.ok(['list', 'decisions']), answer);
}));

test('summary: a sync the hub runs in the background leaves the page to the console', withEnv({}, async (e) => {
  const remote = path.join(e.base, 'remote.git');
  git(e.base, 'init', '-q', '--bare', remote);
  git(e.dir, 'remote', 'add', 'origin', remote);
  const at = { cwd: path.join(e.dir, 'topic') };
  fs.mkdirSync(at.cwd);
  e.board('the goal', ['--shared'], at);
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-qm', 'board');
  git(e.dir, 'push', '-q', 'origin', 'HEAD');
  e.ok(['sync'], at);

  e.ok(['hook', 'summary', '--platform', 'copilot'], { ...at, input: JSON.stringify(at) });
  const synced = await syncInBackground(at.cwd, e.env());
  assert.equal(synced.code, 0, synced.out);
  assert.doesNotMatch(synced.out, /Minions board at /);
  assert.match(e.ok(['next'], at), PAGE);
}));

test('The page a session starts with marks a tag the owner put away as put away, as the list of next moves does.', withEnv({}, (e) => {
  e.board('the goal');
  e.card('a page', '[see] ok', ['--tag', 'later']);
  e.ok(['tag', 'later', '--title', 'Later', '--words', 'name it']);
  e.ok(['tag', 'later', '--park', '--why', 'after the release', '--words', 'put it on the shelf']);
  assert.match(e.ok(['next']), /^tags: later 0\/1 \(parked\)$/m);
  assert.match(JSON.parse(start(e)).hookSpecificOutput.additionalContext, /^Tags: later 0\/1 \(parked\)$/m);
}));

test('summary: the command that prints what changed today is a command of the console, so it prints the page', withEnv({}, (e) => {
  e.board('the goal');
  summary(e);
  assert.match(e.ok(['today']), PAGE);
}));
