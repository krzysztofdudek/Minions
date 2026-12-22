import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

const AGENT = { env: { MINIONS_BY: 'w1' } };
const holding = (e) => e.json(['list', 'decisions']).decisions.map((d) => d.label);

function board(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['decide', 'round once per invoice', '--scope', 'worker', '--words', 'his word']);
}

const refused = (e, args, said) => {
  const before = e.events().length;
  const r = e.run(args);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, said);
  assert.equal(e.events().length, before, `${args.join(' ')} records nothing`);
  return r;
};

const NOW = /D1 is no longer in force: D2 holds now in its place: "round once per line", by the owner \("tak"\); nothing is recorded/;

test('of two proposals that wait on one rule, the first yes holds and the second is refused with what holds now and whose it is', withEnv({}, (e) => {
  board(e);
  e.ok(['decide', 'round once per line', '--scope', 'worker', '--replaces', 'D1']);
  e.ok(['decide', 'round at the end', '--scope', 'worker', '--replaces', 'D1']);
  e.ok(['overturn', 'D1']);
  e.ok(['change', 'account', 'C1', 'C2', 'C3', '--as', 'untouched', '--why', 'one of them holds']);
  e.ok(['change', 'apply', 'C1', '--words', 'tak']);
  for (const c of ['C2', 'C3']) {
    const r = refused(e, ['change', 'apply', c, '--words', 'tak też'], NOW);
    assert.match(r.err, new RegExp(`change drop ${c} `));
    assert.match(e.ok(['show', c]), /^cannot be applied: D1 is no longer in force: D2 holds now/m);
  }
  assert.deepEqual(holding(e), ['D2']);
  assert.ok(!e.json(['owner']).waiting.some((x) => x.kind === 'change'), 'he is not asked to change a rule that holds no longer');
  assert.match(e.ok(['next']), /C2 cannot be applied, the rule it would change has ended since/);
  e.ok(['change', 'drop', 'C2', '--why', 'D1 has ended']);
}));

test('a rule that was replaced or ended is not replaced again, by his words or in a proposal', withEnv({}, (e) => {
  board(e);
  e.ok(['decide', 'round once per line', '--scope', 'worker', '--replaces', 'D1', '--words', 'tak']);
  refused(e, ['decide', 'round at the end', '--scope', 'worker', '--replaces', 'D1', '--words', 'tak'], NOW);
  refused(e, ['decide', 'round at the end', '--scope', 'worker', '--replaces', 'D1'], NOW);
  refused(e, ['overturn', 'D1', '--words', 'tak'], NOW);
  e.ok(['overturn', 'D2', '--words', 'już nie']);
  refused(e, ['decide', 'round at the end', '--scope', 'worker', '--replaces', 'D1', '--words', 'tak'], /nothing holds in its place, since D3 ended it, by the owner \("już nie"\)/);
}));

const rule = (e, no) => fold(e.events()).find('decision', no);
const inForce = (e, no) => fold(e.events()).decisionInForce(rule(e, no));


test('of two changes on their way that replace one rule, the yes to the first holds it against the second and against every other replacement', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'totals', '--kind', 'requirement', '--plain', 'Totals.', '--c', '[see] the total is right', '--words', 'agreed']);
  e.ok(['add', 'receipts', '--kind', 'requirement', '--plain', 'Receipts.', '--c', '[see] a receipt is shown', '--words', 'agreed']);
  e.ok(['add', 'total card', '--plain', 'Total.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'receipt card', '--plain', 'Receipt.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['edit', '1', '--add-c', '[see] the total is rounded', '--with', '3']);
  e.ok(['edit', '2', '--add-c', '[see] the receipt is rounded', '--with', '4']);
  e.ok(['decide', 'round once per line', '--scope', 'worker', '--replaces', 'D1', '--in', 'C1']);
  e.ok(['decide', 'round at the end', '--scope', 'worker', '--replaces', 'D1', '--in', 'C2']);
  refused(e, ['decide', 'round twice', '--scope', 'worker', '--replaces', 'D1', '--in', 'C1'], /C1 replaces or ends D1 already/);
  for (const c of ['C1', 'C2']) e.run(['change', 'account', c, 'D1', c === 'C1' ? 'C2' : 'C1', '--as', 'untouched', '--why', 'one of the two is dropped']);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
  const held = /D1 holds as written until C1 comes into force, and then D2 takes its place: "round once per line", by the yes to C1 already given by the owner \("tak"\)/;
  refused(e, ['change', 'agree', 'C2', '--words', 'tak'], held);
  refused(e, ['decide', 'round twice', '--scope', 'worker', '--replaces', 'D1', '--words', 'tak'], held);
  refused(e, ['overturn', 'D1', '--words', 'tak'], held);
  assert.ok(inForce(e, 1) && !inForce(e, 2) && !inForce(e, 3));
}));

test('the second of two proposed changes of one requirement is refused with the text in force and who agreed it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'totals', '--kind', 'requirement', '--plain', 'Totals.', '--c', '[see] the total is right', '--words', 'agreed']);
  e.ok(['add', 'card', '--from', '1', '--plain', 'T.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['edit', '1', '--plain', 'Totals are rounded.', '--by', 'console']);
  e.ok(['edit', '1', '--plain', 'Totals are exact.', '--by', 'console']);
  e.ok(['change', 'account', 'C1', 'C2', '--as', 'untouched', '--why', 'one of them holds']);
  e.ok(['change', 'account', 'C2', 'C1', '--as', 'untouched', '--why', 'one of them holds']);
  e.ok(['change', 'apply', 'C1', '--words', 'pierwsze tak']);
  refused(e, ['change', 'apply', 'C2', '--words', 'drugie tak'], /It holds now as "title: totals · for the owner: Totals are rounded\. · criterion: \[see\] the total is right", agreed by the owner \("pierwsze tak"\); nothing is recorded/);
}));

test('a replacement that has run out with its tag is not named as the rule that holds now', withEnv({}, (e) => {
  board(e);
  e.ok(['tag', 'spring', '--title', 'Spring', '--words', 'w']);
  e.ok(['decide', 'round once per line', '--scope', 'worker', '--replaces', 'D1', '--until', 'tag:spring', '--words', 'tak']);
  e.ok(['tag', 'spring', '--close', '--why', 'over', '--words', 'koniec']);
  refused(e, ['decide', 'round at the end', '--scope', 'worker', '--replaces', 'D1', '--words', 'tak'], /nothing holds in its place, since D2, which replaced it, by the owner \("tak"\), has run out; nothing is recorded/);
}));
