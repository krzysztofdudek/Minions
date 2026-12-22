import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as helper from '../board.mjs';

const { withEnv, commitFile, script, wtOf } = helper;

function work(e, card, file = 'a.txt') {
  const out = e.ok(['dispatch', String(card)]);
  const wt = wtOf(out);
  commitFile(wt, file, 'a\n', 'the work');
  return e.ok(['report', out.match(/^(B\d+) open/m)[1], '--done', 'all'], { cwd: wt });
}

test('a board of the tests is the one init makes: it refuses a card of the product with words of its own, and its helper hands on nothing that files past the commands or writes into a record', withEnv({}, (e) => {
  assert.match(e.board('a shop that sells'), /^goal: a shop that sells$/m);
  let refused;
  assert.equal(e.wrote(() => { refused = e.run(['add', 'a till', '--c', '[see] a till', '--words', 'w']); }), false);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /a card that changes the product holds no text of its own/);
  assert.equal(e.older, undefined);
  for (const name of ['agreedBySession', 'ruledByLead', 'beforeTracing', 'trackEvents', 'yesterday', 'olderRecordCard', 'Env']) assert.ok(!(name in helper), name);
}));

test('a card of the tests is Ready and brings the code to the criteria of a requirement the owner agreed, and every such requirement hangs under the one top of its board', withEnv({}, (e) => {
  e.board();
  const till = e.card('a till', ['[see] it opens', '[see] it closes'], ['--area', 'shop']);
  const door = e.leaf('a door');
  const card = e.thing(till);
  assert.equal(card.column, 'ready');
  assert.equal(card.area, 'shop');
  assert.deepEqual(card.brings.map((x) => x.criteria), [[1, 2]]);
  const [leaf] = card.brings.map((x) => x.requirement);
  assert.equal(e.thing(leaf).title, 'a till');
  assert.equal(e.thing(leaf).stage, 'agreed');
  assert.equal(e.thing(door).stage, 'agreed');
  assert.deepEqual(e.thing(door).links.from, e.thing(leaf).links.from);
  assert.equal(e.thing(door).links.from.length, 1);
}));

test('a matter of the tests keeps its own words and names no requirement, on a board of a repository and in a plain folder', withEnv({}, (e) => {
  const folder = path.join(e.base, 'notes');
  fs.mkdirSync(folder);
  for (const opts of [{}, { cwd: folder }]) {
    e.board('g', [], opts);
    const matter = e.thing(e.matter('what we found', [], opts), opts);
    assert.equal(matter.title, 'what we found');
    assert.equal(matter.column, 'ready');
    assert.deepEqual(matter.links.from, []);
    assert.equal(e.thing(e.matter('call them', ['--for', 'owner'], opts), opts).title, 'call them');
  }
}));

test('on a board that reports its tests as passed a landed card with a [run] criterion is done, and the check a test gives still decides what lands', withEnv({}, (e) => {
  e.board('g', e.passing(script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('red.txt') ? 1 : 0);\n")));
  const good = e.card('a till', ['[run] it opens', '[run] it closes']);
  assert.match(work(e, good), /B1 landed at/);
  assert.equal(e.thing(good).column, 'done');
  const bad = e.card('a door', '[run] it opens');
  assert.match(work(e, bad, 'red.txt'), /B2 back to you: landing check fast RED/);
  assert.equal(e.thing(bad).column, 'doing');
}));

test('a call that changes the record is told from one that reads it, is refused, or writes only what this machine keeps for itself, on a local and on a shared board', withEnv({}, async (e) => {
  const shared = path.join(e.base, 'shared');
  helper.makeRepo(shared);
  for (const [flags, opts] of [[[], {}], [['--shared'], { cwd: shared }]]) {
    assert.equal(e.wrote(() => e.board('g', flags, opts), opts), true);
    const card = e.card('a till', '[see] ok', [], opts);
    assert.equal(e.wrote(() => e.thing(card, opts), opts), false);
    assert.equal(e.wrote(() => e.run(['drop', '99', '--why', 'gone'], opts), opts), false);
    assert.equal(e.wrote(() => fs.writeFileSync(path.join(opts.cwd ?? e.dir, '.minions', 'local', 'note.txt'), 'mine'), opts), false);
    assert.equal(e.wrote(() => e.ok(['edit', String(card), '--area', 'shop'], opts), opts), true);
    assert.equal(await e.wrote(async () => { await null; e.ok(['edit', String(card), '--area', 'yard'], opts); }, opts), true);
  }
}));

test('whether a call wrote is answered for every board of the test, a clone\'s and one in a folder the test made among them, and a command run outside the test\'s folder is refused aloud', withEnv({}, async (e) => {
  const other = path.join(e.base, 'other');
  helper.makeRepo(other);
  const folder = path.join(e.base, 'deep', 'notes');
  fs.mkdirSync(folder, { recursive: true });
  e.board();
  const boards = [{ cwd: other }, { cwd: folder }];
  for (const opts of boards) e.board('g', [], opts);
  for (const opts of boards) {
    const card = e.matter('call them', [], opts);
    assert.equal(e.wrote(() => e.thing(card, opts)), false);
    assert.equal(e.wrote(() => e.ok(['edit', String(card), '--area', 'shop'], opts)), true);
    assert.equal(await e.wrote(async () => { await null; e.ok(['edit', String(card), '--area', 'yard'], opts); }), true);
  }
  const clone = path.join(e.base, 'clone');
  helper.cloneRepo(other, clone);
  assert.equal(e.wrote(() => e.board('g', [], { cwd: clone })), true);
  const outside = helper.tmpDir();
  try {
    assert.throws(() => e.wrote(() => e.run(['board'], { cwd: outside })), /cannot tell what minions board wrote/);
    assert.throws(() => e.wrote(() => e.run(['--root', outside, 'board'])), /cannot tell what/);
    await assert.rejects(e.wrote(async () => { await null; e.run(['board'], { cwd: outside }); }), /cannot tell what/);
    assert.equal(e.run(['board'], { cwd: outside }).code, 1);
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
  }
}));
