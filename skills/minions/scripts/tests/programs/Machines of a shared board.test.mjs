import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT, git, makeRepo, withEnv } from '../board.mjs';
import { cloneRepo } from '../helpers.mjs';
import { POSIX, hook, quoted, unhook } from '../Say kit.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';

// while the next push is on its way, the other machine runs this command to its end
function beaten(e, origin, by, args) {
  const mark = path.join(e.base, 'beaten');
  fs.rmSync(mark, { force: true });
  hook(origin, 'pre-receive', `[ -f ${quoted([mark])} ] && exit 0\n: > ${quoted([mark])}\n(unset GIT_DIR GIT_QUARANTINE_PATH GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES; cd ${quoted([by.dir])} && ${quoted([process.execPath, SCRIPT, ...args])}) >${quoted([`${mark}.said`])} 2>&1\nexit 0`);
  return () => {
    unhook(origin, 'pre-receive');
    assert.ok(fs.existsSync(mark), 'the other machine was first');
    return fs.readFileSync(`${mark}.said`, 'utf8');
  };
}

test('of two acts made at the same moment on two machines both stay where they fit, and otherwise the second command is refused, names who was first and leaves nothing', POSIX, withEnv(ON_TRIAL, (e) => {
  const { origin, machines: [one, two], there } = sharedBoard(e);
  const code = makeRepo(path.join(e.base, 'code'));
  for (const m of [one, two]) {
    m.shop = cloneRepo(code, path.join(e.base, `shop of ${m.name}`));
    m.ok('repo', 'add', 'shop', path.join(e.base, `shop of ${m.name}`));
  }
  one.ok('set', 'product', 'shop', ...WORDS);
  const at = { cwd: one.dir };
  const no = one.files('paint the door');
  const work = e.card('The door shuts', '[see] it shuts', [], at);
  one.ok('ask', 'Which red?', '--to', 'lead', '--blocks', String(no));
  two.ok('sync');
  // two runs the first command while the push of the second one, made by one, is on its way
  const race = (first, args) => {
    const raced = beaten(e, origin, two, first);
    const r = one.run(...args);
    assert.doesNotMatch(raced(), /^minions: /m);
    return r;
  };
  const refused = (first, args, why) => {
    const r = race(first, args);
    assert.notEqual(r.code, 0, r.all);
    assert.match(r.all, why);
    assert.equal(there(), two.tip(), 'nothing but the first act is there');
    one.ok('sync');
    assert.equal(one.tip(), there());
    assert.doesNotMatch(one.ok('next'), /set aside/);
  };
  const add = (title) => ['add', title, '--result', 'record', '--c', '[see] ok', '--plain', `${title}.`, ...WORDS];

  assert.match(race(add('oil the lock'), add('sweep the yard')).out, new RegExp(`^${work + 2} ready`, 'm'));
  assert.deepEqual(one.titles().slice(-2), [`${work + 1} oil the lock`, `${work + 2} sweep the yard`]);
  assert.equal(race(['edit', String(no), '--tag', 'spring', ...WORDS], ['edit', String(no), '--plain', 'The door is red.', ...WORDS]).code, 0);
  assert.deepEqual([one.card(no).tags, one.card(no).plain], [['spring'], 'The door is red.']);

  refused(['edit', String(no), '--title', 'paint the green door', ...WORDS], ['edit', String(no), '--title', 'paint the blue door', ...WORDS],
    /the title of card \d+ \(paint the green door\) reads otherwise since you read it, by two on \S+ at \S+: it was "paint the door" and is "paint the green door"; this act writes "paint the blue door"; nothing is written/);
  refused(['answer', 'Q1', 'the dark one'], ['answer', 'Q1', 'the light one'], /Q1/);
  assert.equal(one.json('show', 'Q1').answer.text, 'the dark one');
  refused(['drop', String(work + 1), '--why', 'the lock is new', ...WORDS], ['edit', String(work + 1), '--title', 'oil both locks', ...WORDS], /dropped/);

  const shop = path.join(e.base, 'shop of one');
  const left = () => [git(shop, 'worktree', 'list'), git(shop, 'branch', '--list')];
  const before = left();
  refused(['dispatch', String(work)], ['dispatch', String(work)], new RegExp(`card ${work}`));
  assert.deepEqual(left(), before, 'the refused dispatch leaves no checkout and no branch');
}));
