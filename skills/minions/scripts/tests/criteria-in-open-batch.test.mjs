import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf } from './helpers.mjs';

test('criteria changed on a card whose batch is open send the batch back to its worker, and its report lands only when it answers them as they read now', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'page', '--c', '[see] it has a title', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'page.txt', 'title\n', '1: title');

  const edited = e.ok(['edit', '1', '--replace-c', '[see] it has a footer', '--words', 'a footer, not a title']);
  assert.match(edited, /B1 carries card 1: back to its worker/);
  const batch = e.json(['show', 'B1']);
  assert.equal(batch.state, 'back');

  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /\[see\] it has a footer/);
  assert.match(brief, /What came back[\s\S]*the owner changed the criteria of card 1 after B1 was sent to its worker[\s\S]*"criteria"/);

  const short = e.run(['report', 'B1', '--done', 'all', '--note', 'n'], { cwd: wt });
  assert.equal(short.code, 1);
  assert.match(short.err, /answers the criteria it was sent with/);
  const bare = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'page.txt' } } }) });
  assert.equal(bare.code, 1);
  assert.match(bare.err, /"criteria"/);
  assert.equal(e.json(['show', '1']).column, 'doing', 'a refused report records nothing');

  commitFile(wt, 'page.txt', 'footer\n', '1: footer');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'page.txt', criteria: 'page.txt ends with the footer' } } }) });
  assert.match(out, /B1 landed at/);
}));

test('an edit that leaves the criteria and the title of a card in an open batch as they were sends nothing back, and a new title sends the batch back to its worker', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'page', '--c', '[see] it has a title', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const same = e.ok(['edit', '1', '--add-c', '[see] it has a title', '--title', 'page']);
  assert.doesNotMatch(same, /back to its worker/);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  const titled = e.ok(['edit', '1', '--title', 'the page']);
  assert.match(titled, /B1 carries card 1: back to its worker, which reads the card's new title under Cards/);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  commitFile(wt, 'page.txt', 'title\n', '1: title');
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'page.txt'], { cwd: wt }), /B1 landed at/);
}));

test('a new why on a card in an open batch sends the batch back to its worker, and the brief shows it under Cards', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'page', '--why', 'first why', '--c', '[see] it has a title', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const edited = e.ok(['edit', '1', '--why', 'second why', '--words', 'a clearer why']);
  assert.match(edited, /B1 carries card 1: back to its worker, which reads the card's new why under Cards/);
  assert.equal(e.json(['show', 'B1']).state, 'back');

  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /why: second why/);
  assert.match(brief, /What came back[\s\S]*the owner changed the why of card 1 after B1 was sent to its worker/);

  commitFile(wt, 'page.txt', 'title\n', '1: title');
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'page.txt'], { cwd: wt }), /B1 landed at/);
}));
