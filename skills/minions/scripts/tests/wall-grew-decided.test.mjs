import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, wtOf } from './helpers.mjs';
import { fold } from '../lib/state.mjs';
import { wallJson } from '../lib/wall.mjs';

const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// two top branches: 1 holds 2, 3 holds 4
function tree(e) {
  e.ok(['init', 'a shop that sells', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, ...words]);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Money adds up.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[owner] every invoice adds up', ...words]);
  e.ok(['add', 'the shop opens', '--kind', 'requirement', '--plain', 'The shop opens.', ...words]);
  e.ok(['add', 'doors open', '--kind', 'requirement', '--from', '3', '--plain', 'The doors open.', '--c', '[see] the doors open', ...words]);
}

test('the board\'s state ranks the cards the owner ordered by the agent time of what grew from them in a period, for the whole board and for each branch, with the count of those cards', withEnv({}, (e) => {
  tree(e);
  e.older(['add', 'invoice totals', '--from', '2', '--c', '[see] ok', '--plain', 'Invoices show their totals.', ...words]);
  e.older(['add', 'a cent goes missing', '--plain', 'A cent goes missing on long invoices.', '--from', '5', '--c', '[see] ok'], { env: { MINIONS_BY: 'w1' } });
  e.older(['add', 'the cent again on credit notes', '--plain', 'Credit notes lose a cent too.', '--from', '6', '--c', '[see] ok'], { env: { MINIONS_BY: 'w1' } });
  e.older(['add', 'door sensor', '--from', '4', '--c', '[see] ok', ...words]);
  e.older(['add', 'the sensor misses a door', '--plain', 'The sensor misses a door.', '--from', '8', '--c', '[see] ok'], { env: { MINIONS_BY: 'w1' } });
  e.older(['add', 'a lone card', '--c', '[see] ok', '--plain', 'A lone card.']);
  e.ok(['accept', '6', '7', '9', ...words]);
  wtOf(e.ok(['dispatch', '6', '7']));
  wtOf(e.ok(['dispatch', '9']));
  const events = e.events();
  const [money, doors] = events.filter((x) => x.do === 'batch.open');
  const b0 = fold(events);
  let seq = 0;
  const extra = (x) => ({ id: `t.${++seq}`, n: b0.n + seq, by: 'engine', ...x });
  const b = fold([...events,
    extra({ do: 'agent.start', no: 1, at: ago(3 * 24 * HOUR), role: 'worker', ref: money.id }),
    extra({ do: 'agent.end', agent: 't.1', at: ago(3 * 24 * HOUR - 60000), secs: 4000 }),
    extra({ do: 'agent.start', no: 2, at: ago(2 * HOUR), role: 'worker', ref: doors.id }),
    extra({ do: 'agent.end', agent: 't.3', at: ago(HOUR), secs: 600 }),
    extra({ do: 'agent.start', no: 3, at: ago(2 * HOUR), role: 'worker', ref: money.id }),
    extra({ do: 'agent.end', agent: 't.5', at: ago(HOUR), secs: 200 })]);
  const { grew, kin } = wallJson(b);
  const pick = (k, key) => grew[k].filter((r) => !key || r.places.includes(key)).map((r) => [r.no, r.secs, r.n]);
  assert.deepEqual(pick('all'), [[5, 4200, 2], [8, 600, 1]], 'card 5 grew 6 and 7 (4,200 s between them), card 8 grew 9; no requirement and no lone card is ranked');
  assert.deepEqual(pick('day'), [[8, 600, 1], [5, 200, 2]], 'in the last day the doors grew more');
  assert.deepEqual(pick('week', '1'), [[5, 4200, 2]], 'branch 1 ranks only what grew in it');
  assert.deepEqual(pick('week', '2'), [[5, 4200, 2]], 'and so does the branch under it');
  assert.deepEqual(pick('week', '3'), [[8, 600, 1]]);
  assert.deepEqual(kin[5], [[6, 'doing']], 'the family of a card lists what grew from it with its state');
  assert.deepEqual(kin[6], [[7, 'doing']]);
  assert.equal(kin[2], undefined, 'a card cut from a requirement did not grow from it');
}));
