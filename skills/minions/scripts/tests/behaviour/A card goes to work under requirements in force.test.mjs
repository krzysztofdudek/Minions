import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const words = ['--words', 'do it'];
const TAG = 'work';
const column = (e, no) => e.thing(no).column;
const filed = (out) => Number(out.match(/^(\d+) /m)[1]);
const names = (no) => new RegExp(`requirement ${no}\\b`);

// a requirement under the board's one top, proposed until the owner's words are given
const proposed = (e, top, title) => filed(e.ok(['add', title, '--kind', 'requirement', '--from', String(top), '--plain', `${title}.`, '--c', '[see] ok']));

test('accept, add with words, dispatch and the engine refuse a card while a requirement it names is not agreed, changed since it was agreed, stale or pruned, and each names the requirement', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  e.ok(['tag', TAG, '--title', 'The work', '--words', 'w']);
  const good = e.leaf('receipts print');
  const top = good - 1;
  const open = proposed(e, top, 'refunds work');
  const changed = filed(e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', String(top), '--c', '[see] ok', '--doc', '-', ...words], { input: '# Rate\nOld.\n' }));
  const holder = e.leaf('a holder', []);
  const stale = filed(e.ok(['add', 'under the holder', '--kind', 'requirement', '--from', String(holder), '--plain', 'p.', '--c', '[see] ok', ...words]));
  const gone = e.leaf('pruned away');

  const bad = { [open]: 'is proposed, not agreed', [changed]: 'changed since it was agreed', [stale]: 'is stale', [gone]: 'is pruned' };
  const ready = {};
  for (const no of [stale, gone]) ready[no] = filed(e.ok(['add', '--under', `${no}.1`, '--tag', TAG, ...words]));
  e.ok(['edit', String(changed), '--doc', '-'], { input: '# Rate\nNew.\n' });
  e.ok(['edit', String(holder), '--plain', 'The holder says something else.', ...words]);
  e.ok(['prune', '--branch', String(gone), 'the whole of it', '--why', 'not wanted', ...words]);

  for (const [no, why] of Object.entries(bad)) {
    const add = e.run(['add', '--under', `${no}.1`, '--again', ...words]);
    assert.notEqual(add.code, 0, `add under ${why}: ${add.all}`);
    assert.match(add.all, names(no));
  }
  for (const [no, why] of Object.entries(bad)) {
    const waiting = filed(e.ok(['add', '--under', `${no}.1`, '--again']));
    const accept = e.run(['accept', String(waiting), ...words]);
    assert.notEqual(accept.code, 0, `accept under ${why}: ${accept.all}`);
    assert.match(accept.all, names(no));
    assert.equal(column(e, waiting), 'ideas');
  }
  for (const [no, card] of Object.entries(ready)) {
    const out = e.run(['dispatch', String(card), '--here']);
    assert.notEqual(out.code, 0, `dispatch under ${bad[no]}: ${out.all}`);
    assert.match(out.all, names(no));
  }
  e.ok(['set', 'engine.tags', TAG, ...words]);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
  e.ok(['engine', 'on', ...words]);
  e.round();
  for (const card of Object.values(ready)) assert.equal(column(e, card), 'ready', 'the engine hands none of them out');
}));

test('one yes of the owner takes in a card filed with the requirement it builds', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  const top = e.leaf('receipts print') - 1;
  const req = proposed(e, top, 'refunds work');
  const card = filed(e.ok(['add', '--under', `${req}.1`]));
  assert.equal(column(e, card), 'ideas');
  const out = e.ok(['accept', String(req), String(card), ...words]);
  assert.match(out, new RegExp(`accepted ${req} ${card}|accepted ${card} ${req}`));
  assert.equal(column(e, card), 'ready');
}));

test('On a new board a card that names a criterion of the first requirement the owner agreed enters Ready, though no other requirement hangs above or under that one.', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  const req = filed(e.ok(['add', 'the shop sells', '--kind', 'requirement', '--plain', 'It sells.', '--c', '[see] a sale is taken', ...words]));
  const card = filed(e.ok(['add', '--under', `${req}.1`, ...words]));
  assert.equal(column(e, card), 'ready');
  e.ok(['dispatch', String(card), '--here']);
  assert.equal(column(e, card), 'doing');
}));

test('Once a board holds an agreed requirement, another product, or none, takes the owner\'s words', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  assert.equal(e.run(['set', 'product', 'other']).code, 0, 'the first product of a board stays free to name');
  e.leaf('receipts print');
  for (const value of ['none', 'repo']) {
    const out = e.run(['set', 'product', value]);
    assert.equal(out.code, 1, out.all);
    assert.match(out.err, /setting product is the owner's: it needs his exact words/);
  }
  assert.equal(e.run(['set', 'product', 'none', ...words]).code, 0);
}));
