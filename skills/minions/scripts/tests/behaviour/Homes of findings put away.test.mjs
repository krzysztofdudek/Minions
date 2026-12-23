import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { board, landThrough, orders } from '../Mended findings kit.mjs';

// after any landing each confirmed finding of its reviews is ended with who and why, stands on an open card, or stands on the list the owner reads
function hasHome(e, order) {
  const said = JSON.stringify(order);
  assert.equal(e.thing('B1').state, 'landed', said);
  const { confirmed } = e.thing('V1');
  assert.equal(confirmed.length, 1, said);
  const [x] = confirmed;
  if (x.state === 'ended') assert.ok(x.by && x.why, `${said}: ended by ${x.by}, because ${x.why}`);
  else if (x.state === 'list') assert.ok(e.json(['list', 'findings']).findings.some((c) => c.no === x.card), said);
  else if (x.state === 'card') {
    assert.ok(!['done', 'dropped'].includes(e.thing(x.card).column), said);
    assert.match(e.ok(['show', String(x.card)]), /the page is open/, said);
  } else {
    assert.equal(x.state, 'batch', said);
    assert.ok(x.batches.length && x.batches.every((b) => b !== 'B1' && ['open', 'back', 'reported'].includes(e.thing(b).state)), `${said}: ${x.batches}`);
  }
}

for (const order of orders(['dropped', 'taken by another batch'])) {
  test(`a finding has a home after the landing: shown by a ${order.by}, breaking a ${order.breaks}, its card ${order.fate}, failing ${order.where}`, withEnv({}, (e) => {
    board(e);
    landThrough(e, order);
    hasHome(e, order);
  }));
}
