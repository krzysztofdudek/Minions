import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, tmpDir, waitForGo, PATIENCE, yesterday } from './helpers.mjs';
import { dirLock, OWNERLESS_MS } from '../lib/util.mjs';
import { act } from '../lib/server.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('the worker of an open batch edits none of its cards; on an accepted card only the console or the owner removes or changes a judged criterion', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'page', '--c', '[run] it builds', '--c', '[see] it reads well', '--area', 'p', '--words', 'make the page']);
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
  assert.equal(e.events().filter((x) => x.do === 'card.edit').pop().by, 'owner');
  e.ok(['add', '--plain', 'The owner would lose time.', 'an idea of an agent']);
  e.ok(['edit', '2', '--kind', 'defect', '--c', '[see] x']);
  e.ok(['drop', '2', '--why', 'not needed']);
  assert.equal(e.json(['show', '2']).column, 'dropped');
}));

test('fine clears a protection change; it is an act of the console', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  commitFile(e.dir, 'tests/a.test.mjs', 'one\ntwo\nthree\n', 'tests');
  e.ok(['add', 'trim the tests', '--c', '[see] fine', '--area', 't', '--words', 'trim']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'tests/a.test.mjs', 'one\n', '1: trim');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.ok(['health']), /^protection changes: 1/m);
  assert.equal(e.run(['fine', 'B1', '--by', 'agentA']).code, 1);
  assert.match(e.ok(['fine', 'B1']), /B1: the protection change is fine; the flag clears/);
  assert.match(e.ok(['health']), /^protection changes: 0/m);
  assert.equal(e.run(['fine', 'B1']).code, 1);
}));

test('doctor names a damaged line of an event file, and the fold goes on without it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const writer = fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  fs.appendFileSync(path.join(e.dir, '.minions', 'events', `${writer}.jsonl`), '{"broken\n');
  e.ok(['add', 'after it', '--c', '[see] ok', '--words', 'w']);
  assert.match(e.ok(['doctor']), new RegExp(`a damaged line in events/${writer}\\.jsonl, line 2: the fold skips it`));
  assert.equal(e.json(['show', '1']).title, 'after it');
}));

test('a damaged line shows in health, next, owner --json and the page data, and a whole record shows none', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  assert.doesNotMatch(e.ok(['health']), /damaged/);
  assert.doesNotMatch(e.ok(['next']), /damaged/);
  const writer = fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  fs.appendFileSync(path.join(e.dir, '.minions', 'events', `${writer}.jsonl`), '{"broken\n');
  const where = `events/${writer}\\.jsonl line 2`;
  assert.match(e.ok(['health']), new RegExp(`^damaged lines: 1, skipped · ${where} .*doctor$`, 'm'));
  assert.match(e.ok(['next']), /^health: .* · damaged lines 1$/m);
  assert.equal(e.json(['owner']).health.damaged.value, 1);
  assert.equal(e.json(['health']).damaged.level, 'bad');
  assert.equal(e.json(['board']).health.damaged.value, 1);
}));

test('a damaged line of the shared copy counts once, also when this clone holds the same one', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const writer = fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  const shared = path.join(e.dir, '.minions', 'local', 'shared', 'events');
  fs.mkdirSync(shared, { recursive: true });
  fs.appendFileSync(path.join(e.dir, '.minions', 'events', `${writer}.jsonl`), '{"mine\n');
  fs.writeFileSync(path.join(shared, `${writer}.jsonl`), '{"mine\n');
  fs.writeFileSync(path.join(shared, 'abcdefgh.jsonl'), '{"theirs\n');
  assert.equal(e.json(['health']).damaged.value, 2);
  assert.match(e.ok(['doctor']), /a damaged line in local\/shared\/events\/abcdefgh\.jsonl, line 1: the fold skips it/);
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

test('a detached run whose checkout moved to another commit while it ran proves nothing', withEnv({}, async (e) => {
  const go = path.join(e.base, 'go');
  const slow = script(e, 'slow.mjs', waitForGo(go));
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`, '--check', `full=${slow}`]);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['add', 'export', '--c', '[run:full] green', '--words', 'w']);
  commitFile(e.dir, 'x.txt', 'x\n', '1: x');
  e.ok(['land', '--here', '1', '--since', start]);
  e.ok(['run', 'full', '--detach']);
  commitFile(e.dir, 'y.txt', 'y\n', 'side work while the run goes');
  fs.writeFileSync(go, '');
  const end = Date.now() + PATIENCE;
  while (!e.events().some((x) => x.do === 'run.end')) {
    if (Date.now() > end) throw new Error('the detached run never ended');
    await new Promise((r) => setTimeout(r, 200));
    e.ok(['runs']);
  }
  const ended = e.events().find((x) => x.do === 'run.end');
  assert.equal(ended.exit, 0);
  assert.equal(ended.commit, git(e.dir, 'rev-parse', 'HEAD'));
  assert.notEqual(ended.commit, e.events().find((x) => x.do === 'run' && x.state === 'running').commit);
  assert.equal(e.json(['show', '1']).column, 'checking');
  e.ok(['run', 'full']);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('a refusal with no single command that sets it right says what to do with a do: line', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'page', '--c', '[see] ok', '--area', 'p', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(wt, 'loose.txt'), 'x');
  const r = e.run(['report', 'B1', '--done', 'all', '--root', e.dir], { cwd: wt });
  assert.match(r.err, /^do: commit them in .*, then minions report B1 --done all --root /m);
  assert.doesNotMatch(r.err, /^try: /m);
}));

test('an act of the owner needs words with a letter or a digit; the board lists acts in his name for the day, and nothing marks them seen', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const r = e.run(['add', 'x', '--words', '...']);
  assert.equal(r.code, 1);
  assert.match(r.err, /--words holds no letter or digit/);
  e.ok(['add', 'a card', '--words', '1']);
  assert.ok(e.json(['owner']).words.some((w) => w.words === '1'));
  assert.equal(e.run(['seen', '--words', 'seen it']).code, 2);
  assert.ok(e.json(['owner']).words.some((w) => w.words === '1'));
  assert.equal((await act(e.dir, { do: 'seen' })).ok, false, 'the page marks nothing seen');
  assert.ok(e.json(['owner']).words.some((w) => w.words === '1'));
  yesterday(e);
  assert.ok(!e.json(['owner']).words.some((w) => w.words === '1'), 'a new day starts the list again');
}));
