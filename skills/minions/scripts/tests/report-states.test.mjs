import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, wtOf, script } from './helpers.mjs';

const words = ['--words', 'go'];

test('a report that gives a card a state the tool does not know is refused and keeps its batch and commits; done and stuck are accepted', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[see] ok', ...words]);
  const wt = e.ok(['dispatch', '1']).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'open' } } }));
  const refused = e.run(['report', 'B1'], { cwd: wt }).err;
  assert.match(refused, /"open", which the tool does not know: a card takes "done", "stuck" or "waiting"/);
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

test('A batch with one card done and one card answered \'wait for card X\' and given --after X can be reported so the done card lands and the waiting card goes back to wait for X, without a second question to the lead', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] green', ...words]);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', '[run] green', ...words]);
  e.ok(['add', '--tag', 'feature:work', 'three', '--c', '[run] green', ...words]);
  const wt = wtOf(e.ok(['dispatch', '1', '2']));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  commitFile(wt, 'b.txt', 'b\n', '2: b');
  e.ok(['edit', '2', '--after', '3', ...words]);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /^\d+\. Card 2 waits for card 3, as its record says\. Report it "waiting", with no question:/m);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: 'done', 2: { state: 'waiting' } } }));
  assert.match(e.ok(['report', 'B1'], { cwd: wt }), /^card 2 back in Ready, waits for card 3, and B1's committed work goes on without it$/m);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 1);
  assert.equal(e.events().filter((x) => x.do === 'question').length, 0);
  assert.equal(e.events().filter((x) => x.do === 'batch.cancel').length, 0);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'ready');
  assert.match(e.ok(['show', '2']), /blocked by: card 3/);
}));

test('A waiting card with a committed part keeps that work for when X lands instead of the batch being sent back to cut it', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] green', ...words]);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', '[run] green', ...words]);
  e.ok(['add', '--tag', 'feature:work', 'three', '--c', '[run] green', ...words]);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'b.txt', 'b\n', '1: b');
  e.ok(['edit', '1', '--after', '3', ...words]);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: 'waiting' } }));
  const out = e.ok(['report', 'B1'], { cwd: wt });
  assert.doesNotMatch(out, /cut|back to you|left/);
  assert.equal(e.events().filter((x) => x.do === 'batch.fail').length, 0);
  assert.equal(e.events().filter((x) => x.do === 'question').length, 0);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.match(e.ok(['show', '1']), /blocked by: card 3/);
  assert.equal(fs.readFileSync(path.join(e.dir, 'b.txt'), 'utf8'), 'b\n');
}));

test('a card reported waiting that names no open card to wait for is refused and keeps its batch and commits', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[see] ok', ...words]);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'waiting' } } }));
  const refused = e.run(['report', 'B1'], { cwd: wt }).err;
  assert.match(refused, /is reported as waiting, but it waits for no card/);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
  assert.equal(e.events().filter((x) => x.do === 'batch.cancel').length, 0);
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'done', proof: 'a' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 1);
}));
