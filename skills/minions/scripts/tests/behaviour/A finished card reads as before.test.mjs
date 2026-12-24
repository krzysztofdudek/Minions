import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commitFile, withEnv, wtOf } from '../board.mjs';

const LEAD = { env: { MINIONS_BY: 'lead' } };

// every card finishes by another way in, and one is dropped
function finished(e) {
  e.board('the goal', e.passing());
  const leaf = e.leaf('the product works', ['[run] the product works', '[run] the product opens', '[run] the product closes', '[run] the product stays']);
  e.ok(['decide', 'matters in area b go in by themselves', '--scope', 'area:b', '--accepts', 'area:b', '--words', 'go']);
  const added = (args, opts) => Number(e.ok(['add', ...args], opts).match(/^(\d+) /m)[1]);
  const matter = (title, args, opts) => added([title, '--plain', 'The door is blue.', '--why', 'it is grey', '--result', 'record', ...args], opts);
  const own = added(['--under', `${leaf}.1`, '--area', 'a', '--tag', 'release:1.0.0', '--class', 'routine', '--words', 'go']);
  const under = added(['--under', `${leaf}.2`, '--area', 'b'], LEAD);
  const ruled = matter('paint the door', ['--area', 'b', '--tag', 'door', '--difficulty', 'hard'], LEAD);
  const byHim = matter('paint the gate', ['--area', 'c', '--class', 'routine'], LEAD);
  e.ok(['accept', String(byHim), '--words', 'yes, the gate']);
  const gone = added(['--under', `${leaf}.3`, '--area', 'd', '--words', 'go']);
  e.ok(['drop', String(gone), '--why', 'no more', '--words', 'drop it']);
  const found = added(['--under', `${leaf}.4`, '--area', 'b'], { env: { MINIONS_BY: 'w9' } });
  e.ok(['move', String(found), '--top']);
  e.ok(['move', String(byHim), '--priority', '2']);
  for (const no of [own, under, found]) {
    const out = e.ok(['dispatch', String(no)]);
    const label = out.match(/^(B\d+) open/m)[1];
    commitFile(wtOf(out), `page${no}.txt`, 'here\n', `the page ${no}`);
    e.ok(['report', label, '--done', 'all'], { cwd: wtOf(out) });
  }
  for (const no of [ruled, byHim]) e.ok(['done', String(no), '--note', 'painted']);
  return { leaf, own, under, ruled, byHim, gone, found };
}

const read = (e, { leaf, own, under, ruled, byHim, gone, found }) => {
  const asked = [
    ['list'], ['list', 'cards', '--area', 'a'], ['list', 'cards', '--area', 'b'], ['list', 'cards', '--tag', 'door'], ['list', 'cards', '--column', 'done'],
    ['list', 'areas'], ['list', 'tags'], ['list', 'decisions'], ['health'], ['health', 'let_in'], ['stats'], ['show', 'D1'], ['show', 'door'], ['show', 'release:1.0.0'],
    ['show', String(leaf)], ['release', '1.0.0'],
  ];
  const said = Object.fromEntries(asked.map((args) => [args.join(' '), e.ok(args)]));
  for (const no of [own, under, ruled, byHim, gone, found]) { const c = e.json(['show', String(no)]); assert.equal(['done', 'dropped'].includes(c.column), true, `${no} is ${c.column}\n${e.ok(['show', String(no)])}`); }
  assert.match(said['health let_in'], /: 2 \(/);
  assert.match(said['show D1'], /let in 2 cards:/);
  return said;
};

// times, commits and folders differ between any two boards
const bare = (text) => text.replace(/minions-(suite|test)-[\w-]+/g, 'FOLDER').replace(/\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?/g, 'DATE').replace(/\b[0-9a-f]{7,40}\b/g, 'HASH').replace(/\b\d+(\.\d+)? ?(ms|s|min|h)\b/g, 'TIME');

test('a card that ended reads in every list, in health, in the statistics, in a rule, a tag and a requirement as it does on a board of event files', async (t) => {
  const said = [];
  for (const env of [{}, { MINIONS_TEST_PRESENT: '1' }]) await withEnv({ env }, (e) => said.push(read(e, finished(e))))(t);
  const [events, record] = said;
  for (const key of Object.keys(events)) assert.equal(bare(record[key]), bare(events[key]), `minions ${key}`);
});
