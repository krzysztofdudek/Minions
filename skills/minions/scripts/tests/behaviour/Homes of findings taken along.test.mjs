import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile } from '../board.mjs';
import { board, hasHome, landThrough, orders, sent, staysHome } from '../Mended findings kit.mjs';

for (const order of orders(['taken along and left out'])) {
  test(`a finding has a home after the landing: shown by a ${order.by}, breaking a ${order.breaks}, its card ${order.fate}, failing ${order.where}`, withEnv({}, (e) => {
    board(e);
    staysHome(e, landThrough(e, order), order);
  }));
}

for (const order of orders(['cancelled']).filter((x) => x.where === 'on the branch')) {
  test(`a finding about no card goes to the list when its batch is cancelled, and what the owner drops there is ended: shown by a ${order.by}, breaking a ${order.breaks}`, withEnv({}, (e) => {
    board(e);
    commitFile(e.dir, 'tests.txt', 'the page is safe\n', 'the test');
    sent(e, { ...order, about: false });
    const said = e.ok(['cancel', 'B1', '--why', 'begun again']);
    const { card, state } = hasHome(e, order);
    assert.equal(state, 'list');
    assert.match(said, new RegExp(`^"the page is open" \\(V1\\.1\\) is card ${card} on the list of findings: B1 was cancelled, and no card holds it$`, 'm'));
    assert.match(e.run(['gate']).all, new RegExp(`held in ideas: ${card} \\(blocker of V1\\)`));
    e.ok(['drop', String(card), '--why', 'not wanted', '--words', 'drop it']);
    assert.equal(hasHome(e, order).state, 'ended');
  }));
}
