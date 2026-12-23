import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile } from '../board.mjs';
import { begunAgain, board, hasHome, landThrough, orders, sent, staysHome } from '../Mended findings kit.mjs';

// a verdict given after the cancel meets no branch of its batch, so only the next batch's work can fail there
const LATE = 'taken along and left out, the verdict given after the cancel';

for (const order of orders(['taken along and left out', LATE]).filter((x) => x.fate !== LATE || x.where === 'on the branch')) {
  test(`a finding has a home after the landing: shown by a ${order.by}, breaking a ${order.breaks}, its card ${order.fate}, failing ${order.where}`, withEnv({}, (e) => {
    board(e);
    staysHome(e, landThrough(e, order), order);
  }));
}

// each order in which nobody hands a finding of a cancelled batch on: what it is about, what comes before the verdict, and what comes after it
const STRANDED = {
  'about no card, its batch cancelled': { about: false, after: begunAgain, why: 'B1 was cancelled, and no card holds it' },
  'about no card, the verdict given after the cancel': { about: false, meanwhile: begunAgain, why: 'B1 was closed before the verdict, and no card holds it' },
  'about a card another batch took before the verdict': {
    meanwhile: (x) => {
      begunAgain(x);
      x.e.ok(['dispatch', String(x.card)]);
    },
    why: 'B1 was closed before the verdict, and no card holds it',
  },
  'about a card closed by hand after the cancel': {
    after: (x) => {
      begunAgain(x);
      assert.equal(x.e.json(['list', 'findings']).findings.length, 0, 'it waits with its card');
      return x.e.ok(['done', String(x.card), '--note', 'merged by hand']);
    },
    why: 'its card was closed with no batch',
  },
};

for (const [what, { about = true, meanwhile, after, why }] of Object.entries(STRANDED)) {
  for (const order of orders([what]).filter((x) => x.where === 'on the branch')) {
    test(`a finding goes to the list when nobody hands it on, and what the owner drops there is ended: ${what}, shown by a ${order.by}, breaking a ${order.breaks}`, withEnv({}, (e) => {
      board(e);
      commitFile(e.dir, 'tests.txt', 'the page is safe\n', 'the test');
      const x = sent(e, { ...order, about, meanwhile });
      const said = after ? after(x) : x.said;
      const { card, state } = hasHome(e, order);
      assert.equal(state, 'list');
      assert.match(said, new RegExp(`^"the page is open" \\(V1\\.1\\) is card ${card} on the list of findings: ${why}$`, 'm'));
      assert.match(e.run(['gate']).all, new RegExp(`held in ideas: ${card} \\(blocker of V1\\)`));
      e.ok(['drop', String(card), '--why', 'not wanted', '--words', 'drop it']);
      assert.equal(hasHome(e, order).state, 'ended');
    }));
  }
}
