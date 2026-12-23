import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf } from '../board.mjs';

const words = ['--words', 'tak'];
const PLAIN = 'A customer gets a receipt by mail and need not keep the paper one.';

// 1 the shop holds 2 invoices; card 3 brings the code to them and is in work in B1
function shop(e) {
  e.board('a shop that sells', words);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every total adds up', ...words]);
  e.ok(['add', '--under', '2.1', ...words]);
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'total.txt', 'x\n', '3: a total');
  return wt;
}

// the printed command's arguments as a shell reads them
const argsOf = (line) => [...line.replace(/^.*?\bminions(?:\.mjs)?"? /, '').matchAll(/"((?:\\.|[^"\\])*)"|(\S+)/g)].map((m) => (m[1] != null ? m[1].replace(/\\(.)/g, '$1') : m[2]));

const report = (e, cwd, input) => e.run(['report', 'B1', '-'], { cwd, input: JSON.stringify(input) });
const DONE = { 3: { state: 'done', proof: 'total.txt' } };

test('the command that the refusal of a found entry with "for" or "result" prints files what the entry held once its blanks are filled in', withEnv({}, (e) => {
  const wt = shop(e);
  const held = [
    [{ for: 'owner', title: 'call the supplier', plain: PLAIN }, { '<what it is about>': 'the price is open' }],
    [{ for: 'owner', plain: PLAIN, why: 'the price is open' }, { '<title>': 'call the bank' }],
    [{ result: 'record', title: 'a note of "fonts"', criteria: ['[see] written'] }, { '…': PLAIN }],
    [{ result: 'show', title: 'a mock of the till', plain: PLAIN, criteria: ['[see] the till shows'], requirement: 2 }, {}],
  ];
  for (const [entry, blanks] of held) {
    const said = report(e, wt, { cards: DONE, found: [entry] }).err;
    const line = /with (.*?add .*?); nothing is recorded/.exec(said)[1];
    const args = argsOf(line).map((a) => blanks[a] ?? a);
    const filed = e.ok(args, { cwd: wt });
    const no = /^(\d+) /m.exec(filed)[1];
    const got = e.thing(no);
    assert.equal(got.title, entry.title ?? blanks['<title>']);
    const shown = e.ok(['show', no]);
    if (entry.for) assert.match(shown, /^the owner's own task, proposed by /m);
    else assert.match(shown, /matter/);
    for (const c of entry.criteria ?? []) assert.ok(shown.includes(c.replace(/^\[see\] /, '')), shown);
  }
}));

test('a leaf proposed in a report from a batch whose cards name none is filed with an answer that says it stands outside the tree and how to hang it', withEnv({}, (e) => {
  e.board('a shop that sells', words);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'a note of prices', '--result', 'record', '--plain', PLAIN, '--c', '[see] written', ...words]);
  const cwd = wtOf(e.ok(['dispatch', '2']));
  const said = e.ok(['report', 'B1', '-'], { cwd, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'the prices', doc: '# Prices' } }, found: [{ title: 'a receipt goes out by mail', plain: PLAIN, criteria: ['[see] a receipt arrives'] }] }) });
  const [, no, line] = /^(\d+) proposed as a requirement outside the tree: .* with (.*edit .*)$/m.exec(said);
  e.ok(argsOf(line).map((a) => (a === '<requirement>' ? '1' : a)));
  assert.match(e.ok(['show', no]), /^hangs under: requirement 1 \(the shop\)$/m);
}));

test('a matter\'s report that brings a change of the product is told to put it under "found", and that files it', withEnv({}, (e) => {
  e.board('a shop that sells', words);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'a note of prices', '--result', 'record', '--plain', PLAIN, '--c', '[see] written', ...words]);
  const cwd = wtOf(e.ok(['dispatch', '2']));
  const cards = { 2: { state: 'done', proof: 'the prices', doc: '# Prices' } };
  const said = report(e, cwd, { cards, landing_message: 'note' }).err;
  const [, entry, line] = /^do: put under "found" of the report (\{.*\}), take "landing_message" out, then (.*)$/m.exec(said);
  const found = [JSON.parse(entry.replace('<what the product will promise>', 'a receipt goes out by mail').replace('"…"', JSON.stringify(PLAIN)).replace('[run] …', '[see] a receipt arrives'))];
  assert.match(e.ok(argsOf(line), { cwd, input: JSON.stringify({ cards, found }) }), /proposed as a requirement/);
}));
