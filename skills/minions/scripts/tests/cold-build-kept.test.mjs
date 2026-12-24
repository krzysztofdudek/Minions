import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, yesterday } from './helpers.mjs';
import { readBoard } from '../lib/boards.mjs';
import { Board } from '../lib/state.mjs';
import { planChanges } from '../lib/planchanges.mjs';

const of = (ch, no) => ch.cards.find((c) => c.no === no);

test('a later build of the board state takes its owner\'s last look from the build before and folds it no second time', withEnv({}, (e, t) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'Print the invoice', '--c', '[see] it prints', '--words', 'w']);
  e.ok(['add', 'A dark theme', '--kind', 'idea', '--plain', 'The page glares at night.']);
  yesterday(e);
  e.ok(['edit', '1', '--title', 'Print the invoice on paper', '--words', 'on paper']);
  planChanges(readBoard(e.dir));
  const later = readBoard(e.dir);
  const apply = Board.prototype.apply;
  let folded = 0;
  t.mock.method(Board.prototype, 'apply', function (ev) {
    folded++;
    return apply.call(this, ev);
  });
  assert.equal(of(planChanges(later), 1).was.title, 'Print the invoice');
  assert.equal(folded, 0, 'the owner\'s last look is folded by the build before, not by this one');
  e.ok(['add', 'Print the cover', '--c', '[see] it prints', '--words', 'the cover too']);
  const newer = readBoard(e.dir);
  folded = 0;
  assert.equal(of(planChanges(newer), 1).was.title, 'Print the invoice');
  assert.equal(folded, 0, 'a record that grew after the owner\'s last look does not make the look fold again');
}));
