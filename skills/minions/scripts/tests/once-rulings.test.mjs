import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withEnv, parts } from './helpers.mjs';
import { makeServer, listenFree, act, PAGE_FILE } from '../lib/server.mjs';

async function serve(e, fn) {
  const { server } = makeServer(e.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  const json = async (p) => JSON.parse(await (await fetch(new URL(p, base))).text());
  try {
    await fn({ json });
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

test("a ruling that reaches nobody is off the owner's line and off list decisions; list decisions --all still shows it", withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--c', 'works', '--words', 'w']);
  e.ok(['decide', 'a note for the record', '--scope', 'once']);
  assert.deepEqual(e.json(['board']).decided, []);
  assert.doesNotMatch(e.ok(['list', 'decisions']), /a note for the record/);
  assert.match(e.ok(['list', 'decisions', '--all']), /^D1 \(lead\): a note for the record/m);
}));

test('the Rules list of the board holds the rulings that reach someone, and the rulings recorded once sit beside it', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--c', 'works', '--words', 'w']);
  e.ok(['decide', 'keep it', '--scope', 'card:1']);
  e.ok(['decide', 'a note for the record', '--scope', 'once']);
  await serve(e, async ({ json }) => {
    const st = await json('state');
    assert.deepEqual(st.rules.map((d) => d.text), ['keep it']);
    assert.deepEqual(st.recordedOnce.map((d) => [d.label, d.text, d.reach]), [['D2', 'a note for the record', 'reaches nobody (recorded once)']]);
  });
}));

test("an answer with no scope reaches the card the question holds: it sits under the card's decisions, and Overturn keeps it there", withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--c', 'works', '--words', 'w']);
  e.ok(['ask', 'which size?', ...parts({ blocks: '1' })]);
  e.ok(['answer', 'Q1', 'large', '--words', 'large']);
  assert.match(e.ok(['show', '1']), /^ {2}D1 \(owner: "large"\) \[card 1\]: which size\? Answer: large$/m);
  assert.match(e.ok(['list', 'decisions']), /^D1 \(owner: "large"\) \[card 1\]: which size\? Answer: large$/m);
  await serve(e, async ({ json }) => {
    assert.deepEqual((await json('state')).recordedOnce, []);
  });
  await act(e.dir, { do: 'overturn', rule: 'D1', words: 'no, small' });
  assert.match(e.ok(['show', '1']), /^ {2}D1 \(owner: "large"\) \[card 1\]: which size\? Answer: large · ended by D2$/m);
  assert.match(e.ok(['show', '1']), /^ {2}D2 \(owner: "no, small"\) \[card 1\]: D1 no longer holds: which size\? Answer: large$/m);
  await serve(e, async ({ json }) => {
    assert.deepEqual((await json('state')).recordedOnce, []);
  });
}));

test('a ruling that answers a question sits in the history of the card the question holds, with Overturn, and stays there once overturned', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--c', 'works', '--words', 'w']);
  e.ok(['ask', 'which size?', ...parts({ blocks: '1' })]);
  e.ok(['answer', 'Q1', 'large', '--scope', 'once', '--words', 'large']);
  assert.match(e.ok(['show', '1']), /^ {2}D1 \(owner: "large"\): which size\? Answer: large · reaches nobody \(recorded once\)$/m);
  assert.doesNotMatch(e.ok(['list', 'decisions']), /which size/);
  await serve(e, async ({ json }) => {
    assert.deepEqual((await json('state')).recordedOnce.map((d) => [d.label, d.about]), [['D1', 'Q1']]);
    const history = (await json('state?card=1')).card.history;
    assert.deepEqual(history.filter((h) => h.rule).map((h) => [h.rule, h.text]), [['D1', 'D1: which size? Answer: large']]);
  });
  await act(e.dir, { do: 'overturn', rule: 'D1', words: 'no, small' });
  assert.match(e.ok(['show', '1']), /^ {2}D1 \(owner: "large"\): which size\? Answer: large · reaches nobody \(recorded once\) · ended by D2$/m);
  assert.match(e.ok(['show', '1']), /^ {2}D2 \(owner: "no, small"\): D1 no longer holds: which size\? Answer: large · reaches nobody \(recorded once\)$/m);
  await serve(e, async ({ json }) => {
    assert.deepEqual((await json('state')).recordedOnce.map((d) => [d.label, d.about]), [['D2', 'Q1']]);
    const history = (await json('state?card=1')).card.history;
    assert.deepEqual(history.filter((h) => h.rule).map((h) => h.rule), ['D2']);
    assert.ok(history.some((h) => h.text === 'D1: which size? Answer: large'));
  });
}));

test('the board page links to the rulings recorded once from Rules, and a ruling in a card\'s history opens on Rules, where Overturn is', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(html, /rulings recorded once: /);
  assert.match(html, /data-act="oncelist"/);
  assert.match(html, /function openOnceList\(\) \{/);
  assert.match(html, /\(h\.rule \? ' <a href="#\/rules\/' \+ esc\(h\.rule\) \+ '" data-k="hist-rule">' \+ esc\(h\.rule\) \+ ' on Rules<\/a>' : ''\)/);
  assert.match(html, /if \(scr === 'rules' && p\[1\] && !\(M\(\)\.rules \|\| \[\]\)\.some\(\(r\) => r\.label === p\[1\]\)\) openRuleSheet\(p\[1\]\);/);
  assert.doesNotMatch(html, /data-act="overturn"/, 'Work records nothing: Overturn stays on Rules');
});
