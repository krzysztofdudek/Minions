import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, wtOf } from '../board.mjs';
import { owner, board, numberOf, leaf, card, commit, land, takeOut, met, wayOf, see, prove, forgetful, answers, twoProofs } from '../Criteria kit.mjs';
import { asking } from '../Random orders kit.mjs';
import { cardsToOpen } from '../../lib/opens.mjs';

test('With nothing but the present state, each criterion reads met or not met with the result, the commit and the day, and a release lists what is new, changed, fixed and removed since the last version.', withEnv({}, (e) => {
  board(e);
  const exports = leaf(e, 'the list exports', '[run:slow] the export passes');
  const prints = leaf(e, 'the list prints', '[run:slow] the print passes');
  const opens = leaf(e, 'the list opens', '[see] the list opens');
  const fades = leaf(e, 'the list fades', '[run:slow] the fade passes');
  for (const [no, name] of [[exports, 'export'], [prints, 'print'], [fades, 'fade']]) {
    e.ok(['probe', String(no), '--test', name, '--criterion', '1']);
    land(e, card(e, `${no}.1`), `${name}.txt`);
  }
  const opened = card(e, `${opens}.1`);
  land(e, opened, 'open.txt');
  prove(e);
  see(e, opened);
  owner(e, 'release', '0.1.0', '--write');
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-qm', 'version 0.1.0');
  const first = answers(asking(e));
  assert.deepEqual(answers(forgetful(e)), first);
  assert.deepEqual(first.worked, { 1: null, [exports]: '0.1.0', [prints]: '0.1.0', [opens]: '0.1.0', [fades]: '0.1.0' });
  assert.deepEqual(first.lists, { added: [], changed: [], fixed: [], removed: [] });

  const wider = card(e, `${exports}.1`);
  owner(e, 'edit', String(exports), '--replace-c', '[run:slow] every export passes', '--with', String(wider));
  owner(e, 'retire', String(fades), '--in', 'C1');
  land(e, wider, 'export-2.txt');
  e.ok(['probe', String(exports), '--test', 'export', '--criterion', '1', '--why', 'it goes over every list']);
  takeOut(e, 'print.txt');
  prove(e);
  const broken = numberOf(owner(e, 'add', '--kind', 'defect', '--under', `${prints}.1`, '--test', 'print'));
  land(e, broken, 'print-2.txt');
  const sorts = leaf(e, 'the list sorts', '[run:slow] the sort passes');
  e.ok(['probe', String(sorts), '--test', 'sort', '--criterion', '1']);
  land(e, card(e, `${sorts}.1`), 'sort.txt');
  prove(e);
  takeOut(e, 'sort.txt');
  prove(e);

  const now = answers(asking(e));
  assert.deepEqual(answers(forgetful(e)), now);
  assert.deepEqual(now.lists, { added: [sorts], changed: [exports], fixed: [prints], removed: [fades] });
  const [run] = now.criteria[exports];
  assert.equal(run.met, true);
  assert.match(e.ok(['show', String(exports)]), new RegExp(`proven on the target on ${run.since.day} at ${run.since.commit.slice(0, 7)}`));
  assert.match(e.ok(['show', String(exports)]), new RegExp(`passed in R${run.result} on the target`));
  const [look] = now.criteria[opens];
  assert.deepEqual([look.met, look.result, !!look.since.commit], [true, 'tester', true]);
  const [gone] = now.criteria[sorts];
  assert.deepEqual([gone.met, gone.lostAt], [false, 'run']);
  assert.match(e.ok(['show', String(sorts)]), new RegExp(`in force, not met: \\[run\\] 1: "sort" gone in R${gone.broken}`));
}));

// a list that opens, and a change on its way that adds an export and a print; the export is named "export" before the change is in force
function changeOnItsWay(e) {
  board(e);
  const req = leaf(e, 'the list opens', '[see] the list opens');
  const [exports, prints] = [card(e, `${req}.1`), card(e, `${req}.1`)];
  owner(e, 'edit', String(req), '--add-c', '[run:slow] the export passes', '--add-c', '[see] the list prints', '--with', String(exports), '--with', String(prints));
  e.ok(['edit', String(exports), '--under', `${req}.2`]);
  e.ok(['edit', String(prints), '--under', `${req}.3`]);
  e.ok(['probe', String(req), '--test', 'export', '--criterion', '2', '--in', 'C1']);
  land(e, exports, 'export.txt');
  prove(e);
  return { req, exports, prints };
}

for (const [how, takeBack] of [
  ['reverted', (e) => owner(e, 'revert', 'B1', '--why', 'not this way')],
  ['returned', (e, no) => owner(e, 'return', String(no))],
]) {
  test(`a change does not come into force on a proof given before the card that brought its criterion was ${how} and dropped`, withEnv({}, (e) => {
    const { exports, prints } = changeOnItsWay(e);
    takeBack(e, exports);
    owner(e, 'drop', String(exports), '--why', 'no');
    e.ok(['done', String(prints), '--note', 'there']);
    assert.equal(wayOf(e), 'on its way');
    assert.match(e.ok(['show', 'C1']), /no card names the criterion "the export passes" of requirement \d+, and nothing proves it on the target yet/);
    if (how === 'reverted') commit(e, 'export-2.txt');
    prove(e);
    assert.equal(wayOf(e), 'in force', 'a proof given since brings it in');
  }));
}

test('a revert clears what the work proved also when the owner had returned and dropped its card before', withEnv({}, (e) => {
  const { no, both, reads } = twoProofs(e);
  owner(e, 'return', String(no));
  owner(e, 'drop', String(no), '--why', 'he takes it as it is');
  both();
  assert.deepEqual(reads(), [true, true]);
  owner(e, 'revert', 'B1', '--why', 'out after all');
  assert.deepEqual(reads(), [false, false]);
}));

test('a revert of the first landing of a card that landed again leaves the card landed, and a proof given after the revert meets its criteria', withEnv({}, (e) => {
  const { no, both, reads } = twoProofs(e);
  owner(e, 'return', String(no));
  land(e, no, 'export-2.txt');
  both();
  assert.match(owner(e, 'revert', 'B1', '--why', 'the first one'), new RegExp(`card ${no} stays landed by B2`));
  assert.deepEqual(reads(), [false, false], 'what was proven, was proven with the work taken off');
  assert.equal(e.json(['show', String(no)]).column, 'checking');
  both();
  assert.deepEqual(reads(), [true, true]);
}));

test('dropping a card that was done again takes nothing from the look given after it', withEnv({}, (e) => {
  board(e);
  const req = leaf(e, 'the list exports', '[see] a file comes out');
  const no = card(e, `${req}.1`);
  e.ok(['done', String(no), '--note', 'there']);
  owner(e, 'return', String(no));
  e.ok(['done', String(no), '--note', 'again']);
  assert.deepEqual(met(e, req), [false]);
  see(e, req);
  assert.deepEqual(met(e, req), [true]);
  owner(e, 'drop', String(no), '--why', 'no');
  assert.deepEqual(met(e, req), [true]);
  owner(e, 'reopen', String(no), '--why', 'back');
  assert.deepEqual(met(e, req), [true]);
}));

test('a revert of a batch clears also what the work of a card left out of its landing proved', withEnv({}, (e) => {
  board(e);
  const exports = leaf(e, 'the list exports', '[run:slow] the export passes');
  const opens = leaf(e, 'the list opens', '[see] it opens');
  e.ok(['probe', String(exports), '--test', 'export', '--criterion', '1']);
  const [part, whole, later] = [card(e, `${exports}.1`), card(e, `${opens}.1`), card(e, `${opens}.1`)];
  const wt = wtOf(e.ok(['dispatch', String(part), String(whole), '--worker', 'w']));
  commitFile(wt, 'export.txt', 'x\n', 'the export');
  commitFile(wt, 'open.txt', 'x\n', 'it opens');
  owner(e, 'edit', String(part), '--after', String(later));
  const file = path.join(e.base, 'report.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { [part]: { state: 'waiting' }, [whole]: { state: 'done', proof: 'opened it' } } }));
  assert.match(e.ok(['report', 'B1', '--file', file], { cwd: wt }), /^B1 landed at /m);
  prove(e);
  assert.deepEqual(met(e, exports), [true]);
  owner(e, 'revert', 'B1', '--why', 'no');
  assert.deepEqual(met(e, exports), [false]);
}));

test('a result from a checkout that lacks a revert the board knows proves nothing of the work taken back, however many commits of its own it has', withEnv({}, (e) => {
  const { run, both, reads } = twoProofs(e);
  const behind = git(e.dir, 'rev-parse', 'HEAD');
  owner(e, 'revert', 'B1', '--why', 'no');
  const now = git(e.dir, 'rev-parse', 'HEAD');
  git(e.dir, 'reset', '-q', '--hard', behind);
  for (const file of ['one.txt', 'two.txt', 'three.txt']) commit(e, file);
  prove(e);
  assert.deepEqual(met(e, run), [false]);
  git(e.dir, 'reset', '-q', '--hard', now);
  commit(e, 'export-2.txt');
  both();
  assert.deepEqual(reads(), [true, true], 'the result at the target is heard after the one from behind');
}));

test('a revert clears what its landing brought and not what the card names since, once the owner returned the card and it moved to another criterion', withEnv({}, (e) => {
  const { run: exports, no } = twoProofs(e);
  const opens = leaf(e, 'the list opens', '[see] it opens');
  land(e, card(e, `${opens}.1`), 'open.txt');
  see(e, opens);
  owner(e, 'return', String(no));
  e.ok(['edit', String(no), '--under', `${opens}.1`]);
  land(e, no, 'open-2.txt');
  prove(e);
  assert.deepEqual([met(e, exports), met(e, opens)], [[true], [true]]);
  owner(e, 'revert', 'B1', '--why', 'the export goes');
  assert.deepEqual([met(e, exports), met(e, opens)], [[false], [true]]);
}));

test('the engine would open a card for a criterion that waits for a returned card which names another one now, once a result says how it stands', withEnv({}, (e) => {
  const { run: exports, no } = twoProofs(e);
  const opens = leaf(e, 'the list opens', '[see] it opens');
  owner(e, 'tag', 'feature:work', '--title', 'the work');
  owner(e, 'set', 'engine.tags', 'feature:work');
  owner(e, 'edit', String(exports), '--tag', 'feature:work');
  owner(e, 'return', String(no));
  const opened = () => cardsToOpen(asking(e)).map((x) => `${x.req.no}.${x.criteria}`);
  assert.deepEqual(opened(), [], 'the returned card names it');
  e.ok(['edit', String(no), '--under', `${opens}.1`]);
  assert.deepEqual(opened(), [], 'nothing was heard of it since');
  prove(e);
  assert.deepEqual(met(e, exports), [false]);
  assert.deepEqual(opened(), [`${exports}.1`]);
}));
