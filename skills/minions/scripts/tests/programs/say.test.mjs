import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, track, withEnv } from '../board.mjs';
import { sameBoard } from '../sync-kit.mjs';
import { asked, callOf, rulesOf, say, shared, told } from '../Say kit.mjs';

const POSIX = { skip: process.platform === 'win32' && 'a hook of git on Windows does not know the process it runs for' };
const quoted = (args) => args.map((a) => `'${String(a).replaceAll("'", "'\\''")}'`).join(' ');
const hook = (dir, name, lines) => fs.writeFileSync(path.join(dir, 'hooks', name), `#!/bin/sh\n${lines}\n`, { mode: 0o755 });
const unhook = (dir, name) => fs.rmSync(path.join(dir, 'hooks', name));
const gitOf = (dir) => path.join(dir, '.git');
const tool = (m, args) => `(unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE; cd ${quoted([m.dir])} && ${quoted([process.execPath, SCRIPT, ...args])} >/dev/null 2>&1)`;
// the first push of a clone waits until the other clone has run these commands to their end
const firstRuns = (e, dir, m, ...calls) => {
  const mark = path.join(e.base, `raced ${path.basename(path.dirname(dir))}`);
  hook(gitOf(dir), 'pre-push', `[ -f ${quoted([mark])} ] && exit 0\n: > ${quoted([mark])}\n${calls.map((args) => tool(m, args)).join('\n')}\nexit 0`);
  return () => assert.ok(fs.existsSync(mark), 'the other clone was first');
};
// `pid`: a file that gets the id of the process, for a hook that ends it
const started = (e, m, args, pid) => new Promise((resolve) => {
  const child = track(spawn(process.execPath, [SCRIPT, ...args], { cwd: m.dir, env: e.env({ MINIONS_WORKTREES: undefined }), stdio: ['ignore', 'pipe', 'pipe'] }));
  if (pid) fs.writeFileSync(pid, String(child.pid));
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.on('close', (code, signal) => resolve({ code, signal, out, all: `${out}${child.printed()}` }));
});
const oneAnswer = (ms, q, pick) => {
  for (const m of ms) m.ok(['sync']);
  sameBoard(...ms);
  for (const m of ms) {
    const rules = rulesOf(m, q);
    assert.equal(rules.length, 1, JSON.stringify(rules));
    assert.match(rules[0].text, pick === 1 ? /Leave them out$/ : /Keep them$/);
    assert.equal(m.json(['show', String(q.slow)]).column === 'dropped', pick === 1);
  }
};

test('of two answers given at once from two clones the first at the remote stands, with one rule and the act of its option alone, and the other clones are told who answered', withEnv({ git: false }, async (e) => {
  const { one, two, three, clones, q } = shared(e, ['one', 'two', 'three']);
  const raced = firstRuns(e, clones.one, two, callOf(q, 2, { person: 'Jan Kos' }));
  const late = say(one, q, 1);
  raced();
  assert.deepEqual([late.code, late.said.person, late.said.pick], ['answered', 'Jan Kos', 2]);
  assert.deepEqual(say(three, q, 1).said, late.said);
  oneAnswer([one, two, three], q, 2);

  const next = asked(one, 'Should the mail leave out old orders?');
  one.ok(['sync']);
  two.ok(['sync']);
  const both = (await Promise.all([started(e, one, callOf(next, 1)), started(e, two, callOf(next, 1, { person: 'Jan Kos' }))])).map(told);
  assert.deepEqual(both.map((r) => r.code ?? 'done').sort(), ['answered', 'done']);
  assert.deepEqual(both[0].said, both[1].said);
}));

test('an answer given while another clone withdraws the question is told that it is gone, and leaves no rule and no act', withEnv({ git: false }, (e) => {
  const { one, two, clones, q } = shared(e);
  const raced = firstRuns(e, clones.one, two, ['withdraw', q.item, '--why', 'nobody asks any more', '--words', 'never mind'], ['sync']);
  const r = say(one, q, 1);
  raced();
  assert.deepEqual([r.code, r.said, r.instead], ['gone', null, null]);
  assert.deepEqual(rulesOf(one, q), []);
  assert.notEqual(one.json(['show', String(q.slow)]).column, 'dropped');
  one.ok(['sync']);
  two.ok(['sync']);
  sameBoard(one, two);
}));

test('an answer the remote took before it died is told as uncertain, and asked again as the answer that stands; one the remote refuses is recorded nowhere', POSIX, withEnv({ git: false }, (e) => {
  const { one, two, origin, q } = shared(e);
  hook(origin, 'pre-receive', 'echo "this branch is closed" >&2\nexit 1');
  let r;
  assert.equal(e.wrote(() => { r = say(one, q, 1); }), false);
  assert.deepEqual([r.exit > 0, r.code, r.said], [true, 'stopped', null]);
  unhook(origin, 'pre-receive');

  hook(origin, 'post-receive', `mv ${quoted([origin, `${origin}.away`])}\nkill -9 $PPID`);
  const lost = say(one, q, 1);
  assert.deepEqual([lost.exit > 0, lost.code, lost.said], [true, 'unsure', null]);
  assert.equal(say(one, q, 1).code, 'no-network');
  one.ok(['add', 'written meanwhile', '--result', 'record', '--c', '[see] ok', '--plain', 'It is written meanwhile.', '--words', 'w']);
  fs.renameSync(`${origin}.away`, origin);
  unhook(origin, 'post-receive');
  const again = say(one, q, 1);
  assert.deepEqual([again.code, again.said.pick], ['answered', 1]);
  oneAnswer([one, two, one], q, 1);

  const next = asked(one, 'Should the mail leave out old orders?');
  hook(origin, 'post-receive', 'kill -9 $PPID');
  assert.equal(say(one, next, 2).exit, 0, 'the remote is asked again and holds it');
}));

test('a say killed before its push leaves nothing, one killed after it leaves the whole answer, and the same call again ends in one answer', POSIX, withEnv({ git: false }, async (e) => {
  const { one, two, clones, origin, q } = shared(e);
  const pid = path.join(e.base, 'pid');
  const kill = `kill -9 $(cat ${quoted([pid])})`;
  hook(gitOf(clones.one), 'pre-push', `${kill}\nexit 1`);
  assert.equal((await started(e, one, callOf(q, 1), pid)).signal, 'SIGKILL');
  assert.deepEqual(rulesOf(one, q), []);
  assert.equal(one.json(['owner']).waits.length, 1);

  unhook(gitOf(clones.one), 'pre-push');
  hook(origin, 'post-receive', kill);
  assert.equal((await started(e, one, callOf(q, 1), pid)).signal, 'SIGKILL');
  unhook(origin, 'post-receive');
  const again = say(one, q, 1);
  assert.deepEqual([again.code, again.said.pick], ['answered', 1]);
  oneAnswer([one, two, one], q, 1);
}));
