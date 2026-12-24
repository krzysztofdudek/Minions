import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, git, makeRepo, withEnv, wtOf } from '../board.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { gitStore } from '../../lib/record/adapters/store/git.mjs';
import { readable } from '../../lib/record/use-cases/readable.mjs';

const recordOf = (dir) => path.join(dir, '.minions', 'record');

// a board with one thing of each kind that a person files by hand
function oneOfEach(e) {
  makeRepo(e.dir);
  e.board('a shop');
  const no = String(e.matter('paint the door', ['--tag', 'doors']));
  const other = String(e.matter('paint the till'));
  const ended = String(e.matter('paint the sign'));
  const leaf = String(e.leaf('the door is red'));
  e.ok(['drop', ended, '--why', 'gone', ...WORDS]);
  e.ok(['decide', 'doors are red', '--scope', `card:${no}`, ...WORDS]);
  e.ok(['ask', 'Which red?', '--context', 'There are two.', '--option', 'dark => darker', '--option', 'light => lighter', '--recommend', '1', '--because', 'it wears well', '--blocks', no]);
  return { no, other, leaf };
}

// the record with this file as given, as a fault of a disk or of another program would leave it; calling the answer puts it back
function spoil(dir, file, text) {
  const store = gitStore(recordOf(dir));
  const from = store.tip();
  const line = { id: `bob.${from.slice(0, 6)}`, n: 900, person: 'bob', machine: 'loft', at: '2026-01-05T10:00:00Z', act: 'card.edit', of: [], words: null };
  const to = store.make({ from, changes: new Map([[file, text]]), lines: [line] });
  const own = (tip) => path.join(dir, '.minions', 'local', 'own', `${tip}.json`);
  fs.copyFileSync(own(from), own(to));
  assert.equal(store.move(from, to), 'moved');
  return () => assert.equal(store.move(to, from), 'moved');
}

const linesOf = (name, text) => (name.endsWith('.jsonl') ? text.trimEnd().split('\n') : [text]);

test('every file of a board, cut in half, no JSON or with a value of another kind in any one field, does not read', withEnv(ON_TRIAL, (e) => {
  oneOfEach(e);
  const { files } = gitStore(recordOf(e.dir)).read();
  assert.ok(files.size > 8, [...files.keys()].join(' '));
  const reads = (file, text) => !readable({ versions: () => [] }, { files: new Map([[file, text]]) }).bad.length;
  const missed = [];
  for (const [file, text] of files) {
    assert.ok(reads(file, text), `${file} reads as it was written`);
    if (reads(file, text.slice(0, text.length / 2))) missed.push(`${file} cut in half`);
    if (reads(file, 'paint\n')) missed.push(`${file} no JSON`);
    const [first, ...rest] = linesOf(file, text);
    const held = JSON.parse(first);
    for (const [field, value] of Object.entries(held)) {
      if (value === null) continue;
      const line = JSON.stringify({ ...held, [field]: typeof value === 'number' ? 'paint' : 5 });
      if (reads(file, file.endsWith('.jsonl') ? [line, ...rest, ''].join('\n') : line)) missed.push(`${file} ${field}`);
    }
  }
  assert.deepEqual(missed, []);
}));

test('with any file of a board damaged doctor names it, commands about other things answer, and show of the thing in it says what is wrong', withEnv(ON_TRIAL, (e) => {
  const { other } = oneOfEach(e);
  const { files } = gitStore(recordOf(e.dir)).read();
  const failed = [];
  for (const [file, text] of files) {
    const back = spoil(e.dir, file, `${text.slice(0, text.length / 2).trimEnd()}\n`);
    const doctor = e.run(['doctor']);
    if (!doctor.all.includes(`the file ${file} of the record does not read`)) failed.push(`${file}: doctor says ${doctor.all}`);
    for (const args of [['next'], ['list', 'cards'], ['owner'], ['health'], ['today'], ['show', other]]) {
      const r = e.run(args);
      if (r.code !== 0 && !r.all.includes(`the file ${file} of the record`)) failed.push(`${file}: ${args.join(' ')}: ${r.all}`);
    }
    const [, no] = file.match(/^(?:cards|requirements)\/\d+\/(\d+)\.json$/) ?? [];
    const [, rule] = file.match(/^rules\/\d+\/(\d+)\.json$/) ?? [];
    const [, question] = file.match(/^questions\/\d+\/(\d+)\.json$/) ?? [];
    const thing = no ?? (rule && `D${rule}`) ?? (question && `Q${question}`);
    if (thing) {
      const r = e.run(['show', thing]);
      if (r.code === 0 || !r.all.includes(`the file ${file} of the record does not read`)) failed.push(`${file}: show ${thing}: ${r.all}`);
    }
    back();
  }
  assert.deepEqual(failed, []);
}));

const half = (dir, file) => spoil(dir, file, `${gitStore(recordOf(dir)).read().files.get(file).slice(0, 40)}\n`);

test('a landing that would change a file of the record that does not read moves nothing and says so', withEnv(ON_TRIAL, (e) => {
  makeRepo(e.dir);
  e.board('a shop', e.passing('node -e 0'));
  const first = String(e.card('a till counts', '[run] green'));
  let tree = wtOf(e.ok(['dispatch', first]));
  commitFile(tree, 'till.txt', 'x', 'the till');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: tree });
  const no = String(e.card('a page lists goods', '[run] green'));
  tree = wtOf(e.ok(['dispatch', no]));
  commitFile(tree, 'page.txt', 'x', 'the page');
  half(e.dir, 'target.json');
  const before = git(e.dir, 'rev-parse', 'main');
  const r = e.run(['report', 'B2', '--done', 'all'], { cwd: tree });
  assert.match(r.all, /B2 reported, not landed: the file target\.json of the record does not read.*; main was not moved/);
  assert.equal(git(e.dir, 'rev-parse', 'main'), before);
  assert.notEqual(e.thing(no).column, 'done');
}));

test('the command doctor prints for the last version that read quotes a file whose name has a space', withEnv(ON_TRIAL, (e) => {
  makeRepo(e.dir);
  e.board('a shop', e.passing('node -e 0'));
  const no = String(e.card('a page lists goods', '[run] green'));
  const tree = wtOf(e.ok(['dispatch', no]));
  commitFile(tree, 'page.txt', 'x', 'the page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: tree });
  const file = 'checks/no name/fast.json';
  half(e.dir, file);
  const line = e.ok(['doctor']).split('\n').find((one) => one.includes(`the file ${file} of the record does not read`));
  assert.match(line, /show (["'])[0-9a-f]{40}:checks\/no name\/fast\.json\1$/);
}));

test('the engine leaves out a card whose file does not read, says so once and starts the others', withEnv(ON_TRIAL, (e) => {
  e.board('a shop');
  const no = String(e.matter('paint the door', ['--tag', 'doors']));
  const other = String(e.matter('sweep', ['--tag', 'doors']));
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...WORDS]);
  e.ok(['set', 'engine.tags', 'doors', ...WORDS]);
  e.ok(['engine', 'on', ...WORDS]);
  half(e.dir, `cards/0/${no}.json`);
  const said = String(e.round());
  assert.match(said, new RegExp(`${no} is left out: the file cards/0/${no}\\.json of the record does not read`));
  assert.doesNotMatch(said, /could not dispatch/);
  assert.notEqual(e.thing(other).column, 'ready');
}));

test('the line of an act that ends a rule names that rule too, and a rule that cannot leave the record is not told as gone', withEnv(ON_TRIAL, (e) => {
  e.board('a shop');
  const no = String(e.matter('paint the door'));
  e.ok(['decide', 'doors are red', '--scope', `card:${no}`, ...WORDS]);
  e.ok(['decide', 'doors are blue', '--scope', `card:${no}`, '--replaces', 'D1', ...WORDS]);
  const lines = () => gitStore(recordOf(e.dir)).lines(null);
  assert.deepEqual(lines().findLast((line) => line.act === 'decision' && !line.second).nos.sort(), ['D1', 'D2']);
  half(e.dir, 'rules/0/2.json');
  e.ok(['drop', no, '--why', 'gone', ...WORDS]);
  e.matter('sweep');
  assert.deepEqual(lines().filter((line) => line.second && line.act.includes('D2')), []);
}));
