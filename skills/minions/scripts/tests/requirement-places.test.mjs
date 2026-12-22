import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, git, makeRepo } from './helpers.mjs';
import { readTable } from './places-kit.mjs';

test('a requirement lists the files changed by the commits of the cards that delivered it, and no others', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  for (const title of ['the tax line', 'the tax note', 'the total', 'the tax check']) e.ok(['add', title, '--from', '1', '--c', '[see] ok', '--words', 'w']);
  assert.deepEqual(e.json(['show', '1']).places, { files: [], cards: [] });
  assert.match(e.ok(['show', '1']), /^places: none yet$/m);
  for (const [no, file, subject] of [['2', 'src/tax.mjs', 'The tax line'], ['5', 'src/total.mjs', 'The total']]) {
    const since = git(e.dir, 'rev-parse', 'HEAD');
    commitFile(e.dir, file, 'export const rate = 0.23;\n', subject);
    e.ok(['land', '--here', no, '--since', since]);
    e.ok(['see', no, '--note', 'looked', '--by', 'tester']);
  }
  // no card brought it, whatever its subject says
  commitFile(e.dir, 'docs/notes.md', 'a note\n', '2: the tax note');
  assert.deepEqual(e.json(['show', '1']).places, { files: ['src/tax.mjs', 'src/total.mjs'], cards: [2, 5] });
  const text = e.ok(['show', '1']);
  assert.match(text, /^places: 2 files, changed by the commits of cards 2 5$/m);
  assert.match(text, /^  src\/tax\.mjs$/m);
  assert.match(text, /^  src\/total\.mjs$/m);
  assert.doesNotMatch(text, /docs\/notes\.md/);
}));

// a landing made before the record kept commits: the lists of commits are taken out of the record
function forgetCommits(dir) {
  for (const name of fs.readdirSync(dir, { recursive: true })) {
    const file = path.join(dir, name);
    if (!file.endsWith('.jsonl')) continue;
    const lines = fs.readFileSync(file, 'utf8').split('\n').map((line) => {
      if (!/"do":"batch\.(report|land|landing)"/.test(line)) return line;
      const x = JSON.parse(line);
      for (const key of ['commits', 'stood', 'untold']) delete x[key];
      return JSON.stringify(x);
    });
    fs.writeFileSync(file, lines.join('\n'));
  }
}

test('when the places of a card whose landing kept no commits cannot be read, the requirement\'s places are said to be unread, with the reason, and are not shown as none', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  const since = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'tax.mjs', '1\n', '2: the tax');
  e.ok(['land', '--here', '2', '--since', since]);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  forgetCommits(path.join(e.dir, '.minions', 'events'));
  assert.deepEqual(e.json(['show', '1']).places, { files: ['tax.mjs'], cards: [2] });
  fs.renameSync(path.join(e.dir, '.git'), path.join(e.dir, 'git away'));
  const places = e.json(['show', '1']).places;
  assert.match(places.unread, /not a git repository|no checkout/);
  assert.doesNotMatch(e.ok(['show', '1']), /^places: none yet$/m);
}));

// the row of the table of behaviour/places-recorded.test.mjs that a board made by commands alone cannot have, in its three rounds
for (const [name, { pr = false, second = false }] of Object.entries({
  'its places are the files of the commits whose subject names its card, and unread with the reason where git cannot read them': {},
  'and a second card of the requirement that brought no commit: the places are those of the first card, whole where git reads them': { second: true },
  'delivered by a pull request while the local branch stays behind: its places are read at the target on the remote': { pr: true },
})) {
  test(`work of a landing that kept no commits${second || pr ? ', ' : ': '}${name}`, withEnv({}, (e) => {
    const shop = makeRepo(path.join(e.base, 'shop'));
    e.ok(['init', 'g', '--words', 'go']);
    e.ok(['repo', 'add', 'shop', shop]);
    e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
    for (const title of ['the tax line', ...(second ? ['the tax note'] : [])]) e.ok(['add', title, '--from', '1', '--c', '[see] ok', '--repo', 'shop', '--words', 'w']);
    const before = git(shop, 'rev-parse', 'HEAD');
    commitFile(shop, 'tax.mjs', '1\n', '2: the tax');
    if (pr) {
      const origin = path.join(e.base, 'origin.git');
      git(e.base, 'clone', '-q', '--bare', shop, origin);
      git(shop, 'remote', 'add', 'origin', origin);
      git(shop, 'fetch', '-q', 'origin');
      e.ok(['set', 'deliver.shop', 'pr', '--words', 'w']);
    }
    e.ok(['land', '--here', '2', '--since', before]);
    e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
    forgetCommits(path.join(e.dir, '.minions', 'events'));
    if (second) {
      e.ok(['land', '--here', '3', '--since', git(shop, 'rev-parse', 'HEAD')]);
      e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
    }
    if (pr) git(shop, 'reset', '-q', '--hard', before);
    readTable({ e, shop, before, leaf: 1, card: 2, files: ['tax.mjs'] }, { subjects: true });
    assert.match(e.ok(['impact', '2']), /^ {2}places: unread, the record kept no commits of the landing of B1$/m, 'impact reads no subject');
  }));
}
