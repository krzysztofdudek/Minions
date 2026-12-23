import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf, codeOf } from '../board.mjs';
import { inbox } from '../probe-twin-kit.mjs';

test('a finding whose command a done card holds already stands whole on its own card: each card has the text, and the done card is left as it was', withEnv({}, (e) => {
  e.board('the goal', e.passing('true'));
  const leaf = e.leaf('login', '[see] it is safe');
  const loginCard = Number(e.ok(['add', '--under', `${leaf}.1`, '--class', 'critical', '--area', 'auth', '--words', 'make login']).match(/^(\d+) /m)[1]);
  const otherCard = e.card('other', '[run] green', ['--words', 'make other']);
  const added = e.ok(['probe', String(otherCard), 'test -f safe.txt']);
  assert.match(added, new RegExp(`^P\\d+ guards card ${otherCard}: red now`, 'm'));
  const probe = added.match(/^(P\d+) /m)[1];
  // the login batch is cut before the other lands, so its checkout has no safe.txt
  const login = wtOf(e.ok(['dispatch', String(loginCard)]));
  const other = wtOf(e.ok(['dispatch', String(otherCard)]));
  commitFile(other, 'safe.txt', 'safe\n', '2: safe');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: other }), /^B2 landed at /m);
  assert.match(e.ok(['list', 'probes']), new RegExp(`^${probe} card ${otherCard} · a defect shown by a command, mended`, 'm'));

  commitFile(login, 'login.txt', 'login\n', '1: login');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: login }), /^B1 reported: waits for a review/m);
  const sent = e.ok(['review', 'B1']);
  const label = sent.match(/\bV\d+\b/)[0];
  inbox(e, label, { findings: [{ breaks: { requirement: leaf, quote: 'it is safe' }, plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: loginCard, probe: 'test -f safe.txt' }], covered: 'everything' });
  e.ok(['verdict', label, '--code', codeOf(sent)]);

  const probes = e.json(['list', 'probes']).probes.filter((x) => x.cmd === 'test -f safe.txt');
  assert.deepEqual(probes.map((x) => x.cards), [[otherCard], [loginCard]]);
  assert.equal(probes[0].label, probe);
}));
