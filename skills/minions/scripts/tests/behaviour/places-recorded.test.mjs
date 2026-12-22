import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, git, script, wtOf } from '../board.mjs';

// a requirement, and the card that brings the code to it, attached with land --here to the commits made after `since`
function setUp(e) {
  e.board('the goal', e.passing());
  const leaf = e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  const card = Number(e.ok(['add', '--under', `${leaf}.1`, '--words', 'do it']).match(/^(\d+) /m)[1]);
  return { leaf, card };
}

function landHere(e, card) {
  commitFile(e.dir, 'docs/notes.md', 'a note\n', 'Write a note');
  const since = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'src/tax.mjs', 'export const rate = 0.23;\n', 'Show the tax');
  commitFile(e.dir, 'src/total.mjs', 'export const total = 1;\n', 'Total the invoice');
  e.ok(['land', '--here', String(card), '--since', since]);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
}

test('land --here records which commits serve its cards, and a requirement lists exactly the files those commits changed', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  landHere(e, card);
  assert.deepEqual(e.thing(leaf).places, { files: ['src/tax.mjs', 'src/total.mjs'], cards: [card] });
}));

test('places whose commits git cannot read are said to be unread, with git\'s reason, and are not shown as none', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  landHere(e, card);
  // the history is rewritten and the commits the card's landing recorded are pruned
  git(e.dir, 'reset', '-q', '--hard', 'HEAD~2');
  git(e.dir, 'reflog', 'expire', '--expire=now', '--all');
  git(e.dir, 'gc', '-q', '--prune=now');
  const places = e.thing(leaf).places;
  assert.match(places.unread, /bad object|bad revision|unable to read/);
  const text = e.ok(['show', String(leaf)]);
  assert.match(text, /^places: unread, git could not read the commits of card \d+: fatal: /m);
  assert.doesNotMatch(text, /^places: none yet$/m);
}));

const prune = (dir) => {
  git(dir, 'reflog', 'expire', '--expire=now', '--all');
  git(dir, 'gc', '-q', '--prune=now');
};

test('when git cannot read the commits the record keeps, impact of a card, of a commit and of a file says so with git\'s reason, and does not say none', withEnv({}, (e) => {
  const { card } = setUp(e);
  landHere(e, card);
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  git(e.dir, 'reset', '-q', '--hard', 'HEAD~2');
  prune(e.dir);
  for (const what of [String(card), `commit:${tip}`]) {
    const out = e.ok(['impact', what]);
    assert.match(out, /^ {2}places: unread, git could not read the commits: fatal: /m);
    assert.doesNotMatch(out, /places: none/);
  }
  const file = e.ok(['impact', 'src/tax.mjs']);
  assert.match(file, /^requirements that have it among their places: unread, git could not read the commits: fatal: /m);
  assert.doesNotMatch(file, /among their places: none|cards done: none|landings: none/);
}));

test('in a shallow clone, a commit whose parent git does not hold counts as unread, and its files are not listed as places', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  commitFile(e.dir, 'stranger.mjs', '1\n', 'A stranger');
  landHere(e, card);
  fs.writeFileSync(path.join(e.dir, '.git', 'shallow'), `${git(e.dir, 'rev-parse', 'HEAD~1')}\n`);
  prune(e.dir);
  const places = e.thing(leaf).places;
  assert.match(places.unread, /^the clone is shallow and does not hold the parent of /);
  assert.deepEqual(places.files, ['src/total.mjs']);
}));

test('after a batch was sent back and reported again with an amended commit, the requirement lists only the files of the commits of the last report, or of the landing when it names its own', withEnv({}, (e) => {
  e.board('the goal', e.passing(script(e, 'gate.mjs', `import fs from 'node:fs';\nprocess.exit(fs.existsSync('dropped.mjs') ? 1 : 0);\n`)));
  const leaf = e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  const card = Number(e.ok(['add', '--under', `${leaf}.1`, '--words', 'do it']).match(/^(\d+) /m)[1]);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const report = () => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'x' } } }) });
  commitFile(wt, 'dropped.mjs', '1\n', 'One');
  report();
  git(wt, 'rm', '-q', '-f', 'dropped.mjs');
  fs.writeFileSync(path.join(wt, 'kept.mjs'), '1\n');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '--amend', '-m', 'One');
  report();
  if (e.thing('B1').state !== 'landed') e.ok(['land', 'B1']);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
  assert.deepEqual(e.thing(leaf).places.files, ['kept.mjs']);
}));

test('a card landed with land --here and not yet looked at adds none of its files to the places of its requirement', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  const since = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'src/tax.mjs', 'export const rate = 0.23;\n', 'Show the tax');
  e.ok(['land', '--here', String(card), '--since', since]);
  assert.deepEqual(e.thing(leaf).places, { files: [], cards: [] });
}));
