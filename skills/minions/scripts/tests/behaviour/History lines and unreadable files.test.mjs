import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, makeRepo, withEnv } from '../board.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';
import { gitStore } from '../../lib/record/adapters/store/git.mjs';
import { actsGiven } from '../present.mjs';

const recordOf = (dir) => path.join(dir, '.minions', 'record');
const linesOf = (dir) => gitStore(recordOf(dir)).lines(null).filter((line) => !line.second);
const fields = ['act', 'at', 'by', 'id', 'machine', 'n', 'nos', 'person', 'tip', 'words'];
// beside them the facts a command asks of the past, which only some acts have
const fieldsOf = (line) => Object.keys(line).filter((key) => !['of', 'work'].includes(key)).sort();
// a number of the board: a card, a rule, a question, a text that goes out, a change, a pruning, a command that shows a defect
const NUMBER = /^[DQOCXP]?\d+$/;
const linesAsSpecified = (dir, person) => {
  for (const line of linesOf(dir)) {
    assert.deepEqual(fieldsOf(line), fields, `${line.act} holds these fields and no other`);
    assert.doesNotMatch(line.by, /^(?!owner|lead|console|engine|agent).*/, `${line.act} names no agent`);
    assert.equal(line.person, person, line.act);
    assert.ok(line.machine && line.at && line.act, line.act);
    for (const one of line.nos) assert.match(one, NUMBER, `${line.act} names no batch, run, review or agent`);
  }
};
const ofAct = (dir, act) => linesOf(dir).filter((line) => line.act === act).map((line) => line.nos);

test('each act of a board, one of its engine among them, is one line of the history with the person, the machine, the act and the numbers of the things it is about', withEnv(ON_TRIAL, (e) => {
  makeRepo(e.dir);
  git(e.dir, 'config', 'user.name', 'bob');
  e.board('a shop');
  const page = String(e.matter('paint the door', ['--tag', 'doors']));
  const till = String(e.matter('paint the till'));
  e.ok(['decide', 'doors are red', '--scope', `card:${page}`, ...WORDS]);
  e.ok(['ask', 'Which red?', '--context', 'There are two.', '--option', 'dark => darker', '--option', 'light => lighter', '--recommend', '1', '--because', 'it wears well', '--blocks', page]);
  e.ok(['answer', 'Q1', '--pick', '1', ...WORDS]);
  e.ok(['drop', till, '--why', 'not needed', ...WORDS]);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...WORDS]);
  e.ok(['set', 'engine.tags', 'doors', ...WORDS]);
  e.ok(['engine', 'on', ...WORDS]);
  e.round();
  linesAsSpecified(e.dir, 'bob');
  assert.equal(linesOf(e.dir).length, actsGiven(e.dir).length, 'one line for each act');
  assert.deepEqual(ofAct(e.dir, 'card.add'), [[page], [till]]);
  assert.deepEqual(ofAct(e.dir, 'decision')[0], ['D1']);
  assert.deepEqual(ofAct(e.dir, 'question'), [['Q1']]);
  assert.deepEqual(ofAct(e.dir, 'answer'), [['Q1']]);
  assert.deepEqual(ofAct(e.dir, 'card.mark').concat(ofAct(e.dir, 'card.cut')), [[till]]);
  for (const act of ['engine', 'config']) assert.deepEqual(ofAct(e.dir, act).at(-1), [], act);
  for (const act of ['batch.open', 'agent.start']) assert.deepEqual(ofAct(e.dir, act), [[page]], `${act} of the engine names the card`);
  assert.match(git(recordOf(e.dir), 'log', '--all', '--format=%B'), new RegExp(`^bob on \\S+: card\\.add ${page}: "do it"`, 'm'));
}));

test('an act that waited and is sent by a sync keeps one line, with the number its thing has on the shared record', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e, undefined);
  two.goesAway();
  two.ok('decide', 'locks are brass', '--scope', 'all', ...WORDS);
  one.ok('decide', 'floors are oak', '--scope', 'all', ...WORDS);
  two.comesBack();
  two.ok('sync');
  one.ok('sync');
  for (const m of [one, two]) {
    const said = linesOf(m.dir).filter((line) => line.act === 'decision');
    assert.deepEqual(said.map((line) => [line.person, line.nos]), [['one', ['D1']], ['two', ['D2']]], m.name);
    for (const line of linesOf(m.dir)) assert.deepEqual(fieldsOf(line), fields, `${line.act} on ${m.name}`);
  }
}));

// a write of the record that leaves this file as given, as a fault of a disk or of another program would
function spoil(dir, file, text) {
  const store = gitStore(recordOf(dir));
  const from = store.tip();
  const line = { id: `bob.${from.slice(0, 6)}`, n: 900, person: 'bob', machine: 'loft', at: '2026-01-05T10:00:00Z', act: 'card.edit', of: [], words: null };
  const to = store.make({ from, changes: new Map([[file, text]]), lines: [line] });
  const own = (tip) => path.join(dir, '.minions', 'local', 'own', `${tip}.json`);
  fs.copyFileSync(own(from), own(to));
  assert.equal(store.move(from, to), 'moved');
}
const textAt = (dir, file) => gitStore(recordOf(dir)).read().files.get(file);

const FAULTS = [
  ['cut in half', (text) => text.slice(0, text.length / 2), 'it is no JSON'],
  ['not JSON', () => 'paint\n', 'it is no JSON'],
  ['a field of the wrong kind', (text) => text.replace(/"title": "[^"]*"/, '"title": ["paint"]'), 'its field title holds a list and not a string'],
];

function toldAndKept(run, dir, no, other, why, broken, good) {
  const file = `cards/0/${no}.json`;
  const doctor = run(['doctor']);
  assert.equal(doctor.code, 0, doctor.all);
  assert.ok(doctor.all.includes(`the file ${file} of the record does not read: ${why}; no act changes it; it last read as `), doctor.all);
  const tip = doctor.all.match(/ show ([0-9a-f]{40}):/)[1];
  assert.equal(git(recordOf(dir), 'show', `${tip}:${file}`), good.trimEnd(), 'the command it prints shows the last version that read');
  for (const args of [['next'], ['list', 'cards'], ['show', other]]) assert.equal(run(args).code, 0, args.join(' '));
  for (const args of [['show', no], ['drop', no, '--why', 'gone', ...WORDS]]) {
    const r = run(args);
    assert.notEqual(r.code, 0, args.join(' '));
    assert.match(r.all, new RegExp(`the file ${file} of the record does not read`));
  }
  assert.equal(textAt(dir, file), broken.trimEnd() + '\n');
}

for (const [name, fault, why] of FAULTS) {
  test(`a file of the record ${name} is named by doctor with the last version that read, no act changes it, and commands about other things answer`, withEnv(ON_TRIAL, (e) => {
    e.board('a shop');
    const no = String(e.matter('paint the door'));
    const other = String(e.matter('paint the till'));
    const file = `cards/0/${no}.json`;
    const good = textAt(e.dir, file);
    const broken = `${fault(good).trimEnd()}\n`;
    assert.notEqual(broken, good);
    spoil(e.dir, file, broken);
    toldAndKept((args) => e.run(args), e.dir, no, other, why, broken, good);
    e.ok(['drop', other, '--why', 'gone', ...WORDS]);
    assert.equal(textAt(e.dir, file), broken, 'an act about another thing leaves the file as it stands');
  }));
}

test('a second machine of a shared board that fetched a file that does not read names it the same way and goes on', withEnv(ON_TRIAL, (e) => {
  const { origin, machines: [one, two] } = sharedBoard(e, undefined);
  const no = String(one.files('paint the door'));
  const other = String(one.files('paint the till'));
  two.ok('sync');
  const file = `cards/0/${no}.json`;
  const good = textAt(one.dir, file);
  const broken = `${good.slice(0, good.length / 2).trimEnd()}\n`;
  spoil(one.dir, file, broken);
  const branch = git(origin, 'for-each-ref', '--format=%(refname)', 'refs/heads/minions-board');
  git(recordOf(one.dir), 'push', '-q', origin, `board:${branch}`);
  two.ok('sync');
  toldAndKept((args) => two.run(...args), two.dir, no, other, 'it is no JSON', broken, good);
  two.ok('drop', other, '--why', 'gone', ...WORDS);
  assert.equal(textAt(two.dir, file), broken);
}));
