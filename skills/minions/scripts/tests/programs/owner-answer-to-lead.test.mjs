import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, script, withEnv } from '../board.mjs';
import { world } from '../sync-kit.mjs';
import { makeLeadSender, LEAD_SEND } from '../../lib/leadthread.mjs';

const POSIX = { skip: process.platform === 'win32' && 'the stand-in for t3 is a shell script' };
const LEAD = 'thread-lead';

// a T3 of this machine: the threads are a file the test writes, and what a thread got is kept beside it
function fakeT3(e, threads = [{ threadId: LEAD, title: 'Shop • Lead' }]) {
  const at = (name) => path.join(e.base, name);
  const set = (list) => fs.writeFileSync(at('threads.json'), JSON.stringify(list.map((t) => ({ projectId: 'p1', ...t }))));
  set(threads);
  const file = script(e, 't3.mjs', `import fs from 'node:fs';
const [, verb, id] = process.argv.slice(2);
const threads = JSON.parse(fs.readFileSync(${JSON.stringify(at('threads.json'))}, 'utf8'));
if (verb === 'list') console.log(JSON.stringify(threads));
else if (verb === 'show') {
  const thread = threads.find((t) => t.threadId === id);
  if (thread) console.log(JSON.stringify({ thread, messages: [] }));
  else { console.error('Thread ' + id + ' was not found'); process.exit(1); }
} else fs.appendFileSync(${JSON.stringify(at('got'))}, JSON.stringify({ thread: id, text: fs.readFileSync(0, 'utf8') }) + '\\n');`);
  const dir = path.join(e.base, 'path-t3');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 't3'), `#!/bin/sh\nexec ${file} "$@"\n`, { mode: 0o755 });
  const got = () => (fs.existsSync(at('got')) ? fs.readFileSync(at('got'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { set, got, env: e.env({ PATH: [dir, e.env().PATH].join(path.delimiter) }) };
}

const ASK = (text) => ['ask', '--scope', 'once', text, '--context', 'It is plain today.', '--option', 'gold => it matches the logo', '--option', 'bone => it prints well', '--recommend', '1', '--because', 'the logo has it', '--nothing-waits'];

function hub(t3, root, said = []) {
  let moved = 0;
  const start = () => makeLeadSender({ env: t3.env, now: () => Date.now() + moved, say: (r, l) => said.push(l) });
  let sender = start();
  return {
    said,
    later: (ms) => { moved += ms; },
    restart: () => { sender = start(); },
    pass: () => sender.pass([root]),
  };
}

test('An answer of the owner is sent to the lead at once, also when the lead did nothing on the board for an hour and when another message went to it within the hour.', POSIX, withEnv({}, async (e) => {
  e.board('g');
  const t3 = fakeT3(e);
  e.ok(['watch', 'thread', LEAD]);
  e.ok(ASK('Which colour should the invoice use?'));
  e.ok(ASK('Which font should the invoice use?'));
  const h = hub(t3, e.dir);
  await h.pass();
  assert.equal(t3.got().length, 1);

  e.ok(ASK('Which border should the invoice use?'));
  e.ok(['answer', 'Q1', '--pick', '1', '--words', 'the gold one']);
  h.later(LEAD_SEND.lookMs + 1000);
  await h.pass();
  assert.equal(t3.got().length, 2, 'another message went a moment ago, and the answer goes all the same');
  const { thread, text } = t3.got()[1];
  assert.equal(thread, LEAD);
  assert.match(text, /^Minions here, from the board's watch: answer\nQ1 "Which colour should the invoice use\?" answered by the owner at \S+: option 1 "gold", his words "the gold one" · no card of it is free now {3}→ minions show Q1$/);
  assert.doesNotMatch(text, /border/, 'what else waits keeps one message an hour');
  assert.doesNotMatch(e.ok(['next']), /Q1 was answered, and the lead has not taken/);

  h.later(2 * 60 * 60 * 1000);
  await h.pass();
  assert.equal(t3.got().length, 3);
  assert.match(t3.got()[2].text, /border/);
  assert.doesNotMatch(t3.got()[2].text, /the gold one/);

  e.ok(['answer', 'Q2', 'neither of them', '--words', 'neither of them']);
  h.restart();
  await h.pass();
  assert.equal(t3.got().length, 4, 'an hour after the last message is not needed');
  h.restart();
  h.later(2 * 60 * 60 * 1000);
  await h.pass();
  assert.equal(t3.got().filter((m) => m.text.includes('neither of them')).length, 1, 'a restarted hub tells it not again');
}));

test('an answer goes to the thread that now has the title of the lead, and while none is open it stays in next with the reason in the log', POSIX, withEnv({}, async (e) => {
  e.board('g');
  const t3 = fakeT3(e);
  e.ok(['watch', 'thread', LEAD]);
  e.ok(ASK('Which colour should the invoice use?'));
  e.ok(ASK('Which font should the invoice use?'));
  const h = hub(t3, e.dir);
  await h.pass();

  const old = { threadId: LEAD, title: 'Shop • Lead, until 2026.12.20', settled: true };
  t3.set([old]);
  e.ok(['answer', 'Q1', '--pick', '1', '--words', 'gold']);
  h.later(LEAD_SEND.lookMs + 1000);
  await h.pass();
  assert.equal(t3.got().length, 1);
  assert.match(h.said.join('\n'), /no open T3 thread is titled "Shop • Lead"/);
  assert.match(e.ok(['next']), /Q1 was answered, and the lead has not taken the answer: "gold" → minions show Q1/);

  t3.set([old, { threadId: 'thread-new', title: 'Shop • Lead' }]);
  h.later(LEAD_SEND.retryMs + 1000);
  await h.pass();
  assert.deepEqual(t3.got().slice(1).map((m) => [m.thread, m.text.includes('Q1 ')]), [['thread-new', true]]);
  assert.equal(e.json(['watch', 'thread']).thread, 'thread-new');
  assert.doesNotMatch(e.ok(['next']), /has not taken/);
}));

test('an answer that came by a sync from another computer is told to the lead once', POSIX, withEnv({ git: false }, async (e) => {
  const w = world(e);
  const t3 = fakeT3(e);
  const { one, two } = w;
  one.m.ok(['watch', 'thread', LEAD]);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  const asked = two.m.ok(ASK('Which colour should the invoice use?'));
  const q = asked.match(/Q[\w-]+/)?.[0];
  assert.ok(q, asked);
  two.m.ok(['answer', q, '--pick', '2', '--words', 'bone']);
  two.m.ok(['sync']);
  one.m.ok(['sync']);
  const h = hub(t3, one.m.dir);
  await h.pass();
  assert.equal(t3.got().length, 1);
  assert.match(t3.got()[0].text, /option 2 "bone", his words "bone"/);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  h.restart();
  h.later(2 * 60 * 60 * 1000);
  await h.pass();
  assert.equal(t3.got().length, 1);
  assert.doesNotMatch(two.m.ok(['next']), /has not taken/, 'the other computer reads that it was taken');
}));
