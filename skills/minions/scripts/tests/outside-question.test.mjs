import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from './helpers.mjs';

const ask = ['ask', 'may the template change?', '--to', 'outside', '--who', 'Anna, finance', '--default', 'keep the old one'];

test('a question to someone outside names who and gives a default, and it holds nothing', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] looks right', '--words', 'w']);
  const noWho = e.run(['ask', 'may the template change?', '--to', 'outside', '--default', 'keep the old one']);
  assert.equal(noWho.code, 1);
  assert.match(noWho.all, /names who: --who "<who>"/);
  const noDefault = e.run(['ask', 'may the template change?', '--to', 'outside', '--who', 'Anna, finance']);
  assert.equal(noDefault.code, 1);
  assert.match(noDefault.all, /needs a default: what happens meanwhile/);
  const notOutside = e.run(['ask', 'who?', '--who', 'Anna', ...parts({ meanwhile: 'x' })]);
  assert.equal(notOutside.code, 1);
  assert.match(notOutside.all, /--who goes with --to outside/);
  assert.match(e.ok(ask), /^Q1 asked to someone outside \(Anna, finance\): holds nothing; meanwhile: keep the old one$/m);
  assert.equal(e.json(['show', '1']).blocked, false);
}));

test('a question to someone outside is listed on its own in next, the owner digest and board json, never as waiting on the owner', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] looks right', '--words', 'w']);
  e.ok(ask);
  e.ok(['ask', '--scope', 'once', 'which colour?', ...parts({ meanwhile: 'gold' })]);
  const next = e.ok(['next']);
  assert.match(next, /^on the owner: 1 question written \(1 running on its default\) · 0 things to write up/m);
  assert.match(next, /^waiting outside: 1 question, meanwhile the work runs on its default$/m);
  assert.match(next, /^- Q1 to Anna, finance: may the template change\? \(default since .+: keep the old one\)   → minions answer Q1 "…" --pick <n>\|none --who "…"$/m);
  const owner = e.ok(['owner']);
  assert.match(owner, /^waiting on you$/m);
  assert.match(owner, /^waiting outside: 1 question, meanwhile the work runs on its default$/m);
  const j = e.json(['owner']);
  assert.deepEqual(j.waiting.map((w) => w.label), ['Q2']);
  assert.deepEqual(j.outside.map((w) => [w.label, w.who, w.default]), [['Q1', 'Anna, finance', 'keep the old one']]);
  const board = e.json(['board']);
  assert.deepEqual(board.waiting.map((w) => w.label), ['Q2']);
  assert.deepEqual(board.outside.map((w) => [w.label, w.who]), [['Q1', 'Anna, finance']]);
  assert.deepEqual(e.json(['next']).outside.map((w) => w.label), ['Q1']);
}));

test('a question to someone outside leaves the defaults in force alone, so nothing there says it waits on the owner', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(ask);
  const h = e.json(['health']);
  assert.equal(h.defaults.value, 0);
  assert.equal(h.defaults.level, 'ok');
  assert.equal(e.json(['board']).outside.length, 1);
}));

test('an answer from outside is recorded by anyone with who gave it, and against the default it prints what must be undone', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(ask);
  const refused = e.run(['answer', 'Q1', 'no, keep it']);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /say who gave the answer/);
  const out = e.ok(['answer', 'Q1', 'no, keep it', '--who', 'Anna, finance', '--pick', 'none']);
  assert.match(out, /^Q1 answered by Anna, finance: “no, keep it” · no rule$/m);
  assert.match(out, /^the default was in force since .+: file what must be undone \(minions add … --kind defect --from Q1\)$/m);
  const answer = e.events().find((x) => x.do === 'answer');
  assert.equal(answer.who, 'Anna, finance');
  assert.equal(answer.by, 'lead');
  assert.equal(e.json(['show', 'Q1']).answer.who, 'Anna, finance');
  assert.equal(e.events().find((x) => x.do === 'decision'), undefined);
  assert.equal(e.run(['answer', 'Q1', 'again', '--who', 'Anna, finance']).code, 1);
}));

test('a yes against the default prints no undo line, and an owner answer from outside keeps his words', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(ask);
  const out = e.ok(['answer', 'Q1', 'yes', '--who', 'Anna, finance', '--pick', '1', '--words', 'yes, go ahead']);
  assert.match(out, /^Q1 answered by Anna, finance: “yes” · recorded as D1$/m);
  assert.doesNotMatch(out, /must be undone/);
  const answer = e.events().find((x) => x.do === 'answer');
  assert.equal(answer.by, 'owner');
  assert.equal(answer.words, 'yes, go ahead');
  assert.equal(answer.who, 'Anna, finance');
}));

test('--who goes only with a question to someone outside, both when asking and when answering', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['ask', '--scope', 'once', 'which colour?', ...parts({ meanwhile: 'gold' })]);
  e.ok(['ask', 'is the api frozen?', '--to', 'lead']);
  const onOwner = e.run(['answer', 'Q1', 'gold', '--who', 'Anna', '--words', 'gold']);
  assert.equal(onOwner.code, 1);
  assert.match(onOwner.all, /--who goes with an answer from outside: Q1 is asked to the owner/);
  const onLead = e.run(['answer', 'Q2', 'yes', '--who', 'Anna']);
  assert.equal(onLead.code, 1);
  assert.match(onLead.all, /--who goes with an answer from outside: Q2 is asked to the lead/);
  assert.match(e.ok(['answer', 'Q2', 'yes']), /^Q2 answered: “yes” · no rule$/m);
}));

test('the release check lists a question to someone outside and holds no release for it; one to the owner or the lead that blocks a card holds it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--done', '--note', 'checked by hand', '--words', 'w']);
  e.ok(ask);
  const outside = e.run(['gate']);
  assert.equal(outside.code, 0);
  assert.match(outside.out, /^waiting outside, not holding the release: Q1$/m);
  assert.match(outside.out, /^ready$/m);
  e.ok(['add', 'b', '--c', '[see] ok', '--words', 'w']);
  e.ok(['ask', 'which colour?', ...parts({ blocks: '2' })]);
  e.ok(['ask', 'is the api frozen?', '--to', 'lead', '--blocks', '2']);
  const held = e.run(['gate']);
  assert.equal(held.code, 1);
  assert.match(held.out, /^questions: Q2 Q3$/m);
  assert.match(held.out, /^waiting outside, not holding the release: Q1$/m);
  assert.match(held.out, /^not ready: .*2 open questions blocking a card$/m);
}));
