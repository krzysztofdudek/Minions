import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, parts, git } from './helpers.mjs';
import { act, listenFree, PAGE_FILE } from '../lib/server.mjs';
import { makeHub, hubState, hubPage, HUB_PAGE } from '../lib/hub.mjs';
import { localDay } from '../lib/util.mjs';
import { tomorrow } from '../lib/later.mjs';

const FUTURE = '2999-01-01';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function board(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${chk}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

function finish(e, card) {
  e.ok(['done', card, '--note', 'n']);
  e.ok(['see', card, '--note', 'looked'], { env: { MINIONS_BY: 'other' } });
}

const waiting = (e) => e.json(['owner']).waiting.map((w) => `${w.kind}:${w.item}`);
const later = (e) => e.json(['owner']).later.map((x) => [x.kind, x.label, x.until, x.text]);
const writeUp = (e) => e.json(['owner']).to_write_up.map((x) => x.line).join('\n');

test("a tag's own criterion of the owner comes up for nobody while a card of it is neither done nor dropped, and gate still counts it", withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'rel', '--title', 'The release', '--c', '[owner] it can go out', '--words', 'w']);
  e.ok(['add', 'first', '--c', '[see] ok', '--tag', 'rel', '--words', 'w']);
  e.ok(['add', 'second', '--c', '[see] ok', '--tag', 'rel', '--words', 'w']);
  assert.doesNotMatch(writeUp(e), /tag rel/);
  assert.deepEqual(waiting(e), []);
  e.ok(['defer', '2', '--why', 'later', '--words', 'w']);
  finish(e, '1');
  assert.doesNotMatch(writeUp(e), /tag rel/);
  assert.match(e.run(['gate', '--tag', 'rel']).out, /^ticks: rel$/m);
  e.ok(['drop', '2', '--why', 'not needed', '--words', 'w']);
  assert.match(writeUp(e), /tag rel waits for the owner's tick/);
}));

test('a question asked --not-before a day, a card or a tag is recorded and holds, and the owner is not shown it until then', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'rel', '--title', 'The release', '--words', 'w']);
  e.ok(['add', 'first', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'second', '--c', '[see] ok', '--tag', 'rel', '--words', 'w']);
  e.ok(['add', 'third', '--c', '[see] ok', '--words', 'w']);
  const before = e.events().length;
  for (const [value, why] of [['2001-01-01', /give a later date/], ['2999-02-30', /no date of the calendar/], ['99', /no card 99|no such/], ['nothing', /no such card or tag/]]) {
    const r = e.run(['ask', 'now?', ...parts(), '--not-before', value]);
    assert.equal(r.code, 1, value);
    assert.match(r.all, why);
  }
  const self = e.run(['ask', 'now?', ...parts({ blocks: 3 }), '--not-before', '3']);
  assert.equal(self.code, 1);
  assert.match(self.all, /the question holds card 3, which cannot be done until it is answered/);
  assert.equal(e.events().length, before);

  assert.match(e.ok(['ask', 'by day?', ...parts({ blocks: 3 }), '--not-before', FUTURE]), /holds card 3 · not shown to him until 2999-01-01$/m);
  e.ok(['ask', 'by card?', ...parts(), '--not-before', '1']);
  e.ok(['ask', 'by tag?', ...parts(), '--not-before', 'rel']);
  assert.deepEqual(waiting(e), []);
  assert.doesNotMatch(e.ok(['owner']), /by day\?|by card\?/);
  assert.doesNotMatch(e.ok(['next']), /on the owner/);
  assert.deepEqual(later(e), [
    ['question', 'Q1', { day: FUTURE }, 'until 2999-01-01'],
    ['question', 'Q2', { card: 1 }, 'until card 1 is done'],
    ['question', 'Q3', { tag: 'rel' }, 'until the cards of rel are done'],
  ]);
  assert.match(e.ok(['show', '3']), /Q1/);
  const gate = e.run(['gate']);
  assert.equal(gate.code, 1);
  assert.match(gate.out, /^questions: Q1 \(put off until 2999-01-01\) Q2 \(put off until card 1 is done\) Q3 \(put off until the cards of rel are done\)$/m);

  finish(e, '1');
  assert.deepEqual(waiting(e), ['question:Q2']);
  e.ok(['drop', '2', '--why', 'no', '--words', 'w']);
  assert.deepEqual(waiting(e), ['question:Q2', 'question:Q3']);
  assert.deepEqual(later(e).map((x) => x[1]), ['Q1']);
}));

test('Not yet hides a question or a task of his own until what he names, or until the next day, with his words recorded', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'sign the paper', '--for', 'owner', '--words', 'I sign it myself']);
  e.ok(['add', 'other work', '--c', '[see] ok', '--words', 'w']);
  e.ok(['ask', 'which way?', ...parts()]);
  assert.deepEqual(waiting(e), ['question:Q1', 'task:1']);

  const agent = e.run(['later', 'Q1']);
  assert.equal(agent.code, 1);
  assert.match(agent.all, /needs his exact words/);
  assert.match(e.run(['later', '1', '--until', '1', '--words', 'w']).all, /would never come back/);
  assert.match(e.run(['later', '2', '--words', 'w']).all, /card 2 waits on you with nothing to put off/);

  assert.match(e.ok(['later', '1', '--until', '2', '--words', 'after the other work']), /^card 1 put off until card 2 is done: it leaves your list until then$/m);
  assert.equal((await act(e.dir, { do: 'later', item: 'Q1' })).ok, true);
  assert.deepEqual(waiting(e), []);
  assert.deepEqual(e.json(['board']).own, []);
  assert.deepEqual(e.json(['board']).waiting, []);
  assert.doesNotMatch(e.ok(['next']), /on the owner/);
  assert.deepEqual(later(e), [
    ['question', 'Q1', { day: tomorrow() }, `until ${tomorrow()}`],
    ['task', '1', { card: 2 }, 'until card 2 is done'],
  ]);
  assert.deepEqual(e.events().filter((x) => x.do === 'later').map((x) => [x.by, x.words]), [['owner', 'after the other work'], ['owner', 'Not yet']]);
  assert.ok(tomorrow() > localDay());

  assert.equal((await act(e.dir, { do: 'later', item: 'Q1', until: FUTURE, words: 'nie teraz' })).ok, true);
  assert.deepEqual(later(e)[0], ['question', 'Q1', { day: FUTURE }, `until ${FUTURE}`]);
  finish(e, '2');
  assert.deepEqual(waiting(e), ['task:1']);
}));

test('the page and the hub offer Not yet on their items, and the hub posts it to the board with its own token', withEnv({ git: false }, async (e) => {
  const page = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(page, /function stageHead\(it, meta\) \{\n.*data-act="notyet"/);
  for (const stage of ['stQuestion', 'stDo']) assert.match(page, new RegExp(`function ${stage}\\([^\\n]*\\n(?:  .*\\n)*?.*data-act="notyet"`), stage);
  assert.match(page, /notyet: \(\) => \{ const it = curItem\(\); if \(it && it\.kind === 'task'\) ACT\.notyettask\(String\(it\.task\)\)/);
  const home0 = hubPage('t');
  assert.match(home0, /function stQuestion\(it\) \{(?:\n  .*)*?data-act="notyet"/);
  assert.match(home0, /function stDo\(it\) \{(?:\n  .*)*?data-act="notyet"/);
  assert.match(fs.readFileSync(HUB_PAGE, 'utf8'), /notyet: \(\) => openNotYet\(curItem\(\)\),[^]*DLG\.notyetsave = [^]*?\{ board: it\.board, do: 'later', item: it\.item \}/);
  e.ok(['init', 'g', '--words', 'go']);
  const hub = makeHub({ env: { ...e.env(), MINIONS_HOME: path.join(e.base, 'home') }, syncEvery: 0 });
  const port = await listenFree(hub.server, '127.0.0.1', 0);
  try {
    const home = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.equal(home.match(/<meta name="minions-token" content="([a-z0-9]+)">/)?.[1], hub.token);
  } finally {
    hub.server.closeAllConnections?.();
    await new Promise((r) => hub.server.close(r));
  }
}));

test("a lead's choice asked as a question is in force at once, and an answer against it holds and sends back the work built under it", withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const asked = e.ok(['ask', 'which end date?', ...parts({ meanwhile: 'end of June' }), '--card', '1'], { env: { MINIONS_BY: 'lead' } });
  assert.match(asked, /holds nothing; meanwhile: end of June/);
  assert.match(e.ok(['show', 'B1']), /^built under: Q1$/m);
  assert.match(e.ok(['brief', 'B1']), /## Choices that run until the owner answers\n- Q1: .* → end of June/);
  const out = e.ok(['answer', 'Q1', '--pick', '2', '--words', 'the other one']);
  assert.match(out, /^B1 \(cards 1\) was built under it: held, back to its worker$/m);
  assert.match(e.ok(['show', 'B1']), /^B1 back: Q1 was answered against the default it was built under/m);
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  assert.equal(e.run(['land', 'B1']).code, 1);
}));

test('Not yet hides a pull request that waits for his merge, and the work stays as it is', withEnv({}, (e) => {
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'deliver', 'pr', '--words', 'w']);
  e.ok(['add', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'page.txt', 'the page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes']);
  assert.deepEqual(waiting(e), ['merge:B1']);
  e.ok(['pr', 'B1', '--seen', '--gates', 'red', '--mergeable', 'no']);
  e.ok(['later', 'B1', '--words', 'not now']);
  assert.match(e.json(['owner']).later[0].title, /^Pull request #1 waits to be merged \(B1\)$/);
  e.ok(['later', 'B1', '--back', '--words', 'now']);
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes']);
  assert.match(e.ok(['later', 'B1', '--until', FUTURE, '--words', 'after the demo']), /^B1 put off until 2999-01-01: /m);
  assert.deepEqual(waiting(e), []);
  assert.deepEqual(e.json(['owner']).merges.count, 0);
  assert.deepEqual(later(e), [['merge', 'B1', { day: FUTURE }, 'until 2999-01-01']]);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  assert.match(e.ok(['owner']), /^- B1 .*later B1 --back --words "…"$/m);
  assert.match(e.ok(['later', 'B1', '--back', '--words', 'now']), /^B1 is back on your list$/m);
  assert.deepEqual(waiting(e), ['merge:B1']);
}));

const putOff = (e) => e.json(['board']).later.map((x) => [x.label, x.text, x.words]);

test('what he put off is listed to him, and he can bring any of it back at once', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'sign the paper', '--for', 'owner', '--tag', 'rel', '--words', 'I sign it myself']);
  e.ok(['ask', 'which way?', ...parts()]);
  e.ok(['ask', 'not shown yet?', ...parts(), '--not-before', FUTURE]);
  assert.deepEqual(putOff(e), []);
  assert.doesNotMatch(e.ok(['owner']), /put off by you|not shown yet/);

  e.ok(['later', '1', '--until', FUTURE, '--words', 'next century']);
  e.ok(['later', 'Q1', '--words', 'w']);
  assert.deepEqual(putOff(e), [['Q1', `until ${tomorrow()}`, 'w'], ['1', 'until 2999-01-01', 'next century']]);
  assert.match(e.ok(['owner']), /^put off by you:\n- Q1 which way\? · until .*later Q1 --back --words "…"\n- 1 sign the paper · until 2999-01-01 .*later 1 --back --words "…"$/m);
  const hub = hubState([e.dir]);
  assert.deepEqual(hub.later.map((x) => [x.item, x.kind, x.text, x.tags]), [['Q1', 'question', `until ${tomorrow()}`, []], ['1', 'task', 'until 2999-01-01', ['rel']]]);
  assert.ok(hub.boards.every((b) => !('later' in b)));

  const agent = e.run(['later', 'Q1', '--back']);
  assert.equal(agent.code, 1);
  assert.match(agent.all, /needs his exact words/);
  assert.match(e.run(['later', 'Q1', '--back', '--until', FUTURE, '--words', 'w']).all, /--back or --until, not both/);
  assert.match(e.ok(['later', 'Q1', '--back', '--words', 'now after all']), /^Q1 is back on your list$/m);
  assert.deepEqual(waiting(e), ['question:Q1']);
  assert.match(e.run(['later', 'Q1', '--back', '--words', 'w']).all, /Q1 is not put off/);
  const pressed = await act(e.dir, { do: 'later', item: '1', back: true });
  assert.equal(pressed.ok, true, pressed.said);
  assert.deepEqual(waiting(e), ['question:Q1', 'task:1']);
  assert.deepEqual(putOff(e), []);
  assert.doesNotMatch(e.ok(['owner']), /put off by you/);
  assert.deepEqual(e.events().filter((x) => x.back).map((x) => [x.by, x.words]), [['owner', 'now after all'], ['owner', 'Bring back']]);
  assert.match(JSON.stringify(e.json(['owner']).words), /item put off.*item brought back|items brought back|item brought back/);

  e.ok(['later', 'Q2', '--back', '--words', 'show me']);
  assert.deepEqual(waiting(e), ['question:Q1', 'question:Q2', 'task:1']);
}));

test('a task of his own cannot wait for a tag it is in', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'sign the paper', '--for', 'owner', '--tag', 'rel', '--words', 'I sign it myself']);
  const r = e.run(['later', '1', '--until', 'rel', '--words', 'w']);
  assert.equal(r.code, 1);
  assert.match(r.all, /card 1 itself, which is in rel, so it would never come back/);
  assert.deepEqual(waiting(e), ['task:1']);
}));

test('Not yet cannot wait for a card, or a tag, that itself waits for the item, and the same holds for a question and the cards that wait after what it holds', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'sign the paper', '--for', 'owner', '--words', 'I sign it myself']);
  e.ok(['add', 'send it', '--c', '[see] ok', '--after', '1', '--tag', 'rel', '--words', 'w']);
  e.ok(['add', 'file it', '--c', '[see] ok', '--after', '2', '--words', 'w']);
  e.ok(['add', 'unrelated', '--c', '[see] ok', '--words', 'w']);
  const before = e.events().length;
  for (const until of ['2', '3', 'rel']) {
    const r = e.run(['later', '1', '--until', until, '--words', 'w']);
    assert.equal(r.code, 1, until);
    assert.match(r.all, /waits on you about a card that card \d waits for.*so it would never come back/, until);
  }
  e.ok(['later', '1', '--until', '4', '--words', 'w']);
  assert.deepEqual(waiting(e), []);
  e.ok(['later', '1', '--back', '--words', 'w']);
  e.ok(['ask', 'now?', ...parts({ blocks: 1 })]);
  const q = e.run(['later', 'Q1', '--until', '3', '--words', 'w']);
  assert.equal(q.code, 1);
  assert.match(q.all, /Q1 holds a card that card 3 waits for, so card 3 cannot be done until it is answered/);
  assert.equal(e.run(['ask', 'again?', ...parts({ blocks: 1 }), '--not-before', '2']).code, 1);
  assert.equal(e.events().length, before + 3);
}));

test('a question asked about one card is put off and brought back by the card number, and the put-off list names it by that number', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the header reads like paper', '--c', '[owner] the header reads like the paper invoice', '--done', '--words', 'check the header']);
  e.ok(['ask', 'does the header read like the paper invoice?', '--context', 'Only you can say.', '--option', 'it does => done', '--option', 'it does not => back', '--act', '1 tick 1', '--act', '2 return 1', '--recommend', '1', '--because', 'it matches', '--nothing-waits', '--card', '1']);
  assert.match(e.ok(['later', '1', '--words', '1: later']), /^card 1 put off until .*: it leaves your list until then$/m);
  assert.deepEqual(putOff(e), [['1', `until ${tomorrow()}`, '1: later']]);
  assert.match(e.ok(['owner']), /^- 1 .* · until .*later 1 --back --words "…"$/m);
  assert.match(e.ok(['later', '1', '--back', '--words', '1: now']), /^card 1 is back on your list$/m);
  assert.deepEqual(putOff(e), []);
  e.ok(['later', 'Q1', '--words', 'w']);
  assert.deepEqual(putOff(e), [['1', `until ${tomorrow()}`, 'w']]);
  e.ok(['later', '1', '--back', '--words', 'now']);
  assert.deepEqual(waiting(e), ['question:Q1']);
}));
