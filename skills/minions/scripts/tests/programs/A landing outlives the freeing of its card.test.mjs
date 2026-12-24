import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { commitFile, git, withEnv } from '../board.mjs';
import { POSIX, hook, quoted, unhook } from '../Say kit.mjs';
import { ON_TRIAL, beaten } from '../Shared present kit.mjs';
import { checkoutOf, shopsWithCard, tipOf } from '../Two shops kit.mjs';

const FREED = 'freed by two on \\S+ at \\S+, in the words "take it over"';
const HIS = ['--why', 'it stands', '--words', 'take it over'];

// a batch of these cards reported on the first machine, which lands it only when asked
function reported(e, ...titles) {
  const shops = shopsWithCard(e);
  const { one, two, code, card } = shops;
  const more = titles.map((title) => e.card(title, '[see] it does', [], { cwd: one.dir }));
  one.ok('set', 'land.auto', 'false', '--words', 'I land it myself');
  one.ok('dispatch', ...[card, ...more].map(String));
  const wt = checkoutOf(one, 1);
  commitFile(wt, 'opens.txt', 'it does\n', 'the door shuts');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  two.ok('sync');
  const target = tipOf(code);
  // a line of shell that holds while the target stands where it stood
  const unmoved = `[ "$(env -u GIT_DIR -u GIT_QUARANTINE_PATH git -C ${quoted([code])} rev-parse main)" = ${target} ]`;
  return { ...shops, more, wt, target, unmoved, now: () => git(code, 'rev-parse', '--short', 'main') };
}

// the same batch, whose landing moved the target and did not get into the record
function halfLanded(e, ...titles) {
  const s = reported(e, ...titles);
  hook(s.origin, 'pre-receive', s.unmoved);
  const said = s.one.refused('land', 'B1');
  unhook(s.origin, 'pre-receive');
  assert.notEqual(tipOf(s.code), s.target);
  assert.match(said, new RegExp(`B1's work is on main at ${s.now()}, and its landing is not in the record yet: [^]*do: .*land B1`));
  s.two.ok('sync');
  return s;
}

test('a card freed on another machine after the target moved and before the record holds the landing is finished by that landing, and the landing command says so', POSIX, withEnv(ON_TRIAL, (e) => {
  const { origin, one, two, card, unmoved, now } = reported(e);
  const raced = beaten(e, origin, two, ['cancel', String(card), ...HIS], `! ${unmoved}`);
  const said = one.ok('land', 'B1');
  assert.match(raced(), new RegExp(`^card ${card} freed`, 'm'));
  assert.match(said, new RegExp(`^B1 landed at ${now()} .*${card} checking`, 'm'));
  assert.match(said, new RegExp(`^card ${card} was ${FREED}, after the target had moved to ${now()}: the landing is recorded as it happened, and the card is finished by it$`, 'm'));
  two.ok('sync');
  assert.deepEqual([one, two].map((m) => m.card(card).column), ['checking', 'checking']);
}));

test('a card freed after its work reached the target is said to be there, and its landing is recorded at the next look of the machine that made it; the machine that took the card meanwhile finds it finished and stops, and its other card is back in Ready with the cancel', POSIX, withEnv(ON_TRIAL, (e) => {
  const { origin, one, two, card, now } = halfLanded(e);
  const rings = e.card('The door rings', '[see] it rings', [], { cwd: one.dir });
  two.ok('sync');
  two.ok('cancel', String(card), ...HIS);
  two.ok('dispatch', String(card), String(rings));
  const taken = checkoutOf(two, 1);

  hook(origin, 'pre-receive', 'exit 1');
  assert.match(one.ok('sync'), /B1's work is on main at \S+, and its landing is not in the record yet/);
  assert.match(one.ok('show', 'B1'), new RegExp(`^B1 freed after its work reached the target at ${now()}: that landing is not in the record yet`, 'm'));
  assert.match(one.ok('show', String(card)), new RegExp(`B1, whose work is on the target at ${now()} since before the card was freed`));
  const next = one.ok('next');
  assert.match(next, /^\d+\. B1's work is on the target at .* minions land B1$/m);
  for (const said of [one.ok('show', 'B1'), next, one.refused('report', 'B1', '--done', 'all')]) assert.doesNotMatch(said, /not used/);
  unhook(origin, 'pre-receive');

  const said = one.ok('sync');
  assert.match(said, new RegExp(`^B1 landed at ${now()} `, 'm'));
  assert.match(said, new RegExp(`^card ${card} was ${FREED}, after the target had moved .*; two on \\S+ since \\S+ held it by then and hears that it is finished$`, 'm'));
  assert.match(one.refused('dispatch', String(card)), new RegExp(`card ${card} is checking, not ready`));
  two.ok('sync');
  assert.deepEqual([one, two].map((m) => m.card(card).column), ['checking', 'checking']);
  const over = new RegExp(`card ${card} was finished by one on \\S+ at \\S+, whose work reached the target at ${now()}`);
  assert.match(two.ok('show', 'B1'), over);
  const refused = e.run(['report', 'B1', '--done', 'all'], { cwd: taken });
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, over);
  const landing = two.refused('land', 'B1');
  assert.match(landing, over);
  assert.match(landing, new RegExp(`the cancel of B1 puts 1 card it still holds \\(${rings}\\) back in Ready`));
  assert.match(two.ok('cancel', 'B1', '--why', 'the other is finished'), new RegExp(`^B1 cancelled: cards ${rings} back in Ready`, 'm'));
  assert.deepEqual([card, rings].map((no) => two.card(no).column), ['checking', 'ready']);
}));

test('a card dropped with his words after its work reached the target stays dropped when the landing is recorded, and another card of that batch is finished', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, two, card, more: [locks], now } = halfLanded(e, 'The door locks');
  two.ok('drop', String(card), ...HIS);
  const said = one.ok('land', 'B1');
  assert.match(said, new RegExp(`^B1 landed at ${now()} .*${locks} checking, ${card} dropped`, 'm'));
  assert.match(said, new RegExp(`^card ${card} was ${FREED}, .*and the card stays dropped$`, 'm'));
  assert.match(said, new RegExp(`^card ${locks} was ${FREED}, .*and the card is finished by it$`, 'm'));
  two.ok('sync');
  for (const m of [one, two]) assert.deepEqual([card, locks].map((no) => m.card(no).column), ['dropped', 'checking'], m.name);
}));

test('a card freed while the push of its landing had got no answer is finished by that landing once the branch of the remote is seen to hold it', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, two, code, card, target, now } = reported(e);
  // the branch has moved and git was not told of it yet
  hook(code, 'reference-transaction', `[ "$1" = committed ] || exit 0\nmv ${quoted([code])} ${quoted([`${code}.away`])}\nkill -9 $PPID`);
  one.refused('land', 'B1');
  fs.renameSync(`${code}.away`, code);
  unhook(code, 'reference-transaction');
  assert.notEqual(tipOf(code), target, 'the push went in');
  two.ok('sync');
  two.ok('cancel', String(card), ...HIS);
  assert.match(one.ok('sync'), new RegExp(`^card ${card} was ${FREED}, after the target had moved to ${now()}: `, 'm'));
  two.ok('sync');
  assert.deepEqual([one, two].map((m) => m.card(card).column), ['checking', 'checking']);
}));
