import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile } from './helpers.mjs';

const words = ['--words', 'go'];

test('a report that gives a card a state the tool does not know is refused and keeps its batch and commits; done and stuck are accepted', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[see] ok', ...words]);
  const wt = e.ok(['dispatch', '1']).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'open' } } }));
  const refused = e.run(['report', 'B1'], { cwd: wt }).err;
  assert.match(refused, /"open", which the tool does not know: a card takes "done" or "stuck"/);
  assert.equal(e.events().filter((x) => x.do === 'batch.cancel').length, 0);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'done', proof: 'a' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 1);
}));

test('a stuck card with a question is accepted by the report', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[see] ok', ...words]);
  const wt = e.ok(['dispatch', '1']).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note: 'which price the bundle shows' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 1);
}));
