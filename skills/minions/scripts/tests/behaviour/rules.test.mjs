import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, tmpDir, wtOf } from '../board.mjs';
import { dirLock, OWNERLESS_MS } from '../../lib/util.mjs';

test('the worker of an open batch edits none of its cards; on an accepted card only the console or the owner removes or changes a judged criterion', withEnv({}, (e) => {
  e.board('the goal');
  e.matter('page', ['--c', '[run] it builds', '--c', '[see] it reads well', '--area', 'p', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const own = e.run(['edit', '1', '--title', 'a smaller page'], { cwd: wt });
  assert.equal(own.code, 1);
  assert.match(own.err, /you carry B1: its worker does not edit its cards/);
  assert.match(own.err, /^do: /m);
  e.ok(['cancel', 'B1', '--why', 'reshape']);
  const drops = e.run(['edit', '1', '--replace-c', '[run] it builds', '--by', 'agentA']);
  assert.equal(drops.code, 1);
  assert.match(drops.err, /removing a criterion of card 1.* is the console's: this call comes from agentA/);
  const changes = e.run(['edit', '1', '--replace-c', '[run] it builds and starts', '--replace-c', '[see] it looks fine', '--replace-c', '[run] it has a title', '--by', 'agentA']);
  assert.equal(changes.code, 1);
  assert.match(changes.err, /changing the \[see\] criterion 2 of card 1.* is the console's/);
  assert.equal(e.run(['edit', '1', '--kind', 'idea', '--by', 'agentA']).code, 1);
  assert.equal(e.run(['edit', '1', '--class', 'routine', '--by', 'agentA']).code, 1);
  e.ok(['edit', '1', '--replace-c', '[run] it builds and starts', '--replace-c', '[see] it reads well', '--replace-c', '[run] it has a title']);
  e.ok(['edit', '1', '--class', 'critical']);
  assert.equal(e.json(['show', '1']).class, 'critical');
  e.ok(['edit', '1', '--replace-c', '[see] it reads well', '--words', 'only the reading matters']);
  assert.ok(e.owner().words.some((w) => w.words === 'only the reading matters'));
  e.ok(['add', '--plain', 'The owner would lose time.', '--result', 'record', 'an idea of an agent']);
  e.ok(['edit', '2', '--kind', 'defect', '--c', '[see] x']);
  e.ok(['drop', '2', '--why', 'not needed']);
  assert.equal(e.json(['show', '2']).column, 'dropped');
}));

test('fine clears a protection change; it is an act of the console', withEnv({}, (e) => {
  e.board('the goal');
  commitFile(e.dir, 'tests/a.test.mjs', 'one\ntwo\nthree\n', 'tests');
  const trim = e.card('trim the tests', '[see] fine', ['--area', 't', '--words', 'trim']);
  const wt = wtOf(e.ok(['dispatch', String(trim)]));
  commitFile(wt, 'tests/a.test.mjs', 'one\n', '1: trim');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.ok(['health']), /^protection changes: 1/m);
  assert.equal(e.run(['fine', 'B1', '--by', 'agentA']).code, 1);
  assert.match(e.ok(['fine', 'B1']), /B1: the protection change is fine; the flag clears/);
  assert.match(e.ok(['health']), /^protection changes: 0/m);
  assert.equal(e.run(['fine', 'B1']).code, 1);
}));

test('a lock that names no owner, left by a process killed while taking it, is taken once it is older than a process takes to name itself', () => {
  const base = tmpDir();
  try {
    for (const owner of [null, '']) {
      const dir = path.join(base, `lock-${owner === null ? 'none' : 'empty'}`);
      fs.mkdirSync(dir);
      if (owner !== null) fs.writeFileSync(path.join(dir, 'owner'), owner);
      assert.throws(() => dirLock(dir, { waitMs: 0, staleMs: null, pidCheck: true }), /is held/);
      const old = new Date(Date.now() - OWNERLESS_MS - 1000);
      fs.utimesSync(dir, old, old);
      const release = dirLock(dir, { waitMs: 0, staleMs: null, pidCheck: true });
      assert.match(fs.readFileSync(path.join(dir, 'owner'), 'utf8'), new RegExp(`^${process.pid}\\n`));
      assert.deepEqual(fs.readdirSync(dir), ['owner']);
      release();
      assert.ok(!fs.existsSync(dir));
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a stale lock is taken over by renaming it away; a lock the taker did not take is never removed by it', () => {
  const base = tmpDir();
  try {
    const dir = path.join(base, 'lock');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'owner'), '999999\n2020-01-01T00:00:00Z\nold\n');
    const old = new Date(Date.now() - 120000);
    fs.utimesSync(dir, old, old);
    const release = dirLock(dir, { waitMs: 1000, staleMs: 60000 });
    assert.match(fs.readFileSync(path.join(dir, 'owner'), 'utf8'), /^\d+\n/);
    assert.deepEqual(fs.readdirSync(base), ['lock']);
    const mine = fs.readFileSync(path.join(dir, 'owner'), 'utf8');
    fs.rmSync(dir, { recursive: true });
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'owner'), '1\nnow\nsomeone-else\n');
    release();
    assert.ok(fs.existsSync(dir), 'the release removed a lock it did not hold');
    assert.notEqual(fs.readFileSync(path.join(dir, 'owner'), 'utf8'), mine);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a stale lock whose moved-aside copy cannot be removed is taken anyway: the refused removal does not end the taking', () => {
  const base = tmpDir();
  const rmSync = fs.rmSync;
  try {
    const dir = path.join(base, 'lock');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'owner'), '999999\n2020-01-01T00:00:00Z\nold\n');
    fs.rmSync = (p, o) => {
      if (String(p).includes('.stale-')) throw Object.assign(new Error(`EBUSY: ${p}`), { code: 'EBUSY' });
      return rmSync(p, o);
    };
    const release = dirLock(dir, { waitMs: 0, staleMs: null, pidCheck: true });
    fs.rmSync = rmSync;
    assert.match(fs.readFileSync(path.join(dir, 'owner'), 'utf8'), new RegExp(`^${process.pid}\\n`));
    release();
    assert.ok(!fs.existsSync(dir));
  } finally {
    fs.rmSync = rmSync;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a lock whose folder cannot be removed at its release is free for the next taker at once', () => {
  const base = tmpDir();
  const rmSync = fs.rmSync;
  try {
    const dir = path.join(base, 'lock');
    const release = dirLock(dir, { waitMs: 0, staleMs: null, pidCheck: true });
    fs.rmSync = (p, o) => {
      if (String(p) === dir) throw Object.assign(new Error(`EBUSY: ${p}`), { code: 'EBUSY' });
      return rmSync(p, o);
    };
    release();
    fs.rmSync = rmSync;
    const again = dirLock(dir, { waitMs: 0, staleMs: null, pidCheck: true });
    assert.match(fs.readFileSync(path.join(dir, 'owner'), 'utf8'), new RegExp(`^${process.pid}\\n`));
    again();
    assert.ok(!fs.existsSync(dir));
  } finally {
    fs.rmSync = rmSync;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a lock whose folder can be neither removed nor moved aside at its release is free for the next taker at once', () => {
  const base = tmpDir();
  const rmSync = fs.rmSync;
  const renameSync = fs.renameSync;
  try {
    const dir = path.join(base, 'lock');
    const owner = path.join(dir, 'owner');
    const release = dirLock(dir, { waitMs: 0, staleMs: null, pidCheck: true });
    const token = fs.readFileSync(owner, 'utf8').split('\n')[2];
    const ownerBefore = fs.readFileSync(owner, 'utf8');
    fs.rmSync = (p, o) => {
      if (String(p) === dir) throw Object.assign(new Error(`EBUSY: ${p}`), { code: 'EBUSY' });
      return rmSync(p, o);
    };
    fs.renameSync = (a, b) => {
      if (String(a) === dir || String(b) === owner) throw Object.assign(new Error(`EPERM: ${a}`), { code: 'EPERM' });
      return renameSync(a, b);
    };
    try {
      release();
    } finally {
      fs.rmSync = rmSync;
      fs.renameSync = renameSync;
    }
    assert.equal(fs.readFileSync(owner, 'utf8'), ownerBefore);
    assert.ok(fs.existsSync(path.join(dir, `released.${token}`)));
    const again = dirLock(dir, { waitMs: 0, staleMs: null, pidCheck: true });
    assert.match(fs.readFileSync(owner, 'utf8'), new RegExp(`^${process.pid}\\n`));
    again();
    assert.ok(!fs.existsSync(dir));
  } finally {
    fs.rmSync = rmSync;
    fs.renameSync = renameSync;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a lock whose owner file cannot be read at its release is left marked released, and the next taker takes it at once', () => {
  const base = tmpDir();
  const readFileSync = fs.readFileSync;
  try {
    const dir = path.join(base, 'lock');
    const owner = path.join(dir, 'owner');
    const release = dirLock(dir, { waitMs: 0, staleMs: null, pidCheck: true });
    const token = fs.readFileSync(owner, 'utf8').split('\n')[2];
    fs.readFileSync = (p, ...rest) => {
      if (String(p) === owner) throw Object.assign(new Error(`EBUSY: ${p}`), { code: 'EBUSY' });
      return readFileSync(p, ...rest);
    };
    try {
      release();
    } finally {
      fs.readFileSync = readFileSync;
    }
    assert.ok(fs.existsSync(path.join(dir, `released.${token}`)));
    const again = dirLock(dir, { waitMs: 0, staleMs: null, pidCheck: true });
    again();
    assert.ok(!fs.existsSync(dir));
  } finally {
    fs.readFileSync = readFileSync;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a refusal with no single command that sets it right says what to do with a do: line', withEnv({}, (e) => {
  e.board('the goal');
  const page = e.card('page', '[see] ok', ['--area', 'p', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(page)]));
  fs.writeFileSync(path.join(wt, 'loose.txt'), 'x');
  const r = e.run(['report', 'B1', '--done', 'all', '--root', e.dir], { cwd: wt });
  assert.match(r.err, /^do: commit them in .*, then minions report B1 --done all --root /m);
  assert.doesNotMatch(r.err, /^try: /m);
}));

test('an act of the owner needs words with a letter or a digit; the board lists acts in his name for the day, and nothing marks them seen', withEnv({ git: false }, async (e) => {
  e.board('the goal');
  const r = e.run(['add', 'x', '--result', 'record', '--words', '...']);
  assert.equal(r.code, 1);
  assert.match(r.err, /--words holds no letter or digit/);
  e.matter('a card', ['--words', '1']);
  assert.ok(e.owner().words.some((w) => w.words === '1'));
  assert.equal(e.run(['seen', '--words', 'seen it']).code, 2);
  assert.ok(e.owner().words.some((w) => w.words === '1'));
  assert.ok(e.owner().words.some((w) => w.words === '1'));
  e.clock.shift(86400000);
  assert.ok(!e.owner().words.some((w) => w.words === '1'), 'a new day starts the list again');
}));

test('list decisions and show give for each rule whose words stand behind it and what it reaches now', withEnv({}, (e) => {
  e.board('make the invoices nice');
  const card = e.card('dates', '[see] they read well', ['--area', 'ui']);
  e.ok(['decide', 'Dates stay as written', '--scope', `card:${card}`, '--words', 'keep the dates']);
  e.ok(['decide', 'Totals round half up', '--scope', 'worker', '--scope', 'area:ui', '--words', 'round up']);
  const list = () => e.ok(['list', 'decisions', '--all']);
  assert.match(list(), new RegExp(`^D1 \\(owner: "keep the dates"\\) \\[card ${card}\\]: Dates stay as written · reaches every brief holding card ${card} or a card that came from it$`, 'm'));
  assert.match(list(), /^D2 \(owner: "round up"\) \[area ui\]: Totals round half up · reaches workers holding area ui or an area under it$/m);
  assert.match(e.ok(['show', 'D2']), /^D2 \(owner: "round up"\) .*\nin force · reaches workers holding area ui or an area under it$/m);
  e.ok(['drop', String(card), '--why', 'not needed', '--words', 'drop it']);
  assert.match(list(), /^D1 .*: Dates stay as written( \(ended\))? · reaches nobody now \(no open card holds it\)$/m);
  assert.match(e.ok(['show', 'D1']), /^(in force|ended) · reaches nobody now \(no open card holds it\)$/m, 'where a rule leaves the board with its last card, it has ended');
}));
