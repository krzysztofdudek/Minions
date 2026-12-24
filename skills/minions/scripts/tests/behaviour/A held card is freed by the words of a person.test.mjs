import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, git, withEnv } from '../board.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { checkoutOf, heldNow, shopsWithCard } from '../Two shops kit.mjs';

const HIS = ['--words', 'Anna is away, take it from her'];
const columns = (m, ...cards) => cards.map((no) => m.card(no).column);

test('a batch that another machine holds is cancelled, and a card of it dropped, put away or closed, only with the words of a person, who is told who holds it on which machine since when; the whole batch is free on every machine then, and the history of each card shows the words', withEnv(ON_TRIAL, (e) => {
  const { one, two, there, card } = shopsWithCard(e);
  const more = e.card('The door locks', '[see] it locks', [], { cwd: one.dir });
  one.ok('dispatch', String(card), String(more));
  two.ok('sync');
  const [was, held] = [there(), heldNow(one, card)];
  for (const act of [['cancel', '--why', 'it stands'], ['drop', '--why', 'it stands'], ['defer', '--why', 'it stands'], ['done', '--note', 'it is done']]) {
    const [command, ...flags] = act;
    const said = two.refused(command, String(card), ...flags);
    assert.ok(said.includes(`card ${card} is ${held}: the work there will not be used once it is freed, so only the words of a person free it; nothing is recorded`), said);
    assert.match(said, new RegExp(`try: .*minions ${command} ${card} .*--words "<the owner's exact words>"`));
  }
  const lead = `${two.ok('doctor').match(/writer (\S+)/)[1]}-L1`;
  const asLead = e.run(['cancel', String(card), '--why', 'it stands', ...HIS], { cwd: two.dir, env: { MINIONS_AGENT: lead } });
  assert.notEqual(asLead.code, 0, 'a lead the engine started frees no card, whatever words it gives');
  assert.equal(there(), was);
  assert.deepEqual(columns(two, card, more), ['doing', 'doing']);

  const said = two.ok('cancel', String(card), '--why', 'it stands', ...HIS);
  for (const no of [card, more]) assert.match(said, new RegExp(`^card ${no} freed: it was held by one on \\S+ since \\S+, and the work there is not used · ready$`, 'm'));
  one.ok('sync');
  for (const m of [one, two]) {
    assert.deepEqual(columns(m, card, more), ['ready', 'ready'], m.name);
    for (const no of [card, more]) assert.match(m.ok('show', String(no)), /^freed by two on \S+ at \S+, in the words "Anna is away, take it from her"$/m, m.name);
    assert.match(m.ok('filed'), /"Anna is away, take it from her"[^]*freed from the machine that held it/, m.name);
  }
  assert.match(one.refused('cancel', 'B1', '--why', 'it is mine'), new RegExp(`B1 holds no card any more: cards ${card} ${more} were freed by two on \\S+ at \\S+, in the words`));
}));

test('a card that another machine holds is dropped, put away or closed with the words of a person and freed in the same act, and the rest of its batch is back in Ready', withEnv(ON_TRIAL, (e) => {
  const { one, two, card } = shopsWithCard(e);
  const [locks, rings, more] = ['The door locks', 'The door rings', 'The door creaks'].map((title) => e.card(title, '[see] it does', [], { cwd: one.dir }));
  one.ok('dispatch', String(card), String(locks), String(rings), String(more));
  two.ok('sync');
  assert.match(two.ok('drop', String(card), '--why', 'no door', ...HIS), new RegExp(`card ${locks} freed: `));
  one.ok('dispatch', String(locks), '--force');
  two.ok('sync');
  two.ok('defer', String(locks), '--why', 'later', ...HIS);
  one.ok('dispatch', String(rings), '--force');
  two.ok('sync');
  two.ok('done', String(rings), '--note', 'it rang before', ...HIS);
  one.ok('sync');
  for (const m of [one, two]) {
    assert.deepEqual(columns(m, card, locks, rings, more), ['dropped', 'parked', 'checking', 'ready'], m.name);
    for (const no of [card, locks, rings]) assert.match(m.ok('show', String(no)), /^freed by two on \S+ at \S+, in the words "Anna/m, m.name);
  }
}));

test('a batch opened on a freed card starts from the target with no commit of the machine that held it, whose own batch keeps its checkout and neither reports nor lands', withEnv(ON_TRIAL, (e) => {
  const { one, two, card } = shopsWithCard(e);
  one.ok('dispatch', String(card));
  const first = checkoutOf(one, 1);
  const work = commitFile(first, 'shuts.txt', 'it does\n', 'the door shuts');
  two.ok('sync');
  two.ok('cancel', String(card), '--why', 'it stands', ...HIS);
  const clean = (m, no) => {
    const wt = checkoutOf(m, no);
    assert.equal(git(wt, 'rev-parse', 'HEAD'), git(m.shop, 'rev-parse', 'main'), `${m.name} starts from the target`);
    assert.ok(!git(wt, 'log', '--format=%H').split('\n').includes(work));
    assert.ok(!fs.existsSync(path.join(wt, 'shuts.txt')));
  };
  two.ok('dispatch', String(card));
  clean(two, 1);

  const target = git(one.shop, 'rev-parse', 'main');
  one.ok('sync');
  const refused = e.run(['report', 'B1', '--done', 'all'], { cwd: first });
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, new RegExp(`B1 holds no card any more: card ${card} was freed by two on \\S+ at \\S+, in the words "Anna is away, take it from her", so its work is not used`));
  assert.match(one.refused('land', 'B1'), /B1 holds no card any more/);
  assert.match(one.ok('show', 'B1'), /^B1 freed, its work is not used/m);
  assert.equal(git(one.shop, 'rev-parse', 'main'), target);
  assert.equal(git(first, 'rev-parse', 'HEAD'), work);
  assert.match(one.refused('dispatch', String(card)), /is held by two on /);

  two.ok('cancel', 'B1', '--why', 'one may have it');
  one.ok('sync');
  one.ok('dispatch', String(card));
  clean(one, 2);
  assert.deepEqual([one.card(card).batch, one.card(card).column], ['B2', 'doing']);
  assert.equal(git(first, 'rev-parse', 'HEAD'), work);
}));

test('a card ended or put away without the remote, while another machine took it, stays with that machine, and the one that ended it is told who was first', withEnv(ON_TRIAL, (e) => {
  const { one, two, there, card } = shopsWithCard(e);
  const [locks, rings] = ['The door locks', 'The door rings'].map((title) => e.card(title, '[see] it does', [], { cwd: one.dir }));
  two.ok('sync');
  one.goesAway();
  one.ok('drop', String(card), '--why', 'no door', ...WORDS);
  one.ok('defer', String(locks), '--why', 'later', ...WORDS);
  one.ok('done', String(rings), '--note', 'it rang before');
  two.ok('dispatch', String(card), String(locks));
  two.ok('carry', String(rings), '--carrier', 'the thread of two', '--progress', 'rings.md');
  one.comesBack();
  const synced = one.ok('sync').split('\n').filter((line) => line.startsWith('set aside'));
  assert.equal(synced.length, 3, synced.join('\n'));
  [card, locks, rings].forEach((no, i) => assert.match(synced[i], new RegExp(`card ${no} \\(.*\\) reads otherwise since you read it, by two on `)));
  two.ok('sync');
  assert.equal(one.tip(), there());
  for (const m of [one, two]) assert.deepEqual(columns(m, card, locks, rings), ['doing', 'doing', 'doing'], m.name);
}));

test('words of a person that free a held card act at once and wait for no reading, while an answer in their own words frees the card only once a lead has read it as the option that drops it', withEnv(ON_TRIAL, (e) => {
  const { one, two, card } = shopsWithCard(e);
  const more = e.card('The door locks', '[see] it locks', [], { cwd: one.dir });
  one.ok('dispatch', String(card));
  one.ok('dispatch', String(more), '--force');
  two.ok('sync');
  assert.match(two.ok('cancel', String(more), '--why', 'it stands', ...HIS), new RegExp(`^card ${more} freed: `, 'm'));
  assert.deepEqual(two.json('owner').waits, []);
  assert.doesNotMatch(two.ok('next'), /--read/);

  const [held, answer] = [heldNow(one, card), 'we never needed that door'];
  two.ok('ask', 'Is the door still wanted?', '--context', 'Nobody has asked for it.', '--option', 'Drop it => nobody builds it', '--option', 'Keep it => it is built', '--recommend', '1', '--because', 'nobody asked', '--act', `1 drop ${card}`, '--scope', 'all');
  const at = two.ok('answer', 'Q1', answer, '--words', answer).match(/--at (\S+)/)[1];
  one.ok('sync');
  for (const m of [one, two]) assert.deepEqual([m.card(card).column, heldNow(m, card)], ['doing', held], m.name);
  two.ok('answer', 'Q1', '--read', '1', '--at', at);
  one.ok('sync');
  for (const m of [one, two]) {
    assert.deepEqual(columns(m, card, more), ['dropped', 'ready'], m.name);
    assert.match(m.ok('show', String(card)), new RegExp(`^freed by two on \\S+ at \\S+, in the words "${answer}"$`, 'm'), m.name);
  }
}));
