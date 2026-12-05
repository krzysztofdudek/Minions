import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { withEnv, makeRepo, git, commitFile, trackEvents, SCRIPT, script, codeOf, PATIENCE, cloneRepo, parts } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';
import { makeHub } from '../lib/hub.mjs';
import { tamperedFile } from '../lib/probes.mjs';

const TOPIC = ['Topics', '2026.12.05 - Shared topic'];
const ENV = { MINIONS_WORKTREES: undefined };

function at(e, dir) {
  return {
    dir,
    run: (args) => e.run(args, { cwd: dir, env: ENV }),
    ok: (args) => e.ok(args, { cwd: dir, env: ENV }),
    json: (args) => e.json(args, { cwd: dir, env: ENV }),
  };
}

function identify(dir) {
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'core.autocrlf', 'false');
  git(dir, 'config', 'commit.gpgsign', 'false');
}

function clone(origin, to) {
  cloneRepo(origin, to);
  identify(to);
  return to;
}

function write(dir, file, text) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
}

function commit(dir, file, text, msg) {
  write(dir, file, text);
  git(dir, 'add', '--', file);
  git(dir, 'commit', '-q', '-m', msg, '--', file);
}

function world(e, clones = ['one', 'two'], { tracked = false, join = true } = {}) {
  const seed = makeRepo(path.join(e.base, 'seed'));
  commit(seed, 'notes.md', 'notes\n', 'notes');
  commit(seed, [...TOPIC, 'plan.md'].join('/'), 'plan\n', 'plan');
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', seed, origin);
  const w = { origin };
  for (const name of clones) {
    const dir = clone(origin, path.join(e.base, name, 'Workspace'));
    w[name] = { dir, m: at(e, path.join(dir, ...TOPIC)) };
  }
  const [first, ...rest] = clones.map((n) => w[n]);
  first.m.ok(['init', 'shared topic', '--shared', '--words', 'go', '--check', 'fast=node -e 0']);
  if (tracked) trackEvents(first.dir, first.m.dir);
  else git(first.dir, 'add', '--', TOPIC.join('/'));
  git(first.dir, 'commit', '-q', '-m', 'the board');
  git(first.dir, 'push', '-q');
  for (const c of rest) git(c.dir, 'pull', '-q', '--no-rebase');
  w.line = `minions-record/${first.m.json(['board']).board.loop}`;
  if (join && !tracked && rest.length) {
    first.m.ok(['sync']);
    git(first.dir, 'push', '-q', 'origin', `refs/${w.line}:refs/heads/${w.line}`);
    for (const c of rest) c.m.ok(['sync']);
  }
  return w;
}

function tree(dir) {
  const out = {};
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.name === '.git' || (ent.name === 'local' && path.basename(d) === '.minions')) continue;
      if (ent.isDirectory()) walk(p);
      else out[path.relative(dir, p).split(path.sep).join('/')] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return out;
}

function snapshot(dir) {
  return {
    head: git(dir, 'rev-parse', 'HEAD'),
    branches: git(dir, 'for-each-ref', 'refs/heads'),
    status: git(dir, 'status', '--porcelain', '--untracked-files=all'),
    staged: git(dir, 'diff', '--cached'),
    unstaged: git(dir, 'diff'),
    files: tree(dir),
  };
}

const remoteTip = (origin, line) => {
  try {
    return git(origin, 'rev-parse', '--verify', '-q', `refs/heads/${line}`);
  } catch {
    return null;
  }
};
const lineFiles = (dir, ref) => git(dir, 'ls-tree', '-r', '--name-only', ref).split('\n').filter(Boolean);

function sameBoard(...ms) {
  const [x, ...ys] = ms.map((m) => {
    const s = m.json(['board']);
    delete s.at;
    delete s.board.root;
    for (const c of s.columns.doing) delete c.secs;
    delete s.health.side_work;
    return s;
  });
  for (const y of ys) assert.deepEqual(y, x);
}

test('sync carries the record on a line of its own and never touches the working copy: committed and fetched always, pushed only with the owner\'s words, pushed again when another clone pushed first', withEnv({ git: false }, (e) => {
  const w = world(e, ['one', 'two', 'three'], { join: false });
  const { one, two, three, origin, line } = w;
  one.m.ok(['add', 'from one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const plan = [...TOPIC, 'plan.md'].join('/');
  write(one.dir, plan, 'plan\nstaged line\n');
  git(one.dir, 'add', '--', plan);
  write(one.dir, plan, 'plan\nstaged line\nunstaged line\n');
  write(one.dir, 'notes.md', 'notes\nunstaged\n');
  write(one.dir, [...TOPIC, 'draft.md'].join('/'), 'not tracked\n');
  commit(one.dir, 'mine.md', 'a commit of my own, not pushed\n', 'mine');
  commit(two.dir, 'notes.md', 'notes\nfrom two\n', 'two writes the notes');
  git(two.dir, 'push', '-q');
  const before = snapshot(one.dir);

  const first = one.m.ok(['sync']);
  assert.match(first, new RegExp(`^sync: record committed on ${line} at [0-9a-f]{7} · nothing new from origin$`, 'm'));
  assert.match(first, new RegExp(`^1 record commit on ${line} waits to be pushed to origin: pushing the record is the owner's \\(.*set sync\\.push true --words`, 'm'));
  assert.deepEqual(snapshot(one.dir), before);
  assert.equal(remoteTip(origin, line), null);
  const writerOne = fs.readFileSync(path.join(one.m.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  assert.deepEqual(lineFiles(one.dir, `refs/${line}`), [`events/${writerOne}.jsonl`]);

  assert.match(one.m.run(['set', 'sync.push', 'true']).all, /owner's: it needs his exact words/);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  const second = one.m.ok(['sync']);
  assert.match(second, /· nothing new from origin · pushed to origin$/m);
  assert.equal(remoteTip(origin, line), git(one.dir, 'rev-parse', `refs/${line}`));
  assert.equal(git(origin, 'rev-parse', 'main'), git(two.dir, 'rev-parse', 'HEAD'));
  two.m.ok(['sync']);
  three.m.ok(['sync']);
  const before2 = snapshot(one.dir);

  const hook = path.join(two.dir, '.git', 'hooks', 'pre-push');
  const mark = path.join(e.base, 'raced');
  const slash = (p) => p.split(path.sep).join('/');
  three.m.ok(['add', 'from three', '--c', '[run] there', '--area', 'c', '--words', 'w']);
  fs.writeFileSync(hook, `#!/bin/sh\nunset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE\nif [ ! -f "${slash(mark)}" ]; then : > "${slash(mark)}"; cd "${slash(three.m.dir)}" && "${slash(process.execPath)}" "${slash(SCRIPT)}" sync >/dev/null; fi\n`, { mode: 0o755 });
  two.m.ok(['add', 'from two', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  const twoBefore = snapshot(two.dir);
  const raced = two.m.ok(['sync']);
  assert.ok(fs.existsSync(mark), 'three pushed while two was pushing');
  assert.match(raced, /took in \d+ commits? from origin · pushed to origin$/m);
  assert.equal(remoteTip(origin, line), git(two.dir, 'rev-parse', `refs/${line}`));
  assert.equal(lineFiles(two.dir, `refs/${line}`).length, 3);
  assert.doesNotMatch(raced, /^(re)?numbered: /m);
  assert.deepEqual(snapshot(two.dir), twoBefore);

  const ownOne = [...TOPIC, '.minions', 'events', `${writerOne}.jsonl`].join('/');
  const back = one.m.ok(['sync']);
  assert.match(back, /took in \d+ commits? from origin · pushed to origin$/m);
  assert.match(back, /^numbered: (.+)-1 → 2, \1-1001 → 3$/m);
  const oneAfter = snapshot(one.dir);
  assert.ok(oneAfter.files[ownOne].startsWith(before2.files[ownOne]), 'sync only appends the numbers it gives to the clone\'s own event file');
  for (const s of [oneAfter, before2]) {
    delete s.files[ownOne];
    s.unstaged = git(one.dir, 'diff', '--name-only').split('\n').filter((f) => f !== ownOne);
  }
  assert.deepEqual(oneAfter, before2);
  two.m.ok(['sync']);
  three.m.ok(['sync']);
  sameBoard(one.m, two.m, three.m);
  const cards = one.m.json(['list', 'cards']).cards;
  assert.deepEqual(cards.map((c) => c.title).sort(), ['from one', 'from three', 'from two']);
  assert.equal(cards.find((c) => c.title === 'from one').no, 1);
  assert.deepEqual(cards.map((c) => c.no).sort(), [1, 2, 3]);
}));

function onMachine(e, m, machine) {
  const home = path.join(e.base, `home of ${machine}`);
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ machine }));
  const env = { ...ENV, MINIONS_HOME: home };
  return {
    dir: m.dir,
    run: (args) => e.run(args, { cwd: m.dir, env }),
    ok: (args) => e.ok(args, { cwd: m.dir, env }),
    json: (args) => e.json(args, { cwd: m.dir, env }),
  };
}

const numbered = (m) => m.json(['list', 'cards']).cards.map((c) => `${c.no} ${c.title}`).sort();

test('two clones on one machine that do not drive the board file their labels from ranges of their own, so a label never names two cards', withEnv({ git: false }, (e) => {
  const w = world(e, ['one', 'two', 'three']);
  const mac = onMachine(e, w.one.m, 'Mac');
  const first = onMachine(e, w.two.m, 'Gaia');
  const second = onMachine(e, w.three.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  for (const c of [mac, first, second]) c.ok(['sync']);
  const a = first.ok(['add', 'filed in the first clone', '--c', '[run] there', '--area', 'a', '--words', 'w']).match(/\bgaia-\d+\b/)[0];
  const b = second.ok(['add', 'filed in the second clone', '--c', '[run] there', '--area', 'a', '--words', 'w']).match(/\bgaia-\d+\b/)[0];
  const b2 = second.ok(['add', 'filed in the second clone again', '--c', '[run] there', '--area', 'a', '--words', 'w']).match(/\bgaia-\d+\b/)[0];
  assert.deepEqual([a, b, b2], ['gaia-1', 'gaia-1001', 'gaia-1002']);
  for (const c of [first, second, first, second]) c.ok(['sync']);
  assert.equal(first.ok(['add', 'filed in the first clone again', '--c', '[run] there', '--area', 'a', '--words', 'w']).match(/\bgaia-\d+\b/)[0], 'gaia-2');
  for (const c of [first, second]) {
    assert.equal(c.json(['show', a]).title, 'filed in the first clone');
    assert.equal(c.json(['show', b]).title, 'filed in the second clone');
  }
  first.ok(['sync']);
  assert.match(mac.ok(['sync']), /^numbered: gaia-1 → 1, gaia-1001 → 2, gaia-1002 → 3, gaia-2 → 4$/m);
}));

test('only the clone that drives a shared board gives card numbers: another files under its machine and a sequence, the label stays valid after the number comes, and no number given ever changes', withEnv({ git: false }, (e) => {
  const w = world(e);
  const one = onMachine(e, w.one.m, 'Mac');
  const two = onMachine(e, w.two.m, 'Gaia Box');
  one.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.ok(['sync']);
  two.ok(['sync']);
  one.ok(['add', 'card of one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  assert.match(two.ok(['add', 'card of two', '--c', '[run] there', '--area', 'b', '--words', 'w']), /gaia-box-1/);
  two.ok(['add', 'second of two', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  assert.equal(one.json(['show', '1']).title, 'card of one');
  assert.equal(two.json(['show', 'gaia-box-1']).title, 'card of two');
  assert.equal(two.json(['show', 'gaia-box-2']).title, 'second of two');
  assert.match(two.run(['show', '1']).all, /there is no card 1/);

  assert.doesNotMatch(two.ok(['sync']), /numbered/);
  assert.match(one.ok(['sync']), /^numbered: gaia-box-1 → 2, gaia-box-2 → 3$/m);
  assert.doesNotMatch(two.ok(['sync']), /numbered/);
  sameBoard(one, two);
  for (const m of [one, two]) {
    assert.deepEqual(numbered(m), ['1 card of one', '2 card of two', '3 second of two']);
    assert.equal(m.json(['show', 'gaia-box-1']).title, 'card of two');
    assert.equal(m.json(['show', 'GAIA-BOX-2']).title, 'second of two');
    assert.doesNotMatch(m.ok(['next']), /renumber|duplicate/);
  }

  two.ok(['runner', 'preset', 'claude', '--words', 'w']);
  two.ok(['engine', 'on', '--words', 'drive it from gaia']);
  assert.match(two.ok(['add', 'late card of two', '--c', '[run] there', '--area', 'b', '--words', 'w']), /gaia-box-3/);
  assert.match(two.ok(['renumber']), /gaia-box-3 get their numbers on Gaia Box once the clone that drove the board has seen the board move and hands the numbering over at its next sync/);
  assert.match(one.ok(['add', 'late card of one', '--c', '[run] there', '--area', 'a', '--words', 'w']), /\b4\b/);
  two.ok(['sync']);
  assert.match(one.ok(['sync']), /^numbering handed to Gaia Box/m);
  assert.match(one.ok(['add', 'after the hand', '--c', '[run] there', '--area', 'a', '--words', 'w']), /mac-1/);
  assert.match(two.ok(['sync']), /^numbered: gaia-box-3 → 5$/m);
  assert.match(two.ok(['add', 'numbered at once', '--c', '[run] there', '--area', 'b', '--words', 'w']), /\b6\b/);
  one.ok(['sync']);
  assert.match(two.ok(['sync']), /^numbered: mac-1 → 7$/m);
  one.ok(['sync']);
  for (const m of [one, two]) {
    assert.deepEqual(numbered(m), ['1 card of one', '2 card of two', '3 second of two', '4 late card of one', '5 late card of two', '6 numbered at once', '7 after the hand']);
    assert.equal(m.json(['show', 'mac-1']).title, 'after the hand');
    assert.equal(m.json(['show', 'gaia-box-3']).title, 'late card of two');
    assert.equal(m.json(['show', 'gaia-box-1']).title, 'card of two');
  }
  assert.match(one.ok(['sync']), /^sync: nothing new in the record · nothing new from origin · in step with origin$/m);
}));

test('when the machine that drove a shared board never syncs again, the owner takes the numbering over on the new one: its labels get numbers there and later cards are numbered at once', withEnv({ git: false }, (e) => {
  const w = world(e);
  const one = onMachine(e, w.one.m, 'Mac');
  const two = onMachine(e, w.two.m, 'Gaia');
  one.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.ok(['add', 'card of one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  one.ok(['sync']);
  two.ok(['sync']);
  two.ok(['runner', 'preset', 'claude', '--words', 'w']);
  two.ok(['engine', 'on', '--words', 'drive it from gaia']);
  assert.match(two.ok(['add', 'filed after the move', '--c', '[run] there', '--area', 'b', '--words', 'w']), /gaia-1/);
  assert.match(two.ok(['renumber']), /if it will not sync again, the owner takes the numbering here: minions renumber --take --words/);

  assert.match(two.run(['renumber', '--take']).all, /taking the numbering is the owner's: it needs his exact words/);
  assert.match(one.run(['renumber', '--take', '--words', 'here']).all, /this clone gives the numbers already \(Mac\)/);
  const took = two.ok(['renumber', '--take', '--words', 'the mac is gone, number here']);
  assert.match(took, /^numbering taken by Gaia\b/m);
  assert.match(took, /^numbered: gaia-1 → 2$/m);
  assert.match(two.ok(['add', 'numbered at once', '--c', '[run] there', '--area', 'b', '--words', 'w']), /\b3\b/);
  assert.match(two.run(['renumber', '--take', '--words', 'again']).all, /this clone gives the numbers already \(Gaia\)/);

  two.ok(['sync']);
  one.ok(['sync']);
  assert.match(one.ok(['add', 'the mac came back', '--c', '[run] there', '--area', 'a', '--words', 'w']), /mac-1/);
  one.ok(['sync']);
  assert.match(two.ok(['sync']), /^numbered: mac-1 → 4$/m);
  one.ok(['sync']);
  for (const m of [one, two]) assert.deepEqual(numbered(m), ['1 card of one', '2 filed after the move', '3 numbered at once', '4 the mac came back']);
}));

test('two batches opened on one card in two clones show as a conflict to settle on both, which clears when one of them is cancelled', withEnv({ git: false }, (e) => {
  const w = world(e);
  const one = onMachine(e, w.one.m, 'Mac');
  const two = onMachine(e, w.two.m, 'Gaia');
  one.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.ok(['add', 'the card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  one.ok(['sync']);
  two.ok(['sync']);
  one.ok(['dispatch', '1', '--here', '--worker', 'w-one']);
  two.ok(['dispatch', '1', '--here', '--worker', 'w-two']);
  one.ok(['sync']);
  two.ok(['sync']);
  one.ok(['sync']);
  two.ok(['sync']);
  sameBoard(one, two);
  const twins = /card 1 is in B([\w-]+) and B([\w-]+) at once, opened in two places: neither lands until one is cancelled\s+→ .*cancel B([\w-]+) --why/;
  const seen = one.ok(['next']).match(twins);
  assert.ok(seen, 'the conflict shows on the board');
  assert.deepEqual(two.ok(['next']).match(twins).slice(1), seen.slice(1));
  const [first, later] = [seen[1], seen[2]];
  assert.equal(seen[3], later);
  one.ok(['cancel', `B${later}`, '--why', 'the other clone carries it']);
  one.ok(['sync']);
  two.ok(['sync']);
  for (const m of [one, two]) {
    assert.doesNotMatch(m.ok(['next']), /at once, opened in two places/);
    assert.equal(m.json(['show', '1']).batch, `B${first}`);
  }
}));

test('a worker on a clone that does not drive the board reports and shows its card by the label its brief gives, and the card lands', withEnv({ git: false }, (e) => {
  const w = world(e);
  onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  gaia.ok(['sync']);
  assert.match(gaia.ok(['add', 'a card filed on gaia', '--c', '[see] it shows', '--area', 'a', '--words', 'w']), /\bgaia-1\b/);
  const bno = gaia.ok(['dispatch', 'gaia-1', '--here', '--worker', 'w-gaia']).match(/^(B[\w-]+) open/m)[1];
  const brief = gaia.ok(['brief', bno]);
  assert.match(brief, /\{"cards": \{"gaia-1": /);
  const example = brief.split('\n').find((l) => /"exhibits": \[/.test(l));
  assert.deepEqual(JSON.parse(`{${example.trim().replace(/,$/, '')}}`).exhibits[0].card, 'gaia-1');
  const shot = path.join(e.base, 'shot.png');
  fs.writeFileSync(shot, 'png');
  const file = path.join(e.base, 'report.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { 'gaia-1': { state: 'done', proof: 'look at the card' } }, exhibits: [{ card: 'gaia-1', path: shot, caption: 'the card' }], not_covered: 'nothing' }));
  const out = gaia.ok(['report', bno, '--file', file]);
  assert.doesNotMatch(out, /ignored|missing from the report/);
  assert.match(out, /landed/);
  const card = gaia.json(['show', 'gaia-1']);
  assert.equal(card.column, 'checking');
  assert.equal(card.stuck ?? null, null);
}));

test('the move for waiting ideas on a clone that does not drive names a labelled card by its label', withEnv({ git: false }, (e) => {
  const w = world(e);
  const gaia = onMachine(e, w.two.m, 'Gaia');
  gaia.ok(['sync']);
  assert.match(gaia.ok(['add', 'an idea filed on gaia', '--kind', 'idea', '--plain', 'The owner reads this.', '--area', 'a']), /\bgaia-1\b/);
  assert.match(gaia.ok(['next']), /^\d\. 1 idea waits for a word: gaia-1: settle it, or write it up for the owner → minions ask .* --blocks gaia-1$/m);
  assert.deepEqual(gaia.json(['board']).settle.map((x) => [x.kind, x.cards]), [['ideas', ['gaia-1']]]);
}));

test('what a clone that does not drive the board opens takes a label until the driving clone numbers it, so sync never renumbers anything already shown', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  for (const t of ['card one', 'card two']) mac.ok(['add', t, '--c', '[run] there', '--area', t, '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);

  const macBatch = mac.ok(['dispatch', '1', '--here', '--worker', 'w-mac']);
  assert.match(macBatch, /\bB1 open\b/);
  const gaiaBatch = gaia.ok(['dispatch', '2', '--here', '--worker', 'w-gaia']);
  assert.match(gaiaBatch, /\bBgaia-b1 open\b/);
  assert.equal(gaia.json(['show', 'Bgaia-b1']).label, 'Bgaia-b1');
  assert.equal(gaia.json(['show', 'gaia-b1']).label, 'Bgaia-b1');
  assert.equal(gaia.json(['show', '2']).batch, 'Bgaia-b1');

  gaia.ok(['sync']);
  const given = mac.ok(['sync']);
  assert.doesNotMatch(given, /^renumbered/m);
  assert.match(given, /^numbered: Bgaia-b1 → B2$/m);
  gaia.ok(['sync']);
  mac.ok(['sync']);
  sameBoard(mac, gaia);
  for (const m of [mac, gaia]) {
    assert.equal(m.json(['show', 'B1']).cards[0], 1);
    assert.equal(m.json(['show', 'Bgaia-b1']).label, 'B2');
    assert.equal(m.json(['show', 'B2']).cards[0], 2);
    assert.equal(m.json(['show', '1']).batch, 'B1');
    assert.equal(m.json(['show', '2']).batch, 'B2');
    assert.doesNotMatch(m.ok(['next']), /renumber|duplicate/);
  }

  const inbox = gaia.ok(['brief', 'B2']).match(/^(\S+Bgaia-b1\.json)$/m)?.[1];
  assert.ok(inbox, 'the brief keeps the report file its worker was told first');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 2: { state: 'done', proof: 'ran it' } }, not_covered: 'nothing' }));
  assert.match(gaia.ok(['report', 'Bgaia-b1']), /^B2 landed/m);
  assert.equal(gaia.json(['show', 'B2']).state, 'landed');

  gaia.ok(['sync']);
  mac.ok(['sync']);
  const gaiaReview = gaia.ok(['review', '--debt', '--reviewer', 'r-gaia']);
  assert.match(gaiaReview, /^Vgaia-v1 open: /m);
  assert.match(mac.ok(['review', '--debt', '--reviewer', 'r-mac']), /^V1 open: /m);
  gaia.ok(['sync']);
  const reviews = mac.ok(['sync']);
  assert.doesNotMatch(reviews, /^renumbered/m);
  assert.match(reviews, /^numbered: Vgaia-v1 → V2$/m);
  gaia.ok(['sync']);
  for (const m of [mac, gaia]) {
    assert.match(m.ok(['show', 'V1']), /\br-mac\b/);
    assert.equal(m.json(['show', 'Vgaia-v1']).label, 'V2');
    assert.match(m.ok(['show', 'V2']), /\br-gaia\b/);
  }
  const verdictFile = gaia.ok(['brief', 'V2', '--code', codeOf(gaiaReview)]).match(/^(\S+Vgaia-v1\.json)$/m)?.[1];
  assert.ok(verdictFile, 'the reviewer brief keeps the verdict file its reviewer was told first');
  fs.writeFileSync(verdictFile, JSON.stringify({ findings: [], covered: 'everything', not_covered: 'nothing' }));
  assert.match(gaia.ok(['verdict', 'Vgaia-v1', '--code', codeOf(gaiaReview)]), /^V2 /m);

  assert.match(gaia.ok(['ask', 'which colour on gaia?', ...parts({ meanwhile: 'blue' })]), /^Qgaia-q1\b/m);
  assert.match(mac.ok(['ask', 'which colour on the mac?', ...parts({ meanwhile: 'red' })]), /^Q1\b/m);
  gaia.ok(['sync']);
  const questions = mac.ok(['sync']);
  assert.doesNotMatch(questions, /^renumbered/m);
  assert.match(questions, /^numbered: Qgaia-q1 → Q2$/m);
  gaia.ok(['sync']);
  for (const m of [mac, gaia]) {
    assert.equal(m.json(['show', 'Q1']).text, 'which colour on the mac?');
    assert.equal(m.json(['show', 'Qgaia-q1']).label, 'Q2');
    assert.equal(m.json(['show', 'Q2']).text, 'which colour on gaia?');
  }
  gaia.ok(['answer', 'Qgaia-q1', 'green', '--words', 'green']);
  assert.equal(gaia.json(['show', 'Q2']).answer.text, 'green');

  const gaiaRule = gaia.ok(['decide', 'paint it green', '--scope', 'all', '--words', 'w']).match(/^(D[\w-]+) recorded/m)[1];
  assert.match(gaiaRule, /^Dgaia-d\d+$/);
  const macRule = mac.ok(['decide', 'paint it red', '--scope', 'all', '--words', 'w']).match(/^(D[\w-]+) recorded/m)[1];
  assert.match(macRule, /^D\d+$/);
  gaia.ok(['sync']);
  const decisions = mac.ok(['sync']);
  assert.doesNotMatch(decisions, /^renumbered/m);
  const ruleNo = decisions.match(new RegExp(`^numbered: .*\\b${gaiaRule} → (D\\d+)`, 'm'))?.[1];
  assert.ok(ruleNo, decisions);
  gaia.ok(['sync']);
  for (const m of [mac, gaia]) {
    assert.equal(m.json(['show', macRule]).text, 'paint it red');
    assert.equal(m.json(['show', gaiaRule]).label, ruleNo);
    assert.equal(m.json(['show', gaiaRule.slice(1)]).label, ruleNo);
    assert.equal(m.json(['show', ruleNo]).text, 'paint it green');
  }
  assert.match(gaia.ok(['overturn', gaiaRule, '--words', 'not green after all']), new RegExp(`\\b${ruleNo}\\b`));
  gaia.ok(['sync']);
  assert.match(mac.ok(['sync']), /^numbered: Dgaia-d\d+ → D\d+$/m);
  gaia.ok(['sync']);
  sameBoard(mac, gaia);

  const gaiaRun = gaia.json(['run', 'said', '--cmd', 'echo said-on-gaia']).run;
  assert.match(gaiaRun, /^Rgaia-r\d+$/);
  const gate = path.join(e.base, 'let the run end');
  const slow = script(e, 'slow.mjs', `import fs from 'node:fs';\nconst wait = () => (fs.existsSync(${JSON.stringify(gate)}) ? console.log('ended on gaia') : setTimeout(wait, 50));\nwait();\n`);
  const gaiaDetached = gaia.json(['run', 'slow', '--cmd', slow, '--detach']).run;
  assert.match(gaiaDetached, /^Rgaia-r\d+$/);
  const macRun = mac.json(['run', 'fast']).run;
  assert.match(macRun, /^R\d+$/);
  gaia.ok(['sync']);
  const runs = mac.ok(['sync']);
  assert.doesNotMatch(runs, /^renumbered/m);
  const runNo = runs.match(new RegExp(`^numbered: .*\\b${gaiaRun} → (R\\d+)`, 'm'))?.[1];
  const detachedNo = runs.match(new RegExp(`^numbered: .*\\b${gaiaDetached} → (R\\d+)`, 'm'))?.[1];
  assert.ok(runNo && detachedNo, runs);
  gaia.ok(['sync']);
  assert.equal(gaia.json(['show', gaiaRun]).label, runNo);
  assert.equal(gaia.json(['show', macRun]).label, macRun);
  assert.match(gaia.ok(['log', runNo]), /said-on-gaia/);
  assert.equal(gaia.json(['show', detachedNo]).state, 'running');
  fs.writeFileSync(gate, '');
  for (let i = 0; i < 200 && gaia.json(['show', detachedNo]).state === 'running'; i++) gaia.ok(['runs']);
  const detached = gaia.json(['show', detachedNo]);
  assert.equal(detached.state, 'done');
  assert.equal(detached.exit, 0);
  assert.match(gaia.ok(['log', gaiaDetached]), /ended on gaia/);

  const red = script(e, 'red.mjs', 'process.exit(1);\n');
  const gaiaProbe = gaia.ok(['probe', '2', red]).match(/^(P[\w-]+) guards card 2/m)?.[1];
  assert.match(String(gaiaProbe), /^Pgaia-p1$/);
  assert.match(mac.ok(['probe', '1', red]), /^P1 guards card 1/m);
  gaia.ok(['sync']);
  const probes = mac.ok(['sync']);
  assert.doesNotMatch(probes, /^renumbered/m);
  assert.match(probes, /^numbered: .*\bPgaia-p1 → P2\b/m);
  gaia.ok(['sync']);
  for (const m of [mac, gaia]) {
    assert.equal(m.json(['show', 'Pgaia-p1']).label, 'P2');
    assert.equal(m.json(['show', 'P2']).card, 2);
    assert.equal(m.json(['show', 'P1']).card, 1);
  }
}));

test('a duty owed on a clone that does not drive the board takes a label until the driving clone numbers it, and is closed by either', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['owed', 'jira', 'enter:doing', 'Move {key} to In Progress', '--words', 'the table']);
  mac.ok(['add', 'one', '--c', '[see] ok', '--ref', 'jira:A-1', '--area', 'a', '--words', 'w']);
  mac.ok(['add', 'two', '--c', '[see] ok', '--ref', 'jira:A-2', '--area', 'b', '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  gaia.ok(['dispatch', '2', '--here', '--worker', 'w-gaia']);
  mac.ok(['dispatch', '1', '--here', '--worker', 'w-mac']);
  const owed = (m) => m.json(['duties']).duties.map((d) => [d.label, d.ref]).sort();
  assert.deepEqual(owed(gaia), [['Ogaia-o1', 'jira:A-2']]);
  assert.deepEqual(owed(mac), [['O1', 'jira:A-1']]);
  gaia.ok(['sync']);
  const given = mac.ok(['sync']);
  assert.doesNotMatch(given, /^renumbered/m);
  assert.match(given, /^numbered: .*\bOgaia-o1 → O2\b/m);
  gaia.ok(['sync']);
  for (const m of [mac, gaia]) assert.deepEqual(owed(m), [['O1', 'jira:A-1'], ['O2', 'jira:A-2']]);
  assert.match(gaia.ok(['duty', 'done', 'Ogaia-o1', '--note', 'moved']), /^O2 jira:A-2: done: moved$/m);
  assert.match(gaia.ok(['duty', 'done', '1', '--note', 'moved too']), /^O1 jira:A-1: done: moved too$/m);
}));

test('an agent started on a clone that does not number the board yet keeps its log and its end under its label after the number comes', withEnv({ git: false }, async (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['add', 'the card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  const gate = path.join(e.base, 'let the worker end');
  const worker = script(e, 'worker.mjs', `import fs from 'node:fs';\nconsole.log('the worker began');\nconst wait = () => (fs.existsSync(${JSON.stringify(gate)}) ? console.log('the worker ended') : setTimeout(wait, 50));\nwait();\n`);
  gaia.ok(['set', 'runner.worker.cmd', `${worker} {prompt}`, '--words', 'use the script']);
  gaia.ok(['engine', 'on', '--words', 'drive it from gaia']);
  gaia.ok(['_engine', '--once']);
  const agent = gaia.json(['list', 'agents']).agents?.[0]?.label;
  assert.match(String(agent), /^Agaia-a1$/);
  gaia.ok(['sync']);
  assert.match(mac.ok(['sync']), /^numbering handed to Gaia/m);
  const given = gaia.ok(['sync']);
  assert.doesNotMatch(given, /^renumbered/m);
  assert.match(given, new RegExp(`^numbered: .*\\b${agent} → A1\\b`, 'm'));
  assert.equal(gaia.json(['show', agent]).label, 'A1');
  assert.equal(gaia.json(['show', 'A1']).state, 'running');
  fs.writeFileSync(gate, '');
  const end = Date.now() + 20000;
  while (gaia.json(['show', 'A1']).state === 'running') {
    if (Date.now() > end) throw new Error('the agent did not end');
    await new Promise((r) => setTimeout(r, 100));
    gaia.ok(['_engine', '--once']);
  }
  assert.equal(gaia.json(['show', 'A1']).state, 'done');
  assert.match(gaia.ok(['log', 'A1', '--raw']), /the worker began[\s\S]*the worker ended/);
}));

test('a reported batch whose checkout is on another machine is not offered to land here, and land says where it lands instead of calling its work gone', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  const code = makeRepo(path.join(e.base, 'code'));
  const apiMac = clone(code, path.join(e.base, 'one', 'api'));
  const apiGaia = clone(code, path.join(e.base, 'two', 'api'));
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['set', 'worktrees', '{repo}.trees/{name}', '--words', 'there']);
  mac.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  mac.ok(['repo', 'add', 'api', apiMac]);
  gaia.ok(['repo', 'add', 'api', apiGaia]);
  mac.ok(['add', 'api page', '--c', '[run] the page is there', '--area', 'a', '--repo', 'api', '--words', 'w']);
  const wt = mac.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt, env: { ...ENV, MINIONS_HOME: path.join(e.base, 'home of Mac') } });
  mac.ok(['sync']);
  gaia.ok(['sync']);
  const trees = path.join(e.base, 'one', 'api.trees');
  fs.renameSync(trees, `${trees}.on the mac`);
  try {
    assert.doesNotMatch(gaia.ok(['next']), /land B1|cancel B1/);
    const land = gaia.run(['land', 'B1']);
    assert.notEqual(land.code, 0);
    assert.match(land.all, /B1 not landed here: its checkout .* is on Mac, the clone that opened it, and it lands there/);
    assert.doesNotMatch(land.all, /cancel|gone/);
    assert.equal(gaia.json(['show', 'B1']).state, 'reported');
  } finally {
    fs.renameSync(`${trees}.on the mac`, trees);
  }
  assert.match(mac.ok(['next']), /land B1/);
  assert.match(mac.ok(['land', 'B1']), /^B1 landed/m);
}));

test('a batch whose checkout the platform made on another machine names that machine when it is not landed here', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  const code = makeRepo(path.join(e.base, 'code'));
  const apiMac = clone(code, path.join(e.base, 'one', 'api'));
  const apiGaia = clone(code, path.join(e.base, 'two', 'api'));
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  mac.ok(['repo', 'add', 'api', apiMac]);
  mac.ok(['add', 'api page', '--c', '[run] the page is there', '--area', 'a', '--repo', 'api', '--words', 'w']);
  mac.ok(['dispatch', '1', '--bring']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  gaia.ok(['repo', 'add', 'api', apiGaia]);
  const wt = path.join(e.base, 'two', 'platform checkout');
  git(apiGaia, 'worktree', 'add', '-q', '-b', 'platform', wt);
  const there = { cwd: wt, env: { ...ENV, MINIONS_HOME: path.join(e.base, 'home of Gaia') } };
  e.ok(['brief', 'B1', '--root', gaia.dir], there);
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all', '--root', gaia.dir], there);
  gaia.ok(['sync']);
  mac.ok(['sync']);
  const land = mac.run(['land', 'B1']);
  assert.notEqual(land.code, 0);
  assert.match(land.all, /B1 not landed here: its checkout .* is on Gaia, and it lands there/);
  assert.doesNotMatch(land.all, /cancel|gone/);
}));

test('a batch worked in place on another machine stays that machine\'s to land, though this machine keeps its own checkout at the same path', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  const codeOrigin = path.join(e.base, 'code.git');
  git(e.base, 'clone', '-q', '--bare', makeRepo(path.join(e.base, 'code')), codeOrigin);
  const same = clone(codeOrigin, path.join(e.base, 'repos', 'api'));
  const apiMac = clone(codeOrigin, path.join(e.base, 'mac api'));
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  mac.ok(['repo', 'add', 'api', apiMac]);
  mac.ok(['add', 'api page', '--c', '[see] the page is there', '--area', 'a', '--repo', 'api', '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  gaia.ok(['repo', 'add', 'api', same]);
  const opened = gaia.ok(['dispatch', '1', '--here', '--worker', 'w-gaia']).match(/^(B[\w-]+) open/m)[1];
  commitFile(same, 'page.txt', 'page\n', '1: page');
  const file = path.join(e.base, 'report.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { 1: { state: 'done', proof: 'look at page.txt' } }, not_covered: 'nothing' }));
  e.ok(['report', opened, '--file', file, '--root', gaia.dir], { cwd: same, env: { ...ENV, MINIONS_HOME: path.join(e.base, 'home of Gaia') } });
  gaia.ok(['sync']);
  mac.ok(['sync']);
  fs.renameSync(same, `${same} on gaia`);
  fs.renameSync(apiMac, same);
  mac.ok(['repo', 'add', 'api', same]);
  assert.doesNotMatch(mac.ok(['next']), /land B1|cancel B1/);
  const land = mac.run(['land', 'B1']);
  assert.notEqual(land.code, 0);
  assert.match(land.all, /B1 not landed here: its checkout .* is on Gaia, the clone that opened it, and it lands there/);
  assert.equal(mac.json(['show', 'B1']).state, 'reported');
  assert.ok(!fs.existsSync(path.join(same, 'page.txt')));
}));

test('two batches on one card that never saw each other stay a conflict after one of them landed: the other is held, not landed again', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['add', 'the card', '--c', '[see] it shows', '--area', 'a', '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  mac.ok(['dispatch', '1', '--here', '--worker', 'w-mac']);
  gaia.ok(['dispatch', '1', '--here', '--worker', 'w-gaia']);
  const file = path.join(e.base, 'report.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { 1: { state: 'done', proof: 'look at it' } }, not_covered: 'nothing' }));
  assert.match(mac.ok(['report', 'B1', '--file', file]), /^B1 landed/m);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  const twin = /card 1 is in (B[\w-]+) and (B[\w-]+) at once, opened in two places: (B[\w-]+) brought it to the target already, so (B[\w-]+) cannot land: cancel it\s+→ .*cancel (B[\w-]+) --why/;
  const seen = gaia.ok(['next']).match(twin);
  assert.ok(seen, 'gaia shows the two batches on card 1');
  assert.deepEqual(mac.ok(['next']).match(twin)?.slice(1), seen.slice(1));
  const [landed, held] = [seen[3], seen[4]];
  assert.notEqual(landed, held);
  assert.equal(seen[5], held);
  assert.deepEqual([seen[1], seen[2]].sort(), [landed, held].sort());
  for (const m of [mac, gaia]) assert.equal(m.json(['show', '1']).column, 'checking');
  const out = gaia.ok(['report', held, '--file', file]);
  assert.match(out, new RegExp(`^${held} reported, held: card 1 is in`, 'm'));
  assert.doesNotMatch(out, new RegExp(`^${held} landed`, 'm'));
  assert.match(gaia.run(['land', held]).all, new RegExp(`${held} cannot land`));
  gaia.ok(['cancel', held, '--why', 'the mac carried it']);
  gaia.ok(['sync']);
  mac.ok(['sync']);
  for (const m of [mac, gaia]) {
    assert.doesNotMatch(m.ok(['next']), /opened in two places/);
    const card = m.json(['show', '1']);
    assert.equal(card.batch, landed);
    assert.equal(card.column, 'checking');
  }
}));

test('a tag or series named like a card label (phase-2) is still a tag where no card carries that label', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['add', 'a card', '--c', '[see] it shows', '--area', 'a', '--tags', 'phase-2', '--words', 'w']);
  e.ok(['series', 'phase-2', '--title', 'the second phase', '--c', '[owner] the owner likes it', '--words', 'w']);
  e.ok(['tick', 'phase-2', '--words', 'it is fine']);
  e.ok(['decide', 'hold the old style until the second phase is done', '--scope', 'area:a', '--until', 'phase-2', '--words', 'w']);
  assert.match(e.run(['show', 'phase-2']).all, /there is no card phase-2/);
}));

test('two clones that wrote one file differently stop the sync loudly with the file named; the digests and the page say the record stands unsynced and since when', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  fs.copyFileSync(path.join(one.m.dir, '.minions', 'local', 'writer'), path.join(two.m.dir, '.minions', 'local', 'writer'));
  const writer = fs.readFileSync(path.join(one.m.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  one.m.ok(['add', 'card of one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  two.m.ok(['add', 'card of two', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  one.m.ok(['sync']);
  const before = snapshot(two.dir);
  const stopped = two.m.run(['sync']);
  assert.notEqual(stopped.code, 0);
  const file = `events/${writer}.jsonl`;
  assert.match(stopped.all, new RegExp(`sync stopped: two clones wrote ${file} differently; the working copy of .* is untouched`));
  assert.match(stopped.all, /two clones of the record share one writer id/);
  assert.deepEqual(snapshot(two.dir), before);

  const state = () => JSON.parse(fs.readFileSync(path.join(two.m.dir, '.minions', 'local', 'sync.json'), 'utf8'));
  const since = state().since;
  assert.match(since, /^\d{4}-\d\d-\d\dT/);
  const why = `two clones wrote ${file} differently`;
  assert.match(two.m.ok(['next']), new RegExp(`^record unsynced since ${since}: ${why} +→ .*sync$`, 'm'));
  assert.match(two.m.ok(['owner']), new RegExp(`^the record stands unsynced since ${since}: ${why}`, 'm'));
  assert.equal(two.m.json(['owner']).unsynced.since, since);
  await served(two.m.dir, async (get) => {
    const s = JSON.parse((await get('state')).text);
    assert.deepEqual(s.board.unsynced, { since, why, file, at: s.board.unsynced.at });
  });
  assert.match(two.m.run(['sync']).all, /sync stopped/);
  assert.equal(state().since, since);
}));

test('a sync that cannot reach the remote stands unsynced until one goes through', withEnv({ git: false }, (e) => {
  const { one, origin } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  fs.renameSync(origin, origin + '.away');
  assert.match(one.m.run(['sync']).all, /sync stopped: fetching minions-record\/\w+ from origin failed/);
  assert.match(one.m.ok(['next']), /^record unsynced since /m);
  fs.renameSync(origin + '.away', origin);
  assert.match(one.m.ok(['sync']), /pushed to origin$/m);
  assert.doesNotMatch(one.m.ok(['next']), /unsynced/);
  assert.equal(one.m.json(['owner']).unsynced, null);
}));

test('a git failure the sync did not expect stops it as unsynced, says what git said, and the next sync goes through', withEnv({ git: false }, (e) => {
  const { one, line } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  one.m.ok(['add', 'a card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const lock = path.join(one.dir, '.git', 'refs', ...line.split('/')) + '.lock';
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  fs.writeFileSync(lock, '');
  const r = one.m.run(['sync']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /sync stopped: git failed: .*lock/);
  assert.doesNotMatch(r.all, /internal error/);
  assert.match(one.m.ok(['next']), /^record unsynced since .*git failed/m);
  fs.rmSync(lock);
  assert.match(one.m.ok(['sync']), /pushed to origin$/m);
  assert.doesNotMatch(one.m.ok(['next']), /unsynced/);
}));

test('syncs of one clone started at the same moment run one after another and all go through', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  const env = e.env({});
  delete env.MINIONS_WORKTREES;
  const sync = (dir) => new Promise((resolve) => {
    const c = spawn(process.execPath, [SCRIPT, 'sync'], { cwd: dir, env });
    let all = '';
    c.stdout.on('data', (d) => (all += d));
    c.stderr.on('data', (d) => (all += d));
    c.on('close', (code) => resolve({ code, all }));
  });
  for (let round = 0; round < 3; round++) {
    one.m.ok(['add', `one ${round}`, '--c', '[run] there', '--area', 'a', '--words', 'w']);
    two.m.ok(['add', `two ${round}`, '--c', '[run] there', '--area', 'b', '--words', 'w']);
    const rs = await Promise.all([sync(one.m.dir), sync(one.m.dir), sync(two.m.dir), sync(two.m.dir)]);
    for (const r of rs) assert.equal(r.code, 0, r.all);
  }
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  one.m.ok(['sync']);
  sameBoard(one.m, two.m);
  assert.equal(one.m.json(['list', 'cards']).cards.length, 6);
}));

test('a sync leaves the repository\'s record of its last fetch as another session\'s fetch left it', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'a card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['sync']);
  git(two.dir, 'fetch', '-q', 'origin', 'main');
  const file = path.join(two.dir, '.git', 'FETCH_HEAD');
  const before = fs.readFileSync(file, 'utf8');
  assert.match(two.m.ok(['sync']), /took in/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
}));

test('another session that stashes its own work rolls the clone\'s event file back: the board keeps every event, new events take fresh ids, and sync goes on', withEnv({ git: false }, (e) => {
  const { one, two, line } = world(e, ['one', 'two'], { tracked: true });
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'filed before the stash', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['sync']);
  write(one.dir, 'notes.md', 'another session\'s half-done note\n');
  git(one.dir, 'add', 'notes.md');
  git(one.dir, 'stash', 'push', '-q', '-m', 'another session puts its work aside');
  const writer = fs.readFileSync(path.join(one.m.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  const folder = path.join(one.m.dir, '.minions', 'events', `${writer}.jsonl`);
  assert.doesNotMatch(fs.readFileSync(folder, 'utf8'), /filed before the stash/);
  const titles = () => one.m.json(['list', 'cards']).cards.map((c) => c.title).sort();
  assert.deepEqual(titles(), ['filed before the stash']);
  one.m.ok(['add', 'filed after the stash', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  assert.match(one.m.ok(['sync']), /pushed to origin$/m);
  const onLine = git(one.dir, 'show', `refs/${line}:events/${writer}.jsonl`).split('\n').map((l) => JSON.parse(l).id);
  assert.equal(new Set(onLine).size, onLine.length, 'no id is used twice');
  assert.deepEqual(titles(), ['filed after the stash', 'filed before the stash']);
  two.m.ok(['sync']);
  assert.deepEqual(two.m.json(['list', 'cards']).cards.map((c) => c.title).sort(), ['filed after the stash', 'filed before the stash']);
  git(one.dir, 'checkout', '-q', '--', '.');
  git(one.dir, 'stash', 'pop', '-q');
  assert.equal(fs.readFileSync(path.join(one.dir, 'notes.md'), 'utf8'), 'another session\'s half-done note\n');
}));

test('the hub runs sync for the shared boards it holds, on the period it is given, so a clone sees what another one filed', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  e.ok(['hub', 'find', 'add', path.join(e.base, 'two', 'Workspace', 'Topics', '*')], { cwd: e.base, env: ENV });
  const { server } = makeHub({ env: e.env(ENV), syncEvery: 300 });
  try {
    one.m.ok(['add', 'filed on one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
    one.m.ok(['sync']);
    const seen = () => two.m.json(['list', 'cards']).cards.map((c) => c.title);
    const until = Date.now() + PATIENCE;
    while (!seen().includes('filed on one') && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(seen(), ['filed on one']);
    assert.equal(git(two.dir, 'status', '--porcelain'), '');
  } finally {
    server.close();
  }
}));

test('a background sync of the hub that hangs is stopped after its time limit: the board stands unsynced with why, nothing it started runs on, and the next period carries the board again', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  const pids = path.join(e.base, 'ssh-pids');
  const ssh = script(e, 'ssh.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`);
  const url = git(two.dir, 'remote', 'get-url', 'origin');
  git(two.dir, 'remote', 'set-url', 'origin', 'ssh://nowhere.invalid/repo.git');
  git(two.dir, 'config', 'core.sshCommand', ssh);
  e.ok(['hub', 'find', 'add', path.join(e.base, 'two', 'Workspace', 'Topics', '*')], { cwd: e.base, env: ENV });
  let limit = 2000;
  const { server } = makeHub({ env: e.env(ENV), syncEvery: 300, syncLimit: () => limit });
  const wait = async (ok) => {
    const until = Date.now() + PATIENCE;
    while (!ok() && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
    return ok();
  };
  try {
    const stopped = /^record unsynced since \S+: the sync gave no answer within 2 s and was stopped/m;
    assert.ok(await wait(() => stopped.test(two.m.ok(['next']))), 'the hung sync shows on the board');
    const alive = (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    const started = fs.readFileSync(pids, 'utf8').split('\n').filter(Boolean).map(Number);
    assert.ok(started.length >= 1);
    assert.ok(await wait(() => !started.some(alive)), 'nothing the stopped sync started runs on');

    limit = PATIENCE;
    git(two.dir, 'remote', 'set-url', 'origin', url);
    one.m.ok(['add', 'filed on one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
    one.m.ok(['sync']);
    const seen = () => two.m.json(['list', 'cards']).cards.map((c) => c.title);
    assert.ok(await wait(() => seen().includes('filed on one')), 'the next period carries the board');
    assert.ok(await wait(() => !/record unsynced/.test(two.m.ok(['next']))));
  } finally {
    server.close();
  }
}));

test('sync refuses a local record and a repository with no remote', withEnv({ git: true }, (e) => {
  e.ok(['init', 'local board', '--words', 'go']);
  assert.match(e.run(['sync']).all, /the record is local: only a shared record travels through git/);
  const other = makeRepo(path.join(e.base, 'other'));
  const m = at(e, other);
  m.ok(['init', 'shared, no remote', '--shared', '--words', 'go']);
  assert.match(m.run(['sync']).all, /has no remote to carry the record through/);
}));

async function served(root, fn) {
  const { server } = makeServer(root);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  const get = async (p) => {
    const r = await fetch(new URL(p, base));
    return { status: r.status, text: await r.text() };
  };
  try {
    await fn(get);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

test('pictures and run logs travel with sync: the other clone shows the log and the picture, also when both clones attached a picture of one name to one card', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'the card', '--c', '[see] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['run', 'hello', '--cmd', 'node -e "console.log(42 * 1000 + 17)"']);
  write(e.base, 'from one/shot.txt', 'the picture of one');
  write(e.base, 'from two/shot.txt', 'the picture of two');
  one.m.ok(['exhibit', '1', path.join(e.base, 'from one', 'shot.txt'), '--caption', 'one']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.match(two.m.ok(['log', 'R1']), /^42017$/m);
  two.m.ok(['exhibit', '1', path.join(e.base, 'from two', 'shot.txt'), '--caption', 'two']);
  two.m.ok(['sync']);
  one.m.ok(['sync']);
  for (const m of [one.m, two.m]) {
    await served(m.dir, async (get) => {
      const card = JSON.parse((await get('state?card=1')).text).card;
      const shown = {};
      for (const x of card.exhibits) shown[x.caption] = (await get(x.url)).text;
      assert.deepEqual(shown, { one: 'the picture of one', two: 'the picture of two' });
      assert.match((await get('log/R1')).text, /^42017$/m);
    });
  }
  assert.equal(git(one.dir, 'status', '--porcelain', '--untracked-files=all', '--', TOPIC.join('/')).split('\n').filter((l) => !/\.minions\/events\//.test(l) && l).length, 0);
}));

test('probe files travel with sync: a probe registered on one clone runs on the other from what sync brought, without a commit of its file', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'make a', '--c', '[run] works', '--area', 'a', '--words', 'w']);
  write(one.m.dir, '.minions/probes/x/has-a.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('a.txt') ? 0 : 1);\n");
  assert.match(one.m.ok(['probe', '1', 'node {probes}/x/has-a.mjs']), /P1 guards card 1: red now/);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.ok(!fs.existsSync(path.join(two.m.dir, '.minions', 'probes', 'x', 'has-a.mjs')));
  const opened = two.m.ok(['dispatch', '1', '--here']).match(/^(B[\w-]+) open/m)[1];
  commit(two.dir, 'b.txt', 'b\n', '1: wrong file');
  assert.match(two.m.ok(['report', opened, '--done', 'all']), new RegExp(`${opened} back to you: P1 still fails`));
  commit(two.dir, 'a.txt', 'a\n', '1: a');
  assert.match(two.m.ok(['report', opened, '--done', 'all']), new RegExp(`${opened} landed at .* · probes 1/1`));
  assert.ok(!fs.existsSync(path.join(two.m.dir, '.minions', 'probes', 'x', 'has-a.mjs')), 'sync wrote nothing into the working copy');
}));

test('the files a probe file imports beside it travel with it, and a change to one of them is a change to the probe', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'make a', '--c', '[run] works', '--area', 'a', '--words', 'w']);
  write(one.m.dir, '.minions/probes/lib/files.mjs', "import fs from 'node:fs';\nexport const has = (f) => fs.existsSync(f);\n");
  write(one.m.dir, '.minions/probes/x/shared.mjs', "export { has } from '../lib/files.mjs';\n");
  write(one.m.dir, '.minions/probes/x/has-a.mjs', "import { has } from './shared.mjs';\nconst { name } = await import(\"./name.mjs\");\nprocess.exit(has(name) ? 0 : 1);\n");
  write(one.m.dir, '.minions/probes/x/name.mjs', "export const name = 'a.txt';\n");
  write(one.m.dir, '.minions/probes/x/unused.mjs', 'export {};\n');
  assert.match(one.m.ok(['probe', '1', 'node {probes}/x/has-a.mjs']), /P1 guards card 1: red now/);
  const evDir = path.join(one.m.dir, '.minions', 'events');
  const events = () => fs.readdirSync(evDir).flatMap((f) => fs.readFileSync(path.join(evDir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
  const p = events().find((x) => x.do === 'probe.add');
  assert.deepEqual(p.files.map((f) => f.path).sort(), ['lib/files.mjs', 'x/has-a.mjs', 'x/name.mjs', 'x/shared.mjs']);
  const helper = path.join(one.m.dir, '.minions', 'probes', 'lib', 'files.mjs');
  const kept = fs.readFileSync(helper, 'utf8');
  fs.writeFileSync(helper, 'export const has = () => true;\n');
  assert.equal(tamperedFile(one.m.dir, p), 'lib/files.mjs');
  fs.writeFileSync(helper, kept);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  const opened = two.m.ok(['dispatch', '1', '--here']).match(/^(B[\w-]+) open/m)[1];
  commit(two.dir, 'a.txt', 'a\n', '1: a');
  assert.match(two.m.ok(['report', opened, '--done', 'all']), new RegExp(`${opened} landed at .* · probes 1/1`));
}));

test('a probe registered before the files it imports were recorded gets them at the next sync of the clone that registered it, and then runs on the other', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'make a', '--c', '[run] works', '--area', 'a', '--words', 'w']);
  write(one.m.dir, '.minions/probes/x/helper.mjs', "import fs from 'node:fs';\nexport const has = (f) => fs.existsSync(f);\n");
  write(one.m.dir, '.minions/probes/x/has-a.mjs', "import { has } from './helper.mjs';\nprocess.exit(has('a.txt') ? 0 : 1);\n");
  one.m.ok(['probe', '1', 'node {probes}/x/has-a.mjs']);
  const evDir = path.join(one.m.dir, '.minions', 'events');
  for (const f of fs.readdirSync(evDir)) {
    const file = path.join(evDir, f);
    const lines = fs.readFileSync(file, 'utf8').split('\n').map((l) => {
      if (!l.includes('"probe.add"')) return l;
      const ev = JSON.parse(l);
      return JSON.stringify({ ...ev, files: ev.files.filter((x) => x.path === 'x/has-a.mjs') });
    });
    fs.writeFileSync(file, lines.join('\n'));
  }
  assert.match(one.m.ok(['sync']), /^P1 now travels with the files it imports: x\/helper\.mjs$/m);
  assert.doesNotMatch(one.m.ok(['sync']), /now travels/);
  assert.doesNotMatch(two.m.ok(['sync']), /now travels/);
  const opened = two.m.ok(['dispatch', '1', '--here']).match(/^(B[\w-]+) open/m)[1];
  commit(two.dir, 'a.txt', 'a\n', '1: a');
  assert.match(two.m.ok(['report', opened, '--done', 'all']), new RegExp(`${opened} landed at .* · probes 1/1`));
}));

test('the page on a clone that does not drive adds a card that answers with its label, jumps to it, opens it by the label and sorts it after the numbers', withEnv({ git: false }, async (e) => {
  const { two } = world(e);
  two.m.ok(['sync']);
  const html = fs.readFileSync(path.join(path.dirname(SCRIPT), 'page', 'index.html'), 'utf8');
  const lineOf = (start) => html.split('\n').find((l) => l.trim().startsWith(start));
  const page = new Function(`${lineOf('const CARD_LABEL = ')}\n${lineOf('const cno = ')}\n${lineOf('const byCardNo = ')}\n${lineOf('const num = (r) => ')}\nreturn { cno, byCardNo, num };`)();
  const { server, token } = makeServer(two.m.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  try {
    const r = await (await fetch(new URL('act', base), { method: 'POST', headers: { 'content-type': 'application/json', 'x-minions-token': token }, body: JSON.stringify({ do: 'add', title: 'added on the page', c: [{ text: 'it shows', by: 'see' }], area: 'a', words: 'w' }) })).json();
    assert.ok(r.ok, JSON.stringify(r));
    const label = page.num(r);
    assert.match(String(label), /^[a-z][a-z0-9-]*-1$/, r.said);
    const route = `#/board/${encodeURIComponent(label)}`.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    assert.equal(page.cno(route[1]), label);
    const card = JSON.parse(await (await fetch(new URL(`state?card=${encodeURIComponent(label)}`, base))).text()).card;
    assert.equal(card.title, 'added on the page');
    assert.deepEqual([label, 12, 3].sort(page.byCardNo), [3, 12, label]);
  } finally {
    server.closeAllConnections?.();
    await new Promise((res) => server.close(res));
  }
}));

test('with deliver pr the driving clone lands a merged pull request of a batch another clone opened, also one it has to check again; that clone removes the checkout and branch of each at its next sync unless they hold work', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  const origin = path.join(e.base, 'code.git');
  git(e.base, 'clone', '-q', '--bare', makeRepo(path.join(e.base, 'code')), origin);
  const apiMac = clone(origin, path.join(e.base, 'mac api'));
  const apiGaia = clone(origin, path.join(e.base, 'gaia api'));
  const forge = clone(origin, path.join(e.base, 'forge'));
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['set', 'deliver', 'pr', '--words', 'through pull requests']);
  mac.ok(['set', 'worktrees', '{repo}.trees/{name}', '--words', 'there']);
  mac.ok(['repo', 'add', 'api', apiMac]);
  gaia.ok(['repo', 'add', 'api', apiGaia]);
  for (const name of ['page', 'style', 'menu']) mac.ok(['add', name, '--c', '[run] green', '--area', name, '--repo', 'api', '--words', 'w']);
  const opened = [];
  for (const [i, name] of ['page', 'style', 'menu'].entries()) {
    const wt = mac.ok(['dispatch', String(i + 1)]).match(/^B\d+ open: .* · (.+)$/m)[1];
    commitFile(wt, `${name}.txt`, `${name}\n`, `${i + 1}: ${name}`);
    e.ok(['report', `B${i + 1}`, '--done', 'all'], { cwd: wt, env: { ...ENV, MINIONS_HOME: path.join(e.base, 'home of Mac') } });
    mac.ok(['pr', `B${i + 1}`, `https://forge.example/pull/${i + 1}`]);
    const branch = git(wt, 'branch', '--show-current');
    git(apiMac, 'push', '-q', 'origin', branch);
    opened.push({ wt, branch });
  }
  const merged = (branch) => {
    git(forge, 'fetch', '-q', 'origin');
    git(forge, 'merge', '--no-ff', '-q', '-m', `Merge ${branch}`, `origin/${branch}`);
    git(forge, 'push', '-q', 'origin', 'main');
  };
  mac.ok(['sync']);
  gaia.ok(['sync']);
  assert.doesNotMatch(gaia.ok(['next']), /another clone/);

  merged(opened[0].branch);
  assert.match(gaia.ok(['next']), /land B1/);
  const first = gaia.ok(['land', 'B1']);
  assert.match(first, /^B1 landed at /m);
  assert.doesNotMatch(first, /checked again|checked on/);
  assert.match(first, /its checkout .* and its branch stay on Mac/);
  assert.ok(fs.existsSync(opened[0].wt) && git(apiMac, 'branch', '--list', opened[0].branch));

  merged(opened[1].branch);
  const second = gaia.ok(['land', 'B2']);
  assert.match(second, /moved since the check: checked again/);
  assert.match(second, /^B2 landed at /m);
  assert.equal(git(apiGaia, 'worktree', 'list').split('\n').length, 1);

  git(apiGaia, 'fetch', '-q', 'origin');
  const early = gaia.run(['land', 'B3']);
  assert.match(early.all, /B3 not landed: origin\/main at [0-9a-f]+ does not hold its work yet/);
  merged(opened[2].branch);
  gaia.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', '--words', 'a runner']);
  gaia.ok(['engine', 'on', '--words', 'drive it from gaia']);
  assert.match(gaia.ok(['_engine', '--once']), /B3 landed at /);
  assert.equal(gaia.json(['show', 'B3']).state, 'landed');

  fs.writeFileSync(path.join(opened[1].wt, 'scratch.txt'), 'kept\n');
  gaia.ok(['sync']);
  const back = mac.ok(['sync']);
  assert.match(back, /^B1 landed from another clone: its checkout .* and branch .* removed here$/m);
  assert.match(back, /^B3 landed from another clone: its checkout .* and branch .* removed here$/m);
  assert.match(back, /^B2 landed from another clone; its checkout .* stay here, holding uncommitted changes \(scratch\.txt\): take what you need, then git -C /m);
  for (const i of [0, 2]) assert.ok(!fs.existsSync(opened[i].wt) && !git(apiMac, 'branch', '--list', opened[i].branch));
  assert.ok(fs.existsSync(opened[1].wt) && git(apiMac, 'branch', '--list', opened[1].branch));
  assert.doesNotMatch(mac.ok(['sync']), /B[13] landed from another clone/);
}));

test('the line drops the pictures, run logs and probe files of finished and retired things once they are older than sync.keep, and keeps what is still live', withEnv({ git: false }, async (e) => {
  const { one, two, line } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'finished card', '--c', '[see] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['add', 'open card', '--c', '[see] there', '--area', 'b', '--words', 'w']);
  write(e.base, 'old.txt', 'picture of the finished card');
  write(e.base, 'new.txt', 'picture of the open card');
  one.m.ok(['exhibit', '1', path.join(e.base, 'old.txt')]);
  one.m.ok(['exhibit', '2', path.join(e.base, 'new.txt')]);
  one.m.ok(['run', 'hello', '--cmd', 'node -e "console.log(1)"']);
  write(one.m.dir, '.minions/probes/x/p.mjs', 'process.exit(1);\n');
  one.m.ok(['probe', '2', 'node {probes}/x/p.mjs']);
  one.m.ok(['sync']);
  const files = () => lineFiles(one.dir, `refs/${line}`).filter((f) => f.startsWith('files/'));
  const sha = (text) => `files/${crypto.createHash('sha256').update(text).digest('hex')}`;
  const finished = sha('picture of the finished card');
  const open = sha('picture of the open card');
  const probe = sha('process.exit(1);\n');
  const before = files();
  assert.ok([finished, open, probe].every((f) => before.includes(f)));
  assert.ok(before.length > 3, 'the run logs travel too');

  one.m.ok(['done', '1', '--note', 'built', '--words', 'w']);
  one.m.ok(['see', '1', '--note', 'looked', '--by', 'someone']);
  one.m.ok(['sync']);
  assert.deepEqual(files(), before, 'younger than sync.keep, everything stays');

  one.m.ok(['set', 'sync.keep', '0', '--words', 'nothing old']);
  one.m.ok(['sync']);
  assert.deepEqual(files().sort(), [open, probe].sort());
  const tip = git(one.dir, 'rev-parse', `refs/${line}`);
  one.m.ok(['sync']);
  assert.equal(git(one.dir, 'rev-parse', `refs/${line}`), tip, 'a dropped file is not carried again');

  two.m.ok(['sync']);
  two.m.ok(['sync']);
  one.m.ok(['sync']);
  assert.deepEqual(files().sort(), [open, probe].sort());
  assert.deepEqual(lineFiles(two.dir, `refs/${line}`).filter((f) => f.startsWith('files/')).sort(), [open, probe].sort());

  one.m.ok(['probe', 'retire', 'P1', '--why', 'gone', '--words', 'w']);
  one.m.ok(['drop', '2', '--why', 'not needed', '--words', 'w']);
  one.m.ok(['sync']);
  assert.deepEqual(files(), []);
  await served(one.m.dir, async (get) => {
    const card = JSON.parse((await get('state?card=1')).text).card;
    assert.equal((await get(card.exhibits[0].url)).text, 'picture of the finished card', 'the clone that made it keeps its own copy');
  });
}));

test('a shared record leaves the working copy clean after sync, and a clone made from it reads the board after its first sync', withEnv({ git: false }, (e) => {
  const w = world(e, ['one']);
  const { one, origin } = w;
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'a card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const synced = one.m.ok(['sync']);
  assert.doesNotMatch(synced, /still tracks/);
  assert.equal(git(one.dir, 'status', '--porcelain', '--untracked-files=all'), '');
  assert.equal(git(one.dir, 'ls-files', '--', [...TOPIC, '.minions', 'events'].join('/')), '');

  const dir = clone(origin, path.join(e.base, 'late', 'Workspace'));
  const late = at(e, path.join(dir, ...TOPIC));
  for (const args of [['next'], ['add', 'too early', '--c', '[run] there', '--area', 'b', '--words', 'w']]) {
    const r = late.run(args);
    assert.notEqual(r.code, 0);
    assert.match(r.all, /this clone has not synced the record yet[\s\S]*do: minions sync/);
  }
  late.ok(['sync']);
  assert.deepEqual(late.json(['list', 'cards']).cards.map((c) => c.title), ['a card']);
  late.ok(['add', 'filed on the new clone', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  late.ok(['sync']);
  assert.equal(git(dir, 'status', '--porcelain', '--untracked-files=all'), '');
  one.m.ok(['sync']);
  assert.equal(one.m.json(['list', 'cards']).cards.length, 2);
  assert.equal(git(one.dir, 'status', '--porcelain', '--untracked-files=all'), '');
}));

test('a first sync before anyone pushed the record says what is missing and records nothing', withEnv({ git: false }, (e) => {
  const { one, two } = world(e, ['one', 'two'], { join: false });
  const r = two.m.run(['sync']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /origin holds no minions-record\/\w+ yet: the clone that started the board has to push it/);
  assert.ok(!fs.existsSync(path.join(two.m.dir, '.minions', 'events')));
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.equal(two.m.json(['board']).board.goal, 'shared topic');
}));

test('a shared record whose events git still tracks is told how to stop tracking them', withEnv({ git: false }, (e) => {
  const { one, line } = world(e, ['one'], { tracked: true });
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  assert.match(one.m.ok(['sync']), new RegExp(`^the repository still tracks this record's events, .*write ${line.split('/')[1]} to `, 'm'));
}));

test('a board whose events git tracked keeps every clone\'s events when they stop being tracked: a new clone reads them all after its first sync', withEnv({ git: false }, (e) => {
  const w = world(e, ['one', 'two'], { tracked: true });
  const { one, two, origin, line } = w;
  two.m.ok(['add', 'filed on two, never synced there', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  git(two.dir, 'add', '--', TOPIC.join('/'));
  git(two.dir, 'commit', '-q', '-m', 'two writes the board');
  git(two.dir, 'push', '-q');
  git(one.dir, 'pull', '-q', '--no-rebase');
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  const rec = path.join(one.m.dir, '.minions');
  fs.writeFileSync(path.join(rec, 'loop'), `${line.split('/')[1]}\n`);
  fs.writeFileSync(path.join(rec, '.gitignore'), 'local/\n/events/\n');
  git(rec, 'rm', '-r', '-q', '--cached', 'events');
  git(one.dir, 'add', '--', TOPIC.join('/'));
  git(one.dir, 'commit', '-q', '-m', 'events leave git');
  git(one.dir, 'push', '-q');
  const dir = clone(origin, path.join(e.base, 'late', 'Workspace'));
  const late = at(e, path.join(dir, ...TOPIC));
  late.ok(['sync']);
  assert.deepEqual(late.json(['list', 'cards']).cards.map((c) => c.title), ['filed on two, never synced there']);
  assert.equal(git(dir, 'status', '--porcelain', '--untracked-files=all'), '');
}));
