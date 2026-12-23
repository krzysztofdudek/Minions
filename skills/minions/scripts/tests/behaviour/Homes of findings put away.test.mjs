import { test } from 'node:test';
import { withEnv } from '../board.mjs';
import { board, landThrough, orders, staysHome } from '../Mended findings kit.mjs';

for (const order of orders(['dropped', 'taken by another batch'])) {
  test(`a finding has a home after the landing: shown by a ${order.by}, breaking a ${order.breaks}, its card ${order.fate}, failing ${order.where}`, withEnv({}, (e) => {
    board(e);
    staysHome(e, landThrough(e, order), order);
  }));
}
