import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, wtOf, script, SCRIPT, OTHERS_ENV } from '../board.mjs';

const write = (wt, file, text) => fs.writeFileSync(path.join(wt, file), text);

test('criteria changed on a card whose batch is open send the batch back to its worker, and its report lands only when it answers them as they read now', withEnv({}, (e) => {
  e.board('g');
  const title = e.leaf('a titled page', '[see] it has a title');
  const footer = e.leaf('a footed page', '[see] it has a footer');
  const card = Number(e.ok(['add', '--under', `${title}.1`, '--words', 'make the page']).match(/^(\d+) /m)[1]);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'page.txt', 'title\n', '1: title');

  const edited = e.ok(['edit', String(card), '--under', `${footer}.1`, '--words', 'a footer, not a title']);
  assert.match(edited, new RegExp(`B1 carries card ${card}: back to its worker`));
  const batch = e.json(['show', 'B1']);
  assert.equal(batch.state, 'back');

  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /\[see\] it has a footer/);
  assert.match(brief, new RegExp(`What came back[\\s\\S]*the owner changed the criteria of card ${card} after B1 was sent to its worker[\\s\\S]*"criteria"`));

  const short = e.run(['report', 'B1', '--done', 'all', '--note', 'n'], { cwd: wt });
  assert.equal(short.code, 1);
  assert.match(short.err, /answers the criteria it was sent with/);
  const bare = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'page.txt' } } }) });
  assert.equal(bare.code, 1);
  assert.match(bare.err, /"criteria"/);
  assert.equal(e.thing(card).column, 'doing', 'a refused report records nothing');

  commitFile(wt, 'page.txt', 'footer\n', '1: footer');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'page.txt', criteria: 'page.txt ends with the footer' } } }) });
  assert.match(out, /B1 landed at/);
}));

test('an edit that leaves the criteria and the title of a card in an open batch as they were sends nothing back, and a new title sends the batch back to its worker, and its report lands only when it answers the new title', withEnv({}, (e) => {
  e.board('g');
  e.matter('page', ['--c', '[see] it has a title', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const same = e.ok(['edit', '1', '--add-c', '[see] it has a title', '--title', 'page']);
  assert.doesNotMatch(same, /back to its worker/);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  const titled = e.ok(['edit', '1', '--title', 'the page']);
  assert.match(titled, /B1 carries card 1: back to its worker, which reads the card's new title under Cards/);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  write(wt, 'page.txt', 'title\n');
  const bare = e.run(['report', 'B1', '--done', 'all', '--note', 'page.txt'], { cwd: wt });
  assert.equal(bare.code, 1);
  assert.match(bare.err, /answers the title and why as they read now/);
  assert.equal(e.json(['show', '1']).column, 'doing', 'a refused report records nothing');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'page.txt', wording: 'the page is titled the page' } } }) });
  assert.match(out, /B1 (landed|recorded|finished|done)/);
}));

test('a new why on a card in an open batch sends the batch back to its worker, which shows it under Cards, and its report lands only when it answers the new why', withEnv({}, (e) => {
  e.board('g');
  e.matter('page', ['--why', 'first why', '--c', '[see] it has a title', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const edited = e.ok(['edit', '1', '--why', 'second why', '--words', 'a clearer why']);
  assert.match(edited, /B1 carries card 1: back to its worker, which reads the card's new why under Cards/);
  assert.equal(e.json(['show', 'B1']).state, 'back');

  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /why: second why/);
  assert.match(brief, /What came back[\s\S]*the owner changed the why of card 1 after B1 was sent to its worker[\s\S]*"wording"/);

  write(wt, 'page.txt', 'title\n');
  const bare = e.run(['report', 'B1', '--done', 'all', '--note', 'page.txt'], { cwd: wt });
  assert.equal(bare.code, 1);
  assert.match(bare.err, /answers the title and why as they read now/);
  assert.equal(e.json(['show', '1']).column, 'doing', 'a refused report records nothing');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'page.txt', wording: 'the page says the second why' } } }) });
  assert.match(out, /B1 (landed|recorded|finished|done)/);
}));

test('an edit that changes both the criteria and the why of a card in an open batch sends the batch back for each, and its report answers both', withEnv({}, (e) => {
  e.board('g');
  e.matter('page', ['--why', 'first why', '--c', '[see] it has a title', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  write(wt, 'page.txt', 'title\n');
  const edited = e.ok(['edit', '1', '--replace-c', '[see] it has a footer', '--why', 'second why', '--words', 'a footer, and a new why']);
  assert.match(edited, /B1 carries card 1: back to its worker, whose next report answers the criteria as they read now/);
  assert.match(edited, /B1 carries card 1: back to its worker, which reads the card's new why under Cards/);

  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /What came back[\s\S]*the owner changed the criteria of card 1 after B1 was sent to its worker/);
  assert.match(brief, /What came back[\s\S]*the owner changed the why of card 1 after B1 was sent to its worker/);

  write(wt, 'page.txt', 'footer\n');
  const criteriaOnly = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'page.txt', criteria: 'page.txt ends with the footer' } } }) });
  assert.equal(criteriaOnly.code, 1);
  assert.match(criteriaOnly.err, /answers the title and why as they read now/);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'page.txt', criteria: 'page.txt ends with the footer', wording: 'the page is for the footer' } } }) });
  assert.match(out, /B1 (landed|recorded|finished|done)/);
}));

// 1 the shop holds 2 invoices, with two criteria, and 3 receipts, with one; card 4 names criterion 1 of requirement 2 and is in work
function named(e) {
  const words = ['--words', 'w'];
  e.board('g');
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every total adds up', '--c', '[see] the tax is rounded once', ...words]);
  e.ok(['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints', ...words]);
  e.ok(['add', '--under', '2.1', ...words]);
  const wt = wtOf(e.ok(['dispatch', '4']));
  commitFile(wt, 'shop.txt', 'totals\n', 'totals');
  return wt;
}

const BACK = /B1 carries card 4: back to its worker, whose next report answers the criteria as they read now/;
const state = (e) => e.json(['show', 'B1']).state;
const answers = (e, wt, card) => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 4: { state: 'done', proof: 'shop.txt', ...card } } }) });

test('a card in work that comes to name another criterion sends its batch back, and its report lands only when it answers the criterion it names now', withEnv({}, (e) => {
  const wt = named(e);
  assert.doesNotMatch(e.ok(['edit', '4', '--under', '2.1']), /back to its worker/);
  assert.equal(state(e), 'open', 'naming the same criterion again sends nothing back');

  assert.match(e.ok(['edit', '4', '--under', '3.1', '--words', 'receipts first']), BACK);
  assert.equal(state(e), 'back');
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /\[see\] a receipt prints/);
  assert.match(brief, /What came back[\s\S]*the owner changed the criteria of card 4 after B1 was sent to its worker[\s\S]*"criteria"/);
  const stale = answers(e, wt, {});
  assert.equal(stale.code, 1, stale.all);
  assert.match(stale.err, /"criteria"/);
  const out = answers(e, wt, { criteria: 'shop.txt prints a receipt' });
  assert.match(out.all, /B1 landed at/);
}));

test('a new text of a requirement sends back the batch of a card in work whose criterion reads otherwise by it, and no other change of the requirement does', withEnv({}, (e) => {
  const wt = named(e);
  const quiet = e.ok(['edit', '2', '--plain', 'Each invoice adds up.', '--replace-c', '[see] every total adds up', '--replace-c', '[see] the tax is rounded at the end', '--words', 'w']);
  assert.doesNotMatch(quiet, /back to its worker/);
  assert.equal(state(e), 'open', 'the criterion the card names reads as it did');

  assert.match(e.ok(['edit', '2', '--replace-c', '[see] every total adds up to the cent', '--replace-c', '[see] the tax is rounded at the end', '--words', 'w']), BACK);
  assert.equal(state(e), 'back');
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /What came back[\s\S]*the owner changed the text of a requirement card 4 names, and with it the criteria of card 4 after B1 was sent to its worker/);
  assert.equal(answers(e, wt, {}).code, 1);
  assert.match(answers(e, wt, { criteria: 'shop.txt adds up to the cent' }).all, /B1 landed at/);
}));

test('a change on its way that a card in work comes to build sends its batch back with the criterion the change brings, and so does dropping that change', withEnv({}, (e) => {
  named(e);
  assert.match(e.ok(['edit', '2', '--replace-c', '[see] every total adds up to the cent', '--replace-c', '[see] the tax is rounded once', '--with', '4']), BACK);
  assert.equal(state(e), 'back');
  const fails = () => e.json(['show', 'B1']).fails.filter((x) => x.kind === 'criteria').length;
  assert.equal(fails(), 1);
  assert.match(e.ok(['show', '4']), /pending: \[see\] every total adds up to the cent/);
  assert.match(e.ok(['change', 'drop', 'C1', '--why', 'not now', '--words', 'w']), BACK);
  assert.equal(fails(), 2);
  assert.match(e.ok(['show', '4']), /pending: \[see\] every total adds up$/m);
}));

test('the worker sent back for a new text of its criterion reads the criterion as it was sent and as it reads now', withEnv({}, (e) => {
  const wt = named(e);
  e.ok(['edit', '2', '--replace-c', '[see] every total adds up to the cent', '--replace-c', '[see] the tax is rounded once', '--words', 'w']);
  e.ok(['edit', '2', '--replace-c', '[see] every total adds up in one currency', '--replace-c', '[see] the tax is rounded once', '--words', 'w']);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /As you were sent it: "\[see\] every total adds up"\. As it reads now: "\[see\] every total adds up in one currency"\./);
}));

test('a criterion whose text changes while the landing is checked does not land what was built before, and the next report answers the new text', withEnv({}, (e) => {
  const words = ['--words', 'w'];
  const edit = [SCRIPT, 'edit', '2', '--replace-c', '[see] every total adds up to the cent', '--root', e.dir, '--by', 'owner', '--words', 'w'];
  const flag = `${e.dir}.edit-now`;
  const check = script(e, 'check.mjs', `import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
if (fs.existsSync(${JSON.stringify(flag)})) {
  fs.rmSync(${JSON.stringify(flag)});
  const r = spawnSync(process.execPath, ${JSON.stringify(edit)}, { stdio: 'inherit', env: ${OTHERS_ENV} });
  process.exit(r.status ?? 1);
}
`);
  e.board('g', ['--check', `fast=${check}`]);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every total adds up', ...words]);
  e.ok(['add', '--under', '2.1', ...words]);
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'shop.txt', 'totals\n', 'totals');
  fs.writeFileSync(flag, '');
  const report = () => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: { state: 'done', proof: 'shop.txt' } } }) });
  const out = report();
  assert.match(out.all, /B1 not landed: .*the criteria of card 3/, out.all);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.match(report().err, /"criteria"/);
}));

test('a change that comes into force by the landing of another batch sends back the batch whose card names that criterion', withEnv({}, (e) => {
  const wt = named(e);
  e.ok(['add', '--under', '2.2', '--words', 'w']);
  e.ok(['edit', '2', '--replace-c', '[see] every total adds up to the cent', '--replace-c', '[see] the tax is rounded once', '--with', '5', '--words', 'w']);
  e.ok(['edit', '5', '--under', '2.1']);
  const other = wtOf(e.ok(['dispatch', '5']));
  commitFile(other, 'tax.txt', 'tax\n', 'tax');
  e.ok(['report', 'B2', '-'], { cwd: other, input: JSON.stringify({ cards: { 5: { state: 'done', proof: 'tax.txt' } } }) });
  assert.equal(e.json(['show', 'B2']).state, 'landed');
  assert.equal(state(e), 'back');
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /As you were sent it: "\[see\] every total adds up"/);
}));
