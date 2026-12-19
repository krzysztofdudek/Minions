import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Env, withEnv } from './helpers.mjs';

const PLAIN = 'The owner would lose time.';

function two(fn) {
  return async () => {
    const a = new Env({ git: false });
    const b = new Env({ git: false });
    const dir = fs.mkdtempSync(path.join(a.base, 'carried-'));
    const file = (name) => path.join(dir, name);
    try {
      a.ok(['init', 'The main product', '--words', 'go']);
      b.ok(['init', 'The test machine', '--words', 'go']);
      await fn(a, b, file);
    } finally {
      await a.cleanup();
      await b.cleanup();
    }
  };
}

function twoToTest(a) {
  a.ok(['add', 'login works there', '--words', 'w', '--c', '[see] logged in', '--tag', 'rel', '--ref', 'jira:ABC-1', '--doc', '-'], { input: 'Open it and log in.' });
  a.ok(['add', 'export works there', '--words', 'w', '--c', '[owner] the file opens', '--related', '1', '--class', 'critical']);
  a.ok(['add', 'stays at home', '--words', 'w']);
  a.ok(['edit', '2', '--after', '1,3']);
  fs.writeFileSync(path.join(a.dir, 'how.txt'), 'how to log in\n');
  a.ok(['exhibit', '1', 'how.txt', '--caption', 'the steps']);
}

const cards = (e) => e.json(['list', 'cards']).cards.map((c) => c.no);
const exhibit = (e, rel) => fs.readFileSync(path.join(e.dir, '.minions', 'local', 'exhibits', ...rel.split('/')), 'utf8');

test('cards go in one file with documents, exhibits and links, and arrive as ideas that name where they came from', two((a, b, file) => {
  twoToTest(a);
  const before = a.events().length;
  assert.match(a.ok(['send', '1', '2', '--to', file('c.json')]), /linked, not sent: 3/);
  const bytes = fs.readFileSync(file('c.json'), 'utf8');
  assert.match(a.ok(['send', '1,2', '--to', file('c.json')]), /^unchanged:/);
  assert.equal(fs.readFileSync(file('c.json'), 'utf8'), bytes);
  assert.deepEqual(a.events().slice(before).map((x) => x.do), ['card.sent']);

  b.ok(['add', 'a card of its own', '--words', 'w']);
  const out = b.ok(['take', file('c.json')]);
  assert.match(out, /^2 ideas .* from card 1 of board "The main product" \([a-z0-9]+\) · without tags rel/m);
  const one = b.ok(['show', '2']);
  assert.match(one, /^came from outside: card 1 of board "The main product"/m);
  assert.match(one, /^refs: jira:ABC-1$/m);
  assert.match(one, /^ {2}Open it and log in\.$/m);
  assert.match(one, /^exhibit: 2\/how\.txt \(the steps\) · from board /m);
  assert.equal(exhibit(b, '2/how.txt'), 'how to log in\n');
  const second = b.ok(['show', '3']);
  assert.match(second, /^ideas · critical/m);
  assert.match(second, /^after: 2$/m);
  assert.match(second, /^related: 2 login works there/m);
  assert.match(second, /^linked there, not sent: 3 stays at home$/m);

  const taken = b.events().length;
  assert.match(b.ok(['take', file('c.json')]), /nothing new in this file/);
  assert.equal(b.events().length, taken);
  assert.deepEqual(cards(b), [1, 2, 3]);
}));

test('a rule of the taking board lets sent cards in, and the owner\'s words keep their series', two((a, b, file) => {
  twoToTest(a);
  a.ok(['send', '1', '--to', file('c.json')]);
  b.ok(['decide', 'take what the main board sends', '--scope', 'lead', '--accepts', 'by:board*', '--words', 'let them in']);
  assert.match(b.ok(['take', file('c.json')]), /^1 ready \(rule D1\)/m);
  a.ok(['send', '2', '--to', file('d.json')]);
  b.ok(['take', file('d.json'), '--words', 'work this one']);
  assert.match(b.ok(['show', '2']), /^accepted: owner$/m);
  assert.match(b.ok(['show', '2']), /^after: 1$/m);
}));

test('results come back as said, with exhibits and the cards found on the way; taking twice changes nothing', two((a, b, file) => {
  twoToTest(a);
  a.ok(['send', '1', '2', '--to', file('c.json')]);
  b.ok(['take', file('c.json'), '--words', 'work them']);
  fs.writeFileSync(path.join(b.dir, 'shot.txt'), 'it worked\n');
  b.ok(['exhibit', '1', 'shot.txt']);
  b.ok(['done', '1', '--note', 'logged in on the second try']);
  b.ok(['add', 'logout is dead there', '--from', '1', '--kind', 'defect', '--plain', PLAIN]);
  b.ok(['add', 'nothing to do with it', '--plain', PLAIN]);
  assert.match(b.ok(['send', '--results', 'all', '--to', file('r.json')]), /results of cards 1 2 .* 1 card found while working them: 3/);
  const sent = fs.readFileSync(file('r.json'), 'utf8');
  b.ok(['send', '--results', '1,2', '--to', file('r.json')]);
  assert.equal(fs.readFileSync(file('r.json'), 'utf8'), sent);

  const out = a.ok(['take', file('r.json')]);
  assert.match(out, /^1 · said by board "The test machine" \([a-z0-9]+\): checking there · 1 exhibit added$/m);
  assert.match(out, /^found there, filed: 4 ideas .* from card 3 of board "The test machine"/m);
  const one = a.ok(['show', '1']);
  assert.match(one, /^ready · /m);
  assert.match(one, /^said by board "The test machine" .*, not seen by this board: checking/m);
  assert.match(one, /^ {2}note: logged in on the second try$/m);
  assert.match(one, /^ {2}1\. pending: \[see\] logged in$/m);
  assert.match(one, /^exhibit: 1\/shot\.txt · from board /m);
  assert.equal(one.match(/how\.txt/g).length, 1);
  assert.match(a.ok(['show', '4']), /^came from: 1 login works there/m);
  const json = a.json(['show', '1']);
  assert.equal(json.said[0].state, 'checking');
  assert.equal(json.column, 'ready');

  const n = a.events().length;
  assert.match(a.ok(['take', file('r.json')]), /nothing new in this file/);
  assert.equal(a.events().length, n);
  assert.deepEqual(cards(a), [1, 2, 3, 4]);
}));

test('cards are matched by a label that outlives renumbering, and an older file does not undo a newer one', two((a, b, file) => {
  twoToTest(a);
  a.ok(['send', '1', '--to', file('c.json')]);
  b.ok(['take', file('c.json'), '--words', 'work it']);
  b.ok(['send', '--results', '1', '--to', file('old.json')]);
  b.ok(['done', '1', '--note', 'fine']);
  b.ok(['send', '--results', '1', '--to', file('new.json')]);
  const events = path.join(a.dir, '.minions', 'events');
  const own = fs.readdirSync(events)[0];
  const card = a.events().find((x) => x.do === 'card.add' && x.no === 1);
  fs.appendFileSync(path.join(events, own), JSON.stringify({ id: 'zzzzzzzz.1', n: 999, at: card.at, by: 'lead', do: 'renumber', target: card.id, no: 40 }) + '\n');
  assert.match(a.ok(['take', file('new.json')]), /^40 · said by .*: checking there$/m);
  assert.match(a.ok(['take', file('old.json')]), /older than what is recorded/);
  assert.match(a.ok(['show', '40']), /not seen by this board: checking/);
}));

test('a card sent from a clone that does not drive its board keeps its label on the other board, and so do the cards it links', two((a, b, file) => {
  twoToTest(a);
  a.ok(['send', '2', '--to', file('c.json')]);
  const data = JSON.parse(fs.readFileSync(file('c.json'), 'utf8'));
  data.cards[0].no = 'Gaia-Box-1';
  for (const v of Object.values(data.cards[0].linked)) v.no = 'gaia-box-3';
  fs.writeFileSync(file('c.json'), JSON.stringify(data));
  assert.match(b.ok(['take', file('c.json')]), /from card gaia-box-1 of board "The main product"/);
  const shown = b.ok(['show', '1']);
  assert.match(shown, /^came from outside: card gaia-box-1 of board "The main product"/m);
  assert.match(shown, /^linked there, not sent: gaia-box-3 /m);
}));

test('a found card sent back is recognised, and its results go home', two((a, b, file) => {
  a.ok(['add', 'check the shop', '--words', 'w']);
  a.ok(['send', '1', '--to', file('c.json')]);
  b.ok(['take', file('c.json'), '--words', 'work it']);
  b.ok(['add', 'the basket is empty', '--from', '1', '--plain', PLAIN]);
  b.ok(['send', '--results', '1', '--to', file('r.json')]);
  a.ok(['take', file('r.json')]);
  a.ok(['send', '2', '--to', file('again.json')]);
  assert.match(b.ok(['take', file('again.json')]), /^2 is the card board "The main product" .* sends: its results can go back now$/m);
  assert.deepEqual(cards(b), [1, 2]);
  b.ok(['accept', '2', '--words', 'fix it']);
  b.ok(['done', '2', '--note', 'full again']);
  b.ok(['send', '--results', '2', '--to', file('r2.json')]);
  assert.match(a.ok(['take', file('r2.json')]), /^2 · said by .* there$/m);
  assert.deepEqual(cards(a), [1, 2]);
}));

test('a file for the wrong board, a foreign file and a path in an exhibit name are refused and record nothing', two((a, b, file) => {
  twoToTest(a);
  a.ok(['send', '1', '--to', file('c.json')]);
  assert.match(a.run(['take', file('c.json')]).err, /this board wrote that file/);
  b.ok(['take', file('c.json')]);
  b.ok(['send', '--results', '1', '--to', file('r.json')]);
  assert.match(b.run(['take', file('r.json')]).err, /this board wrote that file/);
  const wrong = JSON.parse(fs.readFileSync(file('r.json'), 'utf8'));
  wrong.to.board = 'someoneelse';
  fs.writeFileSync(file('w.json'), JSON.stringify(wrong));
  assert.match(a.run(['take', file('w.json')]).err, /answers board someoneelse/);
  const evil = JSON.parse(fs.readFileSync(file('c.json'), 'utf8'));
  evil.from.board = 'other';
  evil.cards[0].exhibits[0].name = '../../escape';
  fs.writeFileSync(file('e.json'), JSON.stringify(evil));
  const n = b.events().length;
  assert.match(b.run(['take', file('e.json')]).err, /an exhibit's name is a plain file name/);
  fs.writeFileSync(file('x.json'), '{"a": 1}\n');
  assert.match(b.run(['take', file('x.json')]).err, /not a file of cards handed over/);
  assert.match(a.run(['send', '1', '--to', file('x.json')]).err, /it is left as it is/);
  assert.equal(fs.readFileSync(file('x.json'), 'utf8'), '{"a": 1}\n');
  assert.equal(b.events().length, n);
  b.ok(['add', 'local only', '--words', 'w']);
  assert.match(b.run(['send', '--results', '2', '--to', file('n.json')]).err, /did not come from another board/);
}));

test('a sent card is not started on the sending board until it is taken back', two((a, b, file) => {
  twoToTest(a);
  a.ok(['set', 'engine.tags', 'feature:work rel', '--words', 'the work and the release are on']);
  a.ok(['add', 'a card of its own', '--words', 'w', '--c', '[see] ok', '--tag', 'feature:work']);
  assert.match(a.ok(['send', '1', '--to', file('c.json')]), /^held here: card 1 .*send --back 1$/m);
  const n = a.events().length;
  a.ok(['send', '1', '--to', file('c.json')]);
  assert.equal(a.events().length, n);

  const next = a.ok(['next']);
  assert.match(next, /dispatch 4\b/);
  assert.doesNotMatch(next, /dispatch [\d ]*\b1\b/);
  assert.match(a.run(['dispatch', '1']).err, /card 1 is blocked by another board .*send --back 1/);
  assert.match(a.ok(['show', '1']), /^sent to another board in c\.json \(.*send --back 1/m);

  b.ok(['take', file('c.json'), '--words', 'work it']);
  b.ok(['done', '1', '--note', 'fine']);
  b.ok(['send', '--results', '1', '--to', file('r.json')]);
  assert.match(a.ok(['take', file('r.json')]), /1 is still held here: .*send --back 1/);
  assert.match(a.run(['dispatch', '1']).err, /blocked by another board/);

  assert.match(a.ok(['send', '--back', '1']), /card 1 is this board's again/);
  assert.doesNotMatch(a.ok(['show', '1']), /^(blocked by|sent to)/m);
  assert.match(a.ok(['send', '--back', '1']), /was not held/);
  assert.match(a.ok(['next']), /dispatch [\d ]*\b1\b/);
}));

test('a card the other board hands back is free here again, every time, and an older file frees nothing', two((a, b, file) => {
  a.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  a.ok(['add', 'fix the invoice', '--words', 'w', '--c', '[see] ok', '--area', 'x', '--tag', 'feature:work']);
  const held = (e) => /^sent to another board/m.test(e.ok(['show', '1']));
  a.ok(['send', '1', '--to', file('out1.json')]);
  b.ok(['take', file('out1.json')]);
  b.ok(['send', '1', '--to', file('back1.json')]);
  assert.match(a.ok(['take', file('back1.json')]), /^1 is the card .*results can go back now · was handed back by .*no longer held here$/m);
  assert.equal(held(a), false);
  assert.equal(held(b), true);
  assert.match(a.ok(['next']), /dispatch 1\b/);

  a.ok(['send', '1', '--to', file('out2.json')]);
  assert.match(a.ok(['take', file('back1.json')]), /nothing new in this file/);
  assert.equal(held(a), true);
  assert.match(b.ok(['take', file('out1.json')]), /nothing new in this file/);
  assert.equal(held(b), true);
  assert.match(b.ok(['take', file('out2.json')]), /^1 was handed back by .*no longer held here$/m);
  assert.equal(held(b), false);

  b.ok(['send', '1', '--to', file('back2.json')]);
  assert.match(a.ok(['take', file('back2.json')]), /^1 was handed back by /m);
  assert.equal(held(a), false);
  assert.equal(held(b), true);
}));

test('a card goes out under the same reference on the other board', two((a, b, file) => {
  a.ok(['add', 'two tickets', '--words', 'w', '--ref', 'jira:ABC-1', '--ref', 'jira:ABC-2', '--out', 'jira:ABC-2']);
  a.ok(['send', '1', '--to', file('c.json')]);
  b.ok(['take', file('c.json'), '--words', 'w']);
  const card = b.events().find((x) => x.do === 'card.add');
  assert.equal(card.out, 'jira:ABC-2');

  const data = JSON.parse(fs.readFileSync(file('c.json'), 'utf8'));
  data.cards[0].out = 'jira:OTHER-9';
  fs.writeFileSync(file('d.json'), JSON.stringify(data));
  assert.match(b.run(['take', file('d.json')]).err, /out is one of the card's refs/);
}));

test('a card taken new from a file keeps no tag that is closed here, and the take says which tags it left off', two((a, b, file) => {
  a.ok(['add', 'work there', '--words', 'w', '--c', '[see] ok', '--tag', 'release:0.2']);
  a.ok(['send', '1', '--to', file('c.json')]);
  b.ok(['tag', 'release:0.2', '--title', 'R', '--words', 'w']);
  b.ok(['tag', 'release:0.2', '--close', '--words', 'it shipped']);
  const out = b.ok(['take', file('c.json')]);
  assert.match(out, /· without tags release:0\.2, which this board has closed/);
  assert.deepEqual(b.json(['list', 'cards']).cards.find((c) => c.title === 'work there').tags, []);
}));

test('a worker brief lists the exhibits of its cards, with where each file is', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'login', '--words', 'w', '--c', '[see] ok']);
  fs.writeFileSync(path.join(e.dir, 'how.txt'), 'how\n');
  e.ok(['exhibit', '1', 'how.txt', '--caption', 'the steps']);
  e.ok(['dispatch', '1']);
  const brief = e.ok(['brief', 'B1']);
  const file = path.join(e.dir, '.minions', 'local', 'exhibits', '1', 'how.txt');
  assert.ok(brief.includes(`   exhibits, look at each:\n   - ${fs.realpathSync(file)} (the steps)`), brief);
}));

function requirementAt(a) {
  a.ok(['add', 'the login is safe', '--kind', 'requirement', '--plain', 'Only the owner gets in.', '--c', '[see] the login asks for a password', '--c', '[see] a wrong password is refused', '--words', 'agreed']);
}

const requirementsAdded = (e) => e.events().filter((x) => x.do === 'card.add' && x.kind === 'requirement');

test('a card that names requirements goes with them: they arrive as proposals, and the card holds no text of its own', two((a, b, file) => {
  requirementAt(a);
  a.ok(['add', '--under', '1.2', '--words', 'w']);
  assert.match(a.ok(['send', '2', '--to', file('c.json')]), /^1 requirement they name goes with them: 1$/m);
  const sent = JSON.parse(fs.readFileSync(file('c.json'), 'utf8'));
  assert.equal(sent.leaves.length, 1);
  assert.equal(sent.leaves[0].title, 'the login is safe');
  assert.equal(sent.leaves[0].criteria.length, 2);
  assert.deepEqual(sent.cards[0].brings, [{ leaf: sent.leaves[0].id, criteria: [2] }]);
  assert.deepEqual(sent.cards[0].criteria, []);

  const out = b.ok(['take', file('c.json')]);
  assert.doesNotMatch(a.ok(['send', '2', '--to', file('again.json')]), /linked, not sent/);
  assert.match(out, /^proposed as a requirement: /m);
  const [leaf] = requirementsAdded(b);
  assert.equal(leaf.beyond, true);
  assert.equal(leaf.origin.card, sent.leaves[0].id);
  assert.equal(b.events().find((x) => x.do === 'card.add' && x.brings).brings[0].ref, leaf.id);
  assert.match(b.ok(['show', '2']), /criterion 2 of requirement 1/);
  assert.equal(b.json(['show', '1']).column, 'ideas');

  const taken = b.events().length;
  assert.match(b.ok(['take', file('c.json')]), /nothing new in this file/);
  assert.equal(b.events().length, taken);
  assert.equal(requirementsAdded(b).length, 1);
}));

test('a file whose card names a requirement it does not hold, a criterion that requirement lacks, or criteria of its own is refused and records nothing', two((a, b, file) => {
  requirementAt(a);
  a.ok(['add', '--under', '1.2', '--words', 'w']);
  a.ok(['send', '2', '--to', file('c.json')]);
  const good = JSON.parse(fs.readFileSync(file('c.json'), 'utf8'));
  const refused = (edit, what) => {
    const data = JSON.parse(JSON.stringify(good));
    edit(data);
    fs.writeFileSync(file('bad.json'), JSON.stringify(data));
    const n = b.events().length;
    assert.match(b.run(['take', file('bad.json')]).err, what);
    assert.equal(b.events().length, n);
  };
  refused((d) => { d.cards[0].brings[0].leaf = 'abcdefgh.9'; }, /names a requirement the file does not hold/);
  refused((d) => { d.cards[0].brings[0].criteria = [3]; }, /names criterion 3 of requirement/);
  refused((d) => { d.cards[0].criteria = [{ text: 'a password is asked', by: 'see' }]; }, /holds criteria of its own/);
  refused((d) => { d.leaves[0].kind = 'task'; }, /is not a requirement/);
}));

test('a requirement this board holds is named again, not filed twice, and a criterion it lacks here refuses the file', two((a, b, file) => {
  requirementAt(a);
  a.ok(['add', '--under', '1.2', '--words', 'w']);
  a.ok(['add', '--under', '1.1', '--words', 'w']);
  a.ok(['send', '2', '--to', file('c.json')]);
  b.ok(['take', file('c.json')]);
  a.ok(['send', '3', '--to', file('d.json')]);
  b.ok(['take', file('d.json')]);
  const [leaf] = requirementsAdded(b);
  assert.equal(requirementsAdded(b).length, 1);
  const names = b.events().filter((x) => x.do === 'card.add' && x.brings).map((x) => x.brings[0].ref);
  assert.deepEqual(names, [leaf.id, leaf.id]);

  const more = JSON.parse(fs.readFileSync(file('c.json'), 'utf8'));
  more.leaves[0].criteria.push({ text: 'a reset link is sent', by: 'see' });
  more.cards[0].brings[0].criteria = [3];
  fs.writeFileSync(file('e.json'), JSON.stringify(more));
  const n = b.events().length;
  assert.match(b.run(['take', file('e.json')]).err, /which this board holds with 2/);
  assert.equal(b.events().length, n);
}));

test('a card found while working one that names a requirement names it back on the sending board, which already holds it', two((a, b, file) => {
  requirementAt(a);
  a.ok(['add', '--under', '1.2', '--words', 'w']);
  a.ok(['send', '2', '--to', file('c.json')]);
  b.ok(['take', file('c.json'), '--words', 'work it']);
  b.ok(['add', '--from', '2', '--under', '1.1', '--words', 'w']);
  b.ok(['send', '--results', 'all', '--to', file('r.json')]);
  a.ok(['take', file('r.json')]);
  assert.equal(requirementsAdded(a).length, 1);
  const found = a.events().filter((x) => x.do === 'card.add' && x.brings).pop();
  assert.deepEqual(found.brings, [{ ref: requirementsAdded(a)[0].id, criteria: [1] }]);
}));

const readsAs = (e, no) => e.ok(['show', String(no)]).split('\n').filter((l) => /^ {2}\d+\. /.test(l)).map((l) => l.replace(/^ {2}\d+\. (\w+: )?/, ''));
const lastCard = (e) => e.json(['list', 'cards']).cards.filter((c) => /\(/.test(c.title)).pop();

test('a requirement sent beside the card that names it is taken, and so is one found while working on it', two((a, b, file) => {
  requirementAt(a);
  a.ok(['add', '--under', '1.2', '--words', 'w']);
  a.ok(['send', '1', '2', '--to', file('both.json')]);
  assert.equal(b.run(['take', file('both.json')]).code, 0);
  a.ok(['send', '2', '--to', file('one.json')]);
  b.ok(['take', file('one.json'), '--words', 'work it']);
  const work = b.json(['list', 'cards']).cards.find((c) => c.title.startsWith('the login is safe (criterion 2)')).no;
  b.ok(['add', 'the reset mail arrives', '--kind', 'requirement', '--from', String(work), '--plain', 'The mail comes.', '--c', '[see] a mail arrives', '--words', 'w']);
  const found = b.json(['list', 'cards']).cards.find((c) => c.title === 'the reset mail arrives').no;
  b.ok(['add', '--under', `${found}.1`, '--from', String(work), '--words', 'w']);
  b.ok(['send', '--results', String(work), '--to', file('r.json')]);
  assert.equal(a.run(['take', file('r.json')]).code, 0);
  const proposal = requirementsAdded(a).find((x) => x.title === 'the reset mail arrives');
  assert.ok(proposal);
  assert.deepEqual(a.events().filter((x) => x.do === 'card.add' && x.brings).pop().brings, [{ ref: proposal.id, criteria: [1] }]);
}));

test('a card that travels with a change of its requirement arrives reading the words it was sent with', two((a, b, file) => {
  requirementAt(a);
  a.ok(['add', '--under', '1.2', '--words', 'w']);
  a.ok(['edit', '1', '--replace-c', '[see] the login asks for a password', '--replace-c', '[see] three wrong passwords lock the login', '--with', '2', '--words', 'w']);
  a.ok(['add', 'the basket', '--kind', 'requirement', '--plain', 'The basket works.', '--c', '[see] the basket opens', '--words', 'w']);
  a.ok(['add', '--under', '3.1', '--words', 'w']);
  a.ok(['edit', '3', '--add-c', '[see] the basket keeps its goods', '--with', '4', '--words', 'w']);
  a.ok(['edit', '4', '--under', '3.2']);
  for (const [no, words] of [[2, ['[see] three wrong passwords lock the login']], [4, ['[see] the basket keeps its goods']]]) {
    assert.deepEqual(readsAs(a, no), words);
    a.ok(['send', String(no), '--to', file(`${no}.json`)]);
    assert.equal(b.run(['take', file(`${no}.json`)]).code, 0);
    assert.deepEqual(readsAs(b, lastCard(b).no), words);
  }
}));

test('a card that names a requirement as a whole sends the criteria its change brings', two((a, b, file) => {
  requirementAt(a);
  a.ok(['add', '--under', '1', '--words', 'w']);
  a.ok(['edit', '1', '--add-c', '[see] a reset link is sent', '--with', '2', '--words', 'w']);
  const words = ['[see] a reset link is sent'];
  assert.deepEqual(readsAs(a, 2), words);
  a.ok(['send', '2', '--to', file('c.json')]);
  assert.equal(b.run(['take', file('c.json')]).code, 0);
  assert.deepEqual(readsAs(b, lastCard(b).no), words);
}));

test('cards that read one requirement in two ways are not sent in one file', two((a, b, file) => {
  requirementAt(a);
  a.ok(['add', '--under', '1.2', '--words', 'w']);
  a.ok(['edit', '1', '--replace-c', '[see] the login asks for a password', '--replace-c', '[see] three wrong passwords lock the login', '--with', '2', '--words', 'w']);
  a.ok(['add', '--under', '1.1', '--words', 'w']);
  const refused = a.run(['send', '2', '3', '--to', file('both.json')]);
  assert.notEqual(refused.code, 0);
  assert.match(refused.err, /card 3 reads requirement 1 in other words than card 2/);
  assert.equal(fs.existsSync(file('both.json')), false);
}));

test('a card that names a criterion of a held copy is read by its words, not by its number', two((a, b, file) => {
  requirementAt(a);
  a.ok(['add', '--under', '1.2', '--words', 'w']);
  a.ok(['send', '2', '--to', file('c.json')]);
  b.ok(['take', file('c.json')]);
  const copy = b.json(['list', 'cards']).cards.find((c) => c.title === 'the login is safe').no;
  b.ok(['edit', String(copy), '--replace-c', '[see] a wrong password is refused', '--replace-c', '[see] the login asks for a password', '--words', 'w']);
  a.ok(['add', '--under', '1.1', '--words', 'w']);
  a.ok(['send', '3', '--to', file('d.json')]);
  assert.equal(b.run(['take', file('d.json')]).code, 0);
  assert.deepEqual(readsAs(b, lastCard(b).no), ['[see] the login asks for a password']);
}));

test('a card that names a criterion this board holds in no words is refused, and records nothing', two((a, b, file) => {
  requirementAt(a);
  a.ok(['add', '--under', '1.2', '--words', 'w']);
  a.ok(['send', '2', '--to', file('c.json')]);
  b.ok(['take', file('c.json')]);
  a.ok(['edit', '1', '--replace-c', '[see] a reset link is sent', '--replace-c', '[see] a wrong password is refused', '--words', 'w']);
  a.ok(['add', '--under', '1.1', '--words', 'w']);
  a.ok(['send', '3', '--to', file('d.json')]);
  const n = b.events().length;
  const r = b.run(['take', file('d.json')]);
  assert.notEqual(r.code, 0);
  assert.match(r.err, /names criterion "a reset link is sent" of requirement "the login is safe", which this board holds with 2, none of them in those words/);
  assert.equal(b.events().length, n);
}));
