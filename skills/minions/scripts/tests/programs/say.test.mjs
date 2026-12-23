import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, git, track, withEnv } from '../board.mjs';
import { sameBoard } from '../sync-kit.mjs';
import { asked, boardOn, callOf, rulesOf, say, shared, told } from '../Say kit.mjs';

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
// `pid`: a file that gets the id of the process, for a hook that ends it; `room`: how many blocks of 512 bytes a file it writes may hold
const started = (e, m, args, { pid, room } = {}) => new Promise((resolve) => {
  const [program, ...rest] = [...(room ? ['sh', '-c', `trap '' XFSZ; ulimit -f ${room}; exec "$@"`, 'sh'] : []), process.execPath, SCRIPT, ...args];
  const child = track(spawn(program, rest, { cwd: m.dir, env: e.env({ MINIONS_WORKTREES: undefined }), stdio: ['ignore', 'pipe', 'pipe'] }));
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
  assert.equal((await started(e, one, callOf(q, 1), { pid })).signal, 'SIGKILL');
  assert.deepEqual(rulesOf(one, q), []);
  assert.equal(one.json(['owner']).waits.length, 1);

  unhook(gitOf(clones.one), 'pre-push');
  hook(origin, 'post-receive', kill);
  assert.equal((await started(e, one, callOf(q, 1), { pid })).signal, 'SIGKILL');
  unhook(origin, 'post-receive');
  const again = say(one, q, 1);
  assert.deepEqual([again.code, again.said.pick], ['answered', 1]);
  oneAnswer([one, two, one], q, 1);
}));

test('an answer the disk has no room for whole leaves nothing of itself, also through answer, and the same call with room records all of it', POSIX, withEnv({ git: false }, async (e) => {
  e.board('g');
  const m = boardOn(e);
  // no file of the call grows past the limit, which counts in blocks of 512 bytes, so one block after another the room ends at another place of the act
  const within = (blocks, args) => started(e, m, args, { room: blocks });
  const waits = () => m.json(['owner']).waits.length;
  const dropped = (q) => m.json(['show', String(q.slow)]).column === 'dropped';

  const q = asked(m);
  let blocks = 1;
  let r = told(await within(blocks, callOf(q, 1)));
  for (; r.code && blocks < 60; r = told(await within(++blocks, callOf(q, 1)))) {
    assert.deepEqual([r.exit > 0, r.code, r.said, waits(), rulesOf(m, q).length, dropped(q)], [true, 'stopped', null, 1, 0, false], `${blocks} blocks: ${JSON.stringify(r)}`);
  }
  assert.ok(blocks > 1, 'the room ended in the middle first');
  assert.deepEqual([r.exit, r.said.pick, waits(), rulesOf(m, q).length, dropped(q)], [0, 1, 0, 1, true]);

  const next = { ...asked(m, 'Should the mail leave out old orders?'), text: 'Should the mail' };
  for (; waits() && blocks < 80; blocks++) {
    assert.deepEqual(rulesOf(m, next), [], `${blocks} blocks`);
    await within(blocks, ['answer', next.item, '--pick', '2', '--words', 'keep them all']);
  }
  assert.deepEqual([waits(), rulesOf(m, next).length], [0, 1]);
}));

test('an answer that goes in with the last of the tries is told as done, or as uncertain when the remote cannot be asked, and as not sent only when others were first every time', POSIX, withEnv({ git: false }, (e) => {
  const { one, two, clones, origin, line, q } = shared(e);
  const theirs = `git --git-dir=${quoted([origin])} -c user.name=Test -c user.email=test@example.com`;
  // what another clone does when it writes next: a commit on top of the line
  const build = `(unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE; ${theirs} update-ref refs/heads/${line} $(${theirs} commit-tree -p ${line} -m more ${line}^{tree}))`;
  const tries = path.join(e.base, 'tries');
  const firstTimes = (n) => {
    fs.writeFileSync(tries, '');
    hook(gitOf(clones.one), 'pre-push', `echo try >> ${quoted([tries])}\n[ $(wc -l < ${quoted([tries])}) -gt ${n} ] || ${build}`);
  };
  const tried = () => fs.readFileSync(tries, 'utf8').split('\n').filter(Boolean).length;

  firstTimes(5);
  const lost = say(one, q, 1);
  assert.deepEqual([lost.code, lost.said, tried()], ['no-network', null, 5]);
  assert.deepEqual([rulesOf(one, q), one.json(['owner']).waits.length], [[], 1]);

  // the last push goes in, its yes is lost, another clone builds on it, and the remote is asked once more and then gives no answer
  const [last, silent] = ['last', 'silent'].map((f) => path.join(e.base, f));
  hook(origin, 'post-receive', `${build}\n: > ${quoted([last])}\nkill -9 $PPID`);
  const reads = path.join(e.base, 'reads');
  fs.writeFileSync(reads, `#!/bin/sh\n[ -f ${quoted([silent])} ] && exit 1\n[ -f ${quoted([last])} ] && : > ${quoted([silent])}\nexec git-upload-pack "$@"\n`, { mode: 0o755 });
  git(clones.one, 'config', 'remote.origin.uploadpack', quoted([reads]));
  firstTimes(4);
  const unsure = say(one, q, 1);
  assert.deepEqual([unsure.code, unsure.said, tried()], ['unsure', null, 5]);
  git(clones.one, 'config', '--unset', 'remote.origin.uploadpack');
  assert.equal(say(one, q, 1).code, 'answered');

  const next = asked(one, 'Should the mail leave out old orders?');
  firstTimes(4);
  const done = say(one, next, 2);
  assert.deepEqual([done.exit, done.said?.pick, tried()], [0, 2, 5], JSON.stringify(done));
  unhook(origin, 'post-receive');
  unhook(gitOf(clones.one), 'pre-push');
  oneAnswer([one, two, one], q, 1);
}));

test('a remote that can be read and takes no push from this clone is told apart from one that is away, with what it said', POSIX, withEnv({ git: false }, (e) => {
  const { one, clones, q } = shared(e);
  const door = path.join(e.base, 'door');
  fs.writeFileSync(door, '#!/bin/sh\necho "ERROR: this key may only read" >&2\nexit 1\n', { mode: 0o755 });
  git(clones.one, 'config', 'remote.origin.receivepack', quoted([door]));
  let r;
  assert.equal(e.wrote(() => { r = say(one, q, 1); }), false);
  assert.deepEqual([r.exit > 0, r.code, r.said], [true, 'stopped', null]);
  assert.match(r.why, /this key may only read/);

  git(clones.one, 'config', 'remote.origin.uploadpack', quoted([door]));
  assert.equal(say(one, q, 1).code, 'no-network');
  git(clones.one, 'config', '--unset', 'remote.origin.uploadpack');
  git(clones.one, 'config', '--unset', 'remote.origin.receivepack');
  assert.equal(say(one, q, 1).exit, 0);
}));
