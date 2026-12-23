import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT, git, makeRepo, withEnv } from '../board.mjs';
import { cloneRepo } from '../helpers.mjs';
import { POSIX, hook, quoted, unhook } from '../Say kit.mjs';
import { dice } from '../Random orders kit.mjs';
import { actsGiven } from '../present.mjs';
import { gitStore } from '../../lib/record/adapters/store/git.mjs';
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

const TITLES = ['red', 'green', 'blue', 'grey', 'black'];

// One order of acts of three machines on one board. The remote goes away and comes back, for one machine or for all, and now and then it dies while it takes a
// push: before anything of it went in, or after all of it did.
function play(e, seed, acts) {
  const next = dice(seed);
  const pick = (list) => list[next(list.length)];
  const { origin, machines, there } = sharedBoard(e, ['one', 'two', 'three']);
  let made = 0;
  const known = (m, ask) => m.json('list', 'cards').cards.filter((c) => ask(c)).map((c) => String(c.no));
  const does = {
    file: (m) => m.run('add', `thing ${++made}`, '--result', 'record', '--c', '[see] ok', '--plain', 'It is there.', ...WORDS),
    rule: (m) => m.run('decide', `rule ${++made}`, '--scope', 'all', ...WORDS),
    ...Object.fromEntries([
      ['title', () => ['edit', '--title', `${pick(TITLES)} ${++made}`]], ['plain', () => ['edit', '--plain', `It is ${pick(TITLES)}.`]], ['why', () => ['edit', '--why', `because ${++made}`]],
      ['drop', () => ['drop', '--why', 'not needed']], ['ask', () => ['ask']],
    ].map(([name, args]) => [name, (m) => {
      const no = pick(known(m, (c) => c.column !== 'dropped').concat('1'));
      const [command, ...flags] = args();
      return command === 'ask' ? m.run('ask', `question ${++made}?`, '--to', 'lead', '--blocks', no) : m.run(command, no, ...flags, ...WORDS);
    }])),
    sync: (m) => m.run('sync'),
  };
  const kinds = ['file', 'file', 'rule', 'title', 'title', 'title', 'plain', 'why', 'drop', 'ask', 'sync'];
  machines[0].files('the first thing');
  const away = new Set();
  const log = [];
  for (let i = 0; i < acts; i++) {
    const m = pick(machines);
    if (next(4) === 0) {
      if (away.delete(m)) m.comesBack();
      else {
        away.add(m);
        m.goesAway();
      }
    }
    const cut = !away.has(m) && next(5) === 0 ? pick(['pre-receive', 'post-receive']) : null;
    // the host dies once
    if (cut) hook(origin, cut, 'rm -- "$0"\nkill -9 $PPID');
    const kind = pick(kinds);
    const r = does[kind](m);
    if (cut) fs.rmSync(path.join(origin, 'hooks', cut), { force: true });
    log.push(`${m.name}${away.has(m) ? ' away' : ''}${cut ? ` ${cut}` : ''}: ${kind} [${r.code}] ${r.all.split('\n')[0]}`);
    assert.doesNotMatch(r.all, /internal error/, log.join('\n'));
  }
  for (const m of away) m.comesBack();
  return { machines, there, log };
}

test('three machines that act in any order, with pushes cut off and a remote that goes away and comes back, end on one board, where each act stands once or is set aside on the machine that made it', POSIX, async (t) => {
  let setAside = 0;
  for (const seed of [1, 2, 3]) {
    await t.test(`order ${seed}`, withEnv(ON_TRIAL, (e) => {
      const { machines, there, log } = play(e, seed, 40);
      for (let i = 0; i < 2; i++) for (const m of machines) m.ok('sync');
      const said = log.join('\n');
      for (const m of machines) assert.equal(m.tip(), there(), said);
      const [first, ...others] = machines.map((m) => ['list cards', 'list decisions', 'list questions'].map((args) => m.json(...args.split(' '))));
      for (const other of others) assert.deepEqual(other, first, said);

      const line = gitStore(path.join(machines[0].dir, '.minions', 'record')).lines().filter((one) => !one.second).map(({ id }) => id);
      assert.equal(new Set(line).size, line.length, `no act stands twice\n${said}`);
      const aside = machines.flatMap((m) => {
        const file = path.join(m.dir, '.minions', 'local', 'aside.json');
        return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).flatMap(({ events }) => events.map(({ id }) => id)) : [];
      });
      setAside += aside.length;
      const written = machines.flatMap((m) => actsGiven(m.dir).map(({ id }) => id));
      assert.deepEqual([...line, ...aside].sort(), written.sort(), said);
      assert.ok(['away', 'pre-receive', 'post-receive'].every((what) => log.some((one) => one.includes(` ${what}`))), said);
    }));
  }
  assert.ok(setAside > 0, 'some act met one that did not leave it room');
});
