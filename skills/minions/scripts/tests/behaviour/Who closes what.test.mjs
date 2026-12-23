import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, inlineScript } from '../board.mjs';

const WHY = ['--why', 'not now'];
const WORDS = ['--words', 'do that'];
const agent = { env: { MINIONS_BY: 'w9' } };
const PLAIN = ['--plain', 'The owner meets this every day.'];
const RECORD = ['--result', 'record', '--c', '[see] ok'];

const refused = (e, args, why, opts) => {
  let r;
  assert.equal(e.wrote(() => { r = e.run(args, opts); }), false, `nothing is recorded by ${args.join(' ')}`);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, why, `${args.join(" ")}\n${r.err}`);
};

const column = (e, no) => e.thing(String(no)).column;

test('putting away an accepted card and dropping a matter he ordered take his words, from the lead too', withEnv({}, (e) => {
  e.board('a shop');
  const card = e.card('it is safe', '[see] it is');
  const matter = e.matter('write to them', RECORD);
  for (const no of [card, matter]) refused(e, ['defer', String(no), ...WHY], /is the owner's: .* it needs his exact words/);
  refused(e, ['drop', String(matter), ...WHY], /it is a matter he ordered, so it needs his exact words/);
  refused(e, ['drop', String(matter), ...WHY], /his exact words|w9/, agent);
  e.ok(['defer', String(card), ...WHY, ...WORDS]);
  e.ok(['drop', String(matter), ...WHY, ...WORDS]);
  assert.equal(column(e, card), 'parked');
  assert.equal(column(e, matter), 'dropped');
}));

test('the lead drops a card that names criteria with a reason and they still read not met, and an agent is refused', withEnv({}, (e) => {
  e.board('a shop');
  const req = e.leaf('it is safe', '[see] nobody sees it');
  const card = Number(e.ok(['add', '--under', `${req}.1`, '--words', 'do it']).match(/^(\d+) /m)[1]);
  refused(e, ['drop', String(card), ...WHY], /w9/, agent);
  refused(e, ['drop', String(card)], /keeps its reason/);
  e.ok(['drop', String(card), ...WHY]);
  assert.equal(column(e, card), 'dropped');
  assert.match(e.ok(['show', String(req)]), /not met/);
}));

test('what his words put away or dropped comes back with his words, other accepted cards by the lead, and nothing into a closed tag', withEnv({}, (e) => {
  e.board('a shop');
  const byWords = e.card('it is safe', '[see] it is');
  const byLead = e.card('it is fast', '[see] it is', ['--tag', 'old']);
  e.ok(['drop', String(byWords), ...WHY, ...WORDS]);
  refused(e, ['reopen', String(byWords), ...WHY], /his words put it where it is, so it needs his exact words/);
  e.ok(['drop', String(byLead), ...WHY]);
  refused(e, ['reopen', String(byLead), ...WHY], /w9/, agent);
  e.ok(['reopen', String(byLead), ...WHY]);
  assert.equal(column(e, byLead), 'ready');
  e.ok(['drop', String(byLead), ...WHY]);
  e.ok(['tag', 'old', '--close']);
  refused(e, ['reopen', String(byLead), ...WHY, ...WORDS], /the tag old is closed/);
  e.ok(['reopen', String(byWords), ...WHY, ...WORDS]);
}));

test('the lead cannot undo his words by dropping what his words put away', withEnv({}, (e) => {
  e.board('a shop');
  const card = e.card('it is safe', '[see] it is');
  e.ok(['defer', String(card), ...WHY, ...WORDS]);
  refused(e, ['drop', String(card), ...WHY], /his words put it where it is/);
}));

test('a tag that holds accepted cards is put away with his words, and what his words put away comes back with them', withEnv({}, (e) => {
  e.board('a shop');
  e.card('it is safe', '[see] it is', ['--tag', 'next']);
  refused(e, ['tag', 'next', '--park'], /which holds accepted cards, is the owner's/);
  e.ok(['tag', 'next', '--park', ...WORDS]);
  refused(e, ['tag', 'next', '--unpark'], /his words put it where it is/);
  e.ok(['tag', 'next', '--unpark', ...WORDS]);
}));

// thing that waits for him × act × who asks
test('a finding, a matter or a proposal that waits for him is put away or dropped only with his words or by the one who filed it', withEnv({}, (e) => {
  e.board('a shop');
  const req = e.leaf('it is safe', '[see] nobody sees it');
  const file = (args) => Number(e.ok(['add', ...args], agent).match(/^(\d+) /m)[1]);
  const finding = () => file(['--under', `${req}.1`, '--kind', 'defect', '--probe', inlineScript('process.exit(1);\n'), '--again']);
  const matter = () => file(['tell them', ...PLAIN, ...RECORD, '--again']);
  for (const make of [finding, matter]) {
    for (const verb of ['defer', 'drop']) {
      const no = make();
      refused(e, [verb, String(no), ...WHY], /that waits for him, so it takes his exact words, or w9, who filed it/);
      refused(e, [verb, String(no), ...WHY], /w9, who filed it/, { env: { MINIONS_BY: 'w8' } });
      e.ok([verb, String(no), ...WHY], agent);
      const other = make();
      e.ok([verb, String(other), ...WHY, ...WORDS]);
    }
  }
  const mine = () => Number(e.ok(['add', 'ask them', ...PLAIN, ...RECORD, '--again']).match(/^(\d+) /m)[1]);
  const own = mine();
  refused(e, ['drop', String(own), ...WHY], /a matter that waits for him, so it takes his exact words, or lead, who filed it/, agent);
  e.ok(['drop', String(own), ...WHY]);
  const prune = () => e.ok(['prune', String(req), 'on a phone', '--why', 'nobody does'], agent).match(/\bX\d+\b/)[0];
  const one = prune();
  refused(e, ['prune', 'drop', one, ...WHY], /a proposal that waits for him, so it takes his exact words, or w9/);
  e.ok(['prune', 'drop', one, ...WHY], agent);
  e.ok(['prune', 'drop', prune(), ...WHY, ...WORDS]);
}));
