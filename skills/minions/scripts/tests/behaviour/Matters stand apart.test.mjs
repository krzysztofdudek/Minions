import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, wtOf } from '../board.mjs';

const PLAIN = 'The prices of the three suppliers stand side by side.';
const AGENT = ['--by', 'w9'];
const CONSOLE = /a matter with no criterion is the console's/;

const refused = (e, args, what, opts) => {
  let r;
  assert.equal(e.wrote(() => { r = e.run(args, opts); }), false, `${args.join(' ')} records nothing`);
  assert.equal(r.code, 1, args.join(' '));
  assert.match(r.err, what);
};

const report = (e, batch, no, place, links) => {
  fs.writeFileSync(path.join(place, `${batch}.md`), 'rates\n');
  e.ok(['report', batch, '-'], { cwd: place, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: `${batch}.md` } }, links }) });
};

const closing = (e) => {
  e.board('a shop', e.passing());
  const bare = e.matter('ask the three banks');
  const shown = e.matter('a mock of the till', ['--result', 'show']);
  const his = e.matter('call the bank', ['--for', 'owner']);
  refused(e, ['done', String(bare), '--note', 'read', ...AGENT], CONSOLE);
  refused(e, ['add', 'ask the landlord', '--plain', PLAIN, '--result', 'record', '--done', ...AGENT], /filing a card as done is the console's/);
  refused(e, ['tick', String(bare), ...AGENT], /a tick is the owner's/);
  refused(e, ['done', String(his), '--note', 'called'], /the owner's own task is the owner's/);

  const place = wtOf(e.ok(['dispatch', String(bare)]));
  report(e, 'B1', bare, place);
  assert.equal(e.thing(bare).column, 'checking', 'its report does not close it');
  assert.match(e.ok(['next']), new RegExp(`card ${bare} is reported and names no criterion: read its report and close it`));
  refused(e, ['done', String(bare), '--note', 'read', ...AGENT], CONSOLE);
  refused(e, ['drop', String(bare), '--why', 'done with it', ...AGENT], /matter he ordered|words/);
  e.ok(['see', String(bare), ...AGENT]);
  assert.equal(e.thing(bare).column, 'checking', 'an agent\'s look does not close it');
  e.ok(['done', String(bare), '--note', 'read']);
  assert.equal(e.thing(bare).column, 'done');

  const till = wtOf(e.ok(['dispatch', String(shown)]));
  report(e, 'B2', shown, till, ['http://example.invalid/till']);
  assert.match(e.ok(['next']), new RegExp(`card ${shown} is reported and names no criterion`));
  assert.match(e.ok(['show', String(shown)]), /held by: the session that leads the board, which reads its report and closes it/);
  e.ok(['see', String(shown), ...AGENT]);
  assert.equal(e.thing(shown).column, 'checking', 'an agent\'s look does not close a shown matter with no criterion');
  e.ok(['done', String(shown), '--note', 'seen']);
  assert.equal(e.thing(shown).column, 'done');
};

test('on a board with a product a matter with no criterion is closed by the lead after its report, and an agent\'s close of it is refused by every way', withEnv({}, closing));
test('on a board with no product a matter with no criterion is closed by the lead after its report, and an agent\'s close of it is refused by every way', withEnv({ git: false }, closing));

const outsideTree = (e, product) => {
  e.board('a shop', product ? e.passing() : []);
  if (product) e.leaf('invoices add up');
  const agents = e.matter('compare the prices', ['--c', '[see] each price has its source']);
  const his = e.matter('call the supplier', ['--for', 'owner']);
  const listed = e.ok(['requirements']);
  assert.doesNotMatch(listed, /compare the prices|call the supplier|came from no requirement/);
  assert.doesNotMatch(JSON.stringify(e.json(['requirements'])), /compare the prices|call the supplier|"own":[1-9]/);
  const place = 'none, it is a matter: work that does not change the product stands outside the tree';
  for (const no of [agents, his]) {
    assert.equal(e.ok(['requirements', String(no)]).trim(), `card ${no}: ${place}`);
    const shown = e.ok(['show', String(no)]);
    assert.match(shown, new RegExp(`^place in the tree: ${place}$`, 'm'));
    assert.doesNotMatch(shown, /place yet|none yet/);
  }
};

test('on a board with a product the list of requirements counts no matter, and requirements and show say a matter stands outside the tree', withEnv({}, (e) => outsideTree(e, true)));
test('on a board with no product the list of requirements counts no matter, and requirements and show say a matter stands outside the tree', withEnv({ git: false }, (e) => outsideTree(e, false)));

const ownWords = (e) => {
  e.board('a shop', e.passing());
  const agents = e.matter('compare the prices', ['--c', '[see] each price has its source']);
  const his = e.matter('call the supplier', ['--for', 'owner']);
  const long = path.join(e.base, 'long.md');
  fs.writeFileSync(long, 'y'.repeat(20001));
  const doc = path.join(e.base, 'doc.md');
  fs.writeFileSync(doc, '# Prices\n');
  for (const no of [agents, his]) {
    e.ok(['edit', String(no), '--plain', 'The prices can be compared at a glance.', ...AGENT]);
    assert.equal(e.thing(no).plain, 'The prices can be compared at a glance.');
    assert.equal(e.thing(no).doc ?? null, null, 'the line is edited without the document');
    e.ok(['edit', String(no), '--doc', doc, ...AGENT]);
    assert.equal(e.thing(no).doc, '# Prices');
    assert.equal(e.thing(no).plain, 'The prices can be compared at a glance.', 'the document is edited without the line');
    refused(e, ['edit', String(no), '--doc', long, ...AGENT], /the document is 20001 characters, and a document holds at most 20000/);
  }
};

test('on a board with a product a matter keeps a line for the owner that anyone may correct and a document under the limit, each edited on its own', withEnv({}, ownWords));
test('on a board with no product a matter keeps a line for the owner that anyone may correct and a document under the limit, each edited on its own', withEnv({ git: false }, ownWords));

const readable = (e, no, by) => {
  const shown = e.ok(['show', String(no)]);
  if (by) assert.match(shown, by, `card ${no} says who closed it`);
  for (const read of [['list', 'cards'], ['next'], ['health'], ['stats']]) {
    e.ok(read);
    e.json(read);
  }
  assert.equal(e.thing(no).column, 'done');
};

const everyClose = (e) => {
  e.board('a shop', e.passing());
  let batch = 0;
  const reported = (title, flags, links) => {
    const no = e.matter(title, flags);
    const place = wtOf(e.ok(['dispatch', String(no)]));
    report(e, `B${++batch}`, no, place, links);
    return no;
  };
  const shown = (title) => reported(title, ['--result', 'show'], ['http://example.invalid/till']);
  const ways = [
    [(no) => e.ok(['done', String(no), '--note', 'read']), /looked at by lead/],
    [(no) => e.ok(['see', String(no)]), /closed by lead/],
    [(no) => e.ok(['see', String(no), '--words', 'good']), /closed by owner/],
    [(no) => { e.ok(['see', String(no), ...AGENT]); e.ok(['see', String(no), '--words', 'good']); }, /closed by owner/],
    [(no) => { e.ok(['see', String(no), ...AGENT]); e.ok(['see', String(no)]); }, /closed by lead/],
  ];
  ways.forEach(([close, by], i) => {
    const no = shown(`a mock ${i}`);
    close(no);
    readable(e, no, by);
  });
  for (const [title, words, by] of [['ask the banks', [], /closed by lead/], ['ask the landlord', ['--words', 'good'], /closed by owner/]]) {
    const no = reported(title, []);
    e.ok(['done', String(no), '--note', 'read', ...words]);
    readable(e, no, by);
  }
  readable(e, e.matter('paid the rent', ['--done', '--note', 'paid']));
  const back = e.matter('call the bank', ['--for', 'owner']);
  e.ok(['edit', String(back), '--for', 'agents', '--words', 'you call']);
  report(e, `B${++batch}`, back, wtOf(e.ok(['dispatch', String(back)])));
  e.ok(['done', String(back), '--note', 'read']);
  readable(e, back, /closed by lead/);
};

test('on a board with a product a matter with no criterion reads whole however the lead or the owner closed it, and says who did', withEnv({}, everyClose));
test('on a board with no product a matter with no criterion reads whole however the lead or the owner closed it, and says who did', withEnv({ git: false }, everyClose));

test('a criterion an agent adds to a reported matter with none is refused and does not close it, and the lead may give it one', withEnv({}, (e) => {
  e.board('a shop', e.passing());
  const no = e.matter('ask the three banks');
  report(e, 'B1', no, wtOf(e.ok(['dispatch', String(no)])));
  for (const flag of ['--c', '--add-c', '--replace-c']) refused(e, ['edit', String(no), flag, '[run] the rates are noted', ...AGENT], /a reported matter with none, is the console's/);
  assert.equal(e.thing(no).column, 'checking');
  e.ok(['edit', String(no), '--c', '[see] the rates are noted']);
}));
