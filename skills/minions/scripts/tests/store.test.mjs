import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { withEnv, git, script, commitFile, codeOf, trackEvents, SCRIPT, cloneRepo } from './helpers.mjs';
import { tamperedFile } from '../lib/probes.mjs';
import { maxNumbers, parseLabel, label } from '../lib/ids.mjs';
import { fold } from '../lib/state.mjs';

test('appends carry ids, a logical clock and proposed numbers; one file per writer', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'first', '--words', 'yes']);
  e.ok(['add', '--tag', 'feature:work', 'second', '--words', 'yes']);
  const evs = e.events();
  const writer = fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  assert.match(writer, /^[a-z0-9]{8}$/);
  assert.deepEqual(evs.map((x) => x.id), evs.map((x, i) => `${writer}.${i + 1}`));
  assert.deepEqual(evs.map((x) => x.n), evs.map((x, i) => i + 1));
  const adds = evs.filter((x) => x.do === 'card.add');
  assert.deepEqual(adds.map((x) => x.no), [1, 2]);
  assert.equal(adds[0].by, 'owner');
  assert.equal(adds[0].words, 'yes');
  assert.match(adds[0].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(fs.readFileSync(path.join(e.dir, '.minions', '.gitignore'), 'utf8'), '*\n');
  assert.equal(fs.readFileSync(path.join(e.dir, '.minions', '.gitattributes'), 'utf8'), '* -text\n');
}));

test('event files with CRLF endings are read and appended to; unknown events and fields are ignored', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const dir = path.join(e.dir, '.minions', 'events');
  const other = { id: 'zzzzzzzz.1', n: 2, at: '2026-01-01T00:00:00Z', by: 'owner', via: 'x', words: 'w', do: 'card.add', no: 1, title: 'from windows', criteria: [], future: 1 };
  const odd = { id: 'zzzzzzzz.2', n: 3, at: '2026-01-01T00:00:00Z', by: 'lead', do: 'something.new', x: 1 };
  fs.writeFileSync(path.join(dir, 'zzzzzzzz.jsonl'), JSON.stringify(other) + '\r\n' + JSON.stringify(odd) + '\r\n');
  e.ok(['add', '--tag', 'feature:work', 'mine', '--words', 'add mine']);
  const j = e.json(['list', 'cards']);
  assert.deepEqual(j.cards.map((c) => [c.no, c.title]), [[1, 'from windows'], [2, 'mine']]);
  const mine = e.events().find((x) => x.title === 'mine');
  assert.equal(mine.n, 4);
}));

test('a stale lock is taken over; a held lock is waited for', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const lock = path.join(e.dir, '.minions', 'local', 'lock');
  fs.mkdirSync(lock);
  const old = new Date(Date.now() - 120000);
  fs.utimesSync(lock, old, old);
  e.ok(['add', '--tag', 'feature:work', 'after a stale lock', '--words', 'w']);
  assert.ok(!fs.existsSync(lock));
  fs.mkdirSync(lock);
  const started = Date.now();
  const child = spawn(process.execPath, [SCRIPT, 'add', 'waits', '--words', 'w'], { cwd: e.dir, env: e.env() });
  setTimeout(() => fs.rmSync(lock, { recursive: true, force: true }), 400);
  const code = await new Promise((r) => child.on('close', r));
  assert.equal(code, 0);
  assert.ok(Date.now() - started >= 350);
  assert.equal(e.json(['list', 'cards']).cards.length, 2);
}));

test('a record lock whose writer was killed is taken over at once, as on Windows when serve --stop ends a server mid-write', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const lock = path.join(e.dir, '.minions', 'local', 'lock');
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), `${dead}\n${new Date().toISOString()}\nkilledwriter\n`);
  const started = Date.now();
  e.ok(['add', '--tag', 'feature:work', 'after a killed writer', '--words', 'w']);
  assert.ok(Date.now() - started < 8000, `waited ${Date.now() - started} ms`);
  assert.ok(!fs.existsSync(lock));
  assert.equal(e.json(['list', 'cards']).cards.length, 1);
}));

test('two writers: event files merge, a number given twice while the board changed the clone that drives it, as a tool from before the hand-over of numbering wrote it, is reported and renumbered, references resolve', withEnv({}, (e) => {
  e.ok(['init', 'shared goal', '--shared', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'base card', '--words', 'w']);
  trackEvents(e.dir, e.dir);
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-q', '-m', 'record');
  const b = path.join(e.base, 'clone');
  cloneRepo(e.dir, b);
  git(b, 'config', 'user.name', 'B');
  git(b, 'config', 'user.email', 'b@example.com');
  e.ok(['runner', 'preset', 't3-workflow', '--words', 'w'], { cwd: b });
  e.ok(['engine', 'on', '--words', 'drive it from B'], { cwd: b });
  e.ok(['add', '--tag', 'feature:work', 'card of A', '--words', 'w']);
  const writerB = fs.readFileSync(path.join(b, '.minions', 'local', 'writer'), 'utf8').trim();
  const fileB = path.join(b, '.minions', 'events', `${writerB}.jsonl`);
  const n = Math.max(...fs.readFileSync(fileB, 'utf8').trim().split('\n').map((l) => JSON.parse(l).n));
  const seq = fs.readFileSync(fileB, 'utf8').trim().split('\n').length;
  const added = (i, no, title, after) => ({ id: `${writerB}.${seq + i}`, n: n + i, at: '2026-12-05T10:00:00Z', by: 'owner', via: 'lead', words: 'w', do: 'card.add', no, title, criteria: [], kind: 'task', tags: [], after, caused_by: [], rank: no });
  fs.appendFileSync(fileB, [added(1, 2, 'card of B', []), added(2, 3, 'needs B', [`${writerB}.${seq + 1}`])].map((x) => JSON.stringify(x)).join('\n') + '\n');
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-q', '-m', 'A cards');
  git(b, 'add', '-A');
  git(b, 'commit', '-q', '-m', 'B cards');
  git(e.dir, 'pull', '-q', '--no-rebase', '--no-edit', b, 'main');
  const out = e.ok(['next']);
  assert.match(out, /^warning: duplicate numbers 2 from two writers: minions renumber/);
  const cards = e.json(['list', 'cards']).cards;
  assert.equal(cards.filter((c) => c.no === 2).length, 2);
  const r = e.ok(['renumber']);
  assert.match(r, /renumbered: 2 → 4/);
  assert.doesNotMatch(e.ok(['next']), /warning/);
  const after = e.json(['list', 'cards']).cards.map((c) => [c.no, c.title]).sort((x, y) => x[0] - y[0]);
  const nB = after.find((x) => x[1] === 'card of B')[0];
  const dep = after.find((x) => x[1] === 'needs B')[0];
  assert.match(e.ok(['show', String(dep)]), new RegExp(`after: ${nB}\\b`));
}));

test("two writers each open a review: the one that does not number takes a label, their probe folders differ and both probes stay intact after the records meet", withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'shared goal', '--shared', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['add', '--tag', 'feature:work', 'export', '--c', 'works', '--words', 'w']);
  commitFile(e.dir, 'csv.txt', 'csv\n', '1: csv');
  e.ok(['land', '--here', '1', '--since', start, '--by', 'w1']);
  trackEvents(e.dir, e.dir);
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-q', '-m', 'record');
  const b = path.join(e.base, 'clone');
  cloneRepo(e.dir, b);
  git(b, 'config', 'user.name', 'B');
  git(b, 'config', 'user.email', 'b@example.com');

  const review = (cwd, who) => {
    const opened = e.ok(['review', '--debt'], { cwd });
    const label = opened.match(/^(V[\w-]+) open: /m)?.[1];
    assert.match(label, who === 'A' ? /^V1$/ : /^V[a-z][\w-]*-v1$/);
    const brief = e.ok(['brief', label], { cwd });
    const folder = brief.match(new RegExp(`\\{probes\\}/(${label}-[a-z0-9]{8})/<file>`))?.[1];
    assert.ok(folder, brief);
    const dir = path.join(cwd, '.minions', 'probes', folder);
    assert.ok(brief.includes(`${dir}${path.sep}`), brief);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'pin.mjs'), `// ${who}\nprocess.exit(1);\n`);
    const findings = [{ breaks: { card: 1, quote: 'works' }, plain: 'The owner would lose time.', title: `found by ${who}`, why: 'x', blocks: true, about: 1, probe: `node {probes}/${folder}/pin.mjs` }];
    e.ok(['verdict', label, '-', '--code', codeOf(opened)], { cwd, input: JSON.stringify({ findings, covered: 'csv.txt' }) });
    git(cwd, 'add', '-A');
    git(cwd, 'commit', '-q', '-m', `review of ${who}`);
    return folder;
  };

  const folderA = review(e.dir, 'A');
  const folderB = review(b, 'B');
  assert.notEqual(folderA, folderB);
  git(e.dir, 'pull', '-q', '--no-rebase', '--no-edit', b, 'main');
  assert.doesNotMatch(e.ok(['next']), /duplicate numbers/);
  const probes = e.events().filter((x) => x.do === 'probe.add');
  assert.deepEqual(probes.map((p) => p.files[0].path).sort(), [`${folderA}/pin.mjs`, `${folderB}/pin.mjs`].sort());
  for (const p of probes) assert.equal(tamperedFile(e.dir, p), null);
}));

test('configuration folds over the defaults; owner-only keys and loosening need words', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=node -v']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const c = e.json(['config']);
  assert.equal(c.intake, 'guarded');
  assert.equal(c.mode, 'balanced');
  assert.equal(c['land.check'], 'fast');
  assert.equal(c['review.standard'], 'checkpoint');
  assert.equal(c.wip, 3);
  e.ok(['set', 'wip', '5']);
  assert.equal(e.json(['config']).wip, 5);
  assert.equal(e.run(['set', 'nonsense', '1']).code, 1);
  assert.equal(e.run(['set', 'wip', 'many']).code, 1);
  e.ok(['mode', 'strict', '--words', 'w']);
  const r = e.run(['mode', 'fast', '--by', 'agentA']);
  assert.equal(r.code, 1);
  assert.match(r.err, /setting mode is the console's: this call comes from agentA/);
  e.ok(['mode', 'fast', '--words', 'fast is fine']);
  assert.equal(e.json(['config'])['review.standard'], 'none');
  assert.equal(e.run(['set', 'review.critical', 'checkpoint', '--by', 'agentA']).code, 1);
  assert.equal(e.run(['set', 'intake', 'open', '--by', 'agentA']).code, 1);
  e.ok(['set', 'intake', 'closed', '--words', 'w']);
  assert.equal(e.run(['set', 'runner.worker.cmd', 'x', '--by', 'agentA']).code, 1);
  for (const key of ['budget.usd.day', 'budget.tokens.day']) {
    const r = e.run(['set', key, '3']);
    assert.equal(r.code, 1, key);
    assert.match(r.err, /T3 runners report no usage/, key);
  }
  assert.equal('budget.usd.day' in e.json(['config']), false);
  assert.equal(e.events().some((x) => x.do === 'config' && x.key === 'budget.usd.day'), false);
}));

test('the next number counts every number a card was ever given: two clones that number one card leave the higher one taken, whichever the record keeps', () => {
  const ev = (id, n, x) => ({ id, n, at: '2026-12-05T10:00:00Z', by: 'lead', ...x });
  const events = [
    ev('mac.1', 1, { do: 'init', goal: 'g', mode: 'shared' }),
    ev('gaia.1', 2, { do: 'card.add', no: 'gaia-1', title: 'filed on gaia' }),
    ev('mac.2', 3, { do: 'card.add', no: 1, title: 'mac one' }),
    ev('mac.3', 4, { do: 'card.add', no: 2, title: 'mac two' }),
    ev('mac.4', 5, { do: 'number', target: 'gaia.1', no: 3 }),
    ev('gaia.2', 6, { do: 'number', target: 'gaia.1', no: 1 }),
  ];
  const b = fold(events);
  assert.equal(b.cards.get('gaia.1').no, 3);
  assert.equal(maxNumbers(events).card, 3);
  assert.equal(maxNumbers([...events.slice(0, 4), events[5], events[4]]).card, 3);
});

test('a label of any numbered kind reads the same shown with its letter or bare, never as a card, and a card label stays a card', () => {
  const kinds = { B: 'batch', V: 'review', Q: 'question', D: 'decision', R: 'run', A: 'agent', P: 'probe', L: 'lead', O: 'duty', X: 'pruning' };
  for (const [letter, kind] of Object.entries(kinds)) {
    const no = `gaia-box-${letter.toLowerCase()}3`;
    assert.equal(label(kind, no), `${letter}${no}`);
    const read = (t) => { const p = parseLabel(t); return p && { kind: p.kind, no: p.no, alias: p.alias }; };
    assert.deepEqual(read(`${letter}${no}`), { kind, no, alias: true });
    assert.deepEqual(read(`${letter}${no}`.toUpperCase()), { kind, no, alias: true });
    assert.deepEqual(parseLabel(no), { kind, no, alias: true });
    assert.deepEqual(parseLabel(`${letter}7`), { kind, no: 7 });
  }
  assert.deepEqual(parseLabel('gaia-box-3'), { kind: 'card', no: 'gaia-box-3', alias: true });
  assert.deepEqual(parseLabel('gaia-b3-1'), { kind: 'card', no: 'gaia-b3-1', alias: true });
  assert.deepEqual(parseLabel('Bbox-b1'), { kind: 'batch', no: 'box-b1', alias: true, alt: 'bbox-b1' });
  assert.equal(parseLabel('gaia-z1'), null);
});
