import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, withEnv } from '../board.mjs';
import { POSIX, asked, boardOn, callOf, gitOf, hook, oneAnswer, quoted, rulesOf, say, shared, inProcess, told, unhook } from '../Say kit.mjs';

test('an answer the disk has no room for whole leaves nothing of itself, also through answer, and the same call with room records all of it', POSIX, withEnv({ git: false }, async (e) => {
  e.board('g');
  const m = boardOn(e);
  // no file of the call grows past the limit, which counts in blocks of 512 bytes, so one block after another the room ends at another place of the act
  const within = (blocks, args) => inProcess(e, m, args, { room: blocks });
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
  // each entry is longer than a block, so the room ends once between the answer and its rule
  const words = 'keep them all, '.repeat(50);
  for (; waits() && blocks < 80; blocks++) {
    assert.deepEqual(rulesOf(m, next), [], `${blocks} blocks`);
    await within(blocks, ['answer', next.item, '--pick', '2', '--words', words]);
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
