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

test('an edit that leaves the criteria and the title of a card in an open batch as they were sends nothing back, and a new title sends the batch back to its worker, and its report lands only when it answers the new title', withEnv({}, (e) => {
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
  const bare = e.run(['report', 'B1', '--done', 'all', '--note', 'page.txt'], { cwd: wt });
  assert.equal(bare.code, 1);
  assert.match(bare.err, /answers the title and why as they read now/);
  assert.equal(e.json(['show', '1']).column, 'doing', 'a refused report records nothing');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'page.txt', wording: 'the page is titled the page' } } }) });
  assert.match(out, /B1 landed at/);
}));

test('a new why on a card in an open batch sends the batch back to its worker, which shows it under Cards, and its report lands only when it answers the new why', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'page', '--why', 'first why', '--c', '[see] it has a title', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const edited = e.ok(['edit', '1', '--why', 'second why', '--words', 'a clearer why']);
  assert.match(edited, /B1 carries card 1: back to its worker, which reads the card's new why under Cards/);
  assert.equal(e.json(['show', 'B1']).state, 'back');

  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /why: second why/);
  assert.match(brief, /What came back[\s\S]*the owner changed the why of card 1 after B1 was sent to its worker[\s\S]*"wording"/);

  commitFile(wt, 'page.txt', 'title\n', '1: title');
  const bare = e.run(['report', 'B1', '--done', 'all', '--note', 'page.txt'], { cwd: wt });
  assert.equal(bare.code, 1);
  assert.match(bare.err, /answers the title and why as they read now/);
  assert.equal(e.json(['show', '1']).column, 'doing', 'a refused report records nothing');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'page.txt', wording: 'the page says the second why' } } }) });
  assert.match(out, /B1 landed at/);
}));

test('an edit that changes both the criteria and the why of a card in an open batch sends the batch back for each, and its report answers both', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'page', '--why', 'first why', '--c', '[see] it has a title', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'page.txt', 'title\n', '1: title');
  const edited = e.ok(['edit', '1', '--replace-c', '[see] it has a footer', '--why', 'second why', '--words', 'a footer, and a new why']);
  assert.match(edited, /B1 carries card 1: back to its worker, whose next report answers the criteria as they read now/);
  assert.match(edited, /B1 carries card 1: back to its worker, which reads the card's new why under Cards/);

  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /What came back[\s\S]*the owner changed the criteria of card 1 after B1 was sent to its worker/);
  assert.match(brief, /What came back[\s\S]*the owner changed the why of card 1 after B1 was sent to its worker/);

  commitFile(wt, 'page.txt', 'footer\n', '1: footer');
  const criteriaOnly = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'page.txt', criteria: 'page.txt ends with the footer' } } }) });
  assert.equal(criteriaOnly.code, 1);
  assert.match(criteriaOnly.err, /answers the title and why as they read now/);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'page.txt', criteria: 'page.txt ends with the footer', wording: 'the page is for the footer' } } }) });
  assert.match(out, /B1 landed at/);
}));
