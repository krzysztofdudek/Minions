import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf, codeOf } from './helpers.mjs';
import { inbox } from './probe-twin-kit.mjs';

test('a finding whose command the probe of a done card already runs joins that probe: no second probe is added and the card is attached to it', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=true']);
  e.ok(['add', 'login', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  e.ok(['add', 'other', '--c', '[run] green', '--words', 'make other']);
  assert.match(e.ok(['probe', '2', 'test -f safe.txt']), /^P1 guards card 2: red now/m);
  // the login batch is cut before the other lands, so its checkout has no safe.txt
  const login = wtOf(e.ok(['dispatch', '1']));
  const other = wtOf(e.ok(['dispatch', '2']));
  commitFile(other, 'safe.txt', 'safe\n', '2: safe');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: other }), /^B2 landed at /m);
  assert.match(e.ok(['list', 'probes']), /^P1 card 2 · last green /m);

  commitFile(login, 'login.txt', 'login\n', '1: login');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: login }), /^B1 reported: waits for a review/m);
  const sent = e.ok(['review', 'B1']);
  const label = sent.match(/\bV\d+\b/)[0];
  inbox(e, label, { findings: [{ breaks: { card: 1, quote: 'it is safe' }, plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: 1, probe: 'test -f safe.txt' }], covered: 'everything' });
  e.ok(['verdict', label, '--code', codeOf(sent)]);

  const events = e.events();
  const added = events.filter((x) => x.do === 'probe.add' && x.cmd === 'test -f safe.txt');
  assert.equal(added.length, 1);
  const login1 = events.find((x) => x.do === 'card.add');
  assert.deepEqual(events.filter((x) => x.do === 'probe.attach').map((x) => [x.probe, x.cards]), [[added[0].id, [login1.id]]]);
}));
