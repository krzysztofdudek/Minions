import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, script, withEnv } from '../board.mjs';
import { world } from '../sync-kit.mjs';
import { AT, PERSON, asked as askedIn, say, shared } from '../Say kit.mjs';
import { makeLeadSender, findLeadThread, LEAD_SEND, CLOSED_ASK_MS } from '../../lib/leadthread.mjs';

const POSIX = { skip: process.platform === 'win32' && 'the stand-in for t3 is a shell script' };
const LEAD = 'thread-lead';

// a T3 of this machine: the threads are a file the test writes, and what a thread got is kept beside it
function fakeT3(e, threads = [{ threadId: LEAD, title: 'Shop • Lead' }]) {
  const at = (name) => path.join(e.base, name);
  const set = (list) => fs.writeFileSync(at('threads.json'), JSON.stringify(list.map((t) => ({ projectId: 'p1', ...t }))));
  set(threads);
  const file = script(e, 't3.mjs', `import fs from 'node:fs';
const [, verb, id] = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(at('calls'))}, verb + '\\n');
const threads = JSON.parse(fs.readFileSync(${JSON.stringify(at('threads.json'))}, 'utf8'));
if (verb === 'list') console.log(JSON.stringify(threads));
else if (verb === 'show') {
  const thread = threads.find((t) => t.threadId === id);
  if (thread) console.log(JSON.stringify({ thread, messages: [] }));
  else { console.error('Thread ' + id + ' was not found'); process.exit(1); }
} else if (!threads.some((t) => t.threadId === id)) { console.error('Thread ' + id + ' was not found'); process.exit(1); }
else fs.appendFileSync(${JSON.stringify(at('got'))}, JSON.stringify({ thread: id, text: fs.readFileSync(0, 'utf8') }) + '\\n');`);
  const dir = path.join(e.base, 'path-t3');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 't3'), `#!/bin/sh\nexec ${file} "$@"\n`, { mode: 0o755 });
  const got = () => (fs.existsSync(at('got')) ? fs.readFileSync(at('got'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const calls = () => (fs.existsSync(at('calls')) ? fs.readFileSync(at('calls'), 'utf8').split('\n').filter(Boolean) : []);
  return { set, got, calls, env: e.env({ PATH: [dir, e.env().PATH].join(path.delimiter) }) };
}

const ASK = (text) => ['ask', '--scope', 'once', text, '--context', 'It is plain today.', '--option', 'gold => it matches the logo', '--option', 'bone => it prints well', '--recommend', '1', '--because', 'the logo has it', '--nothing-waits'];

function hub(t3, root, { said = [], find = null } = {}) {
  let moved = 0;
  const start = () => makeLeadSender({ env: t3.env, now: () => Date.now() + moved, say: (r, l) => said.push(l), find });
  let sender = start();
  return {
    said,
    later: (ms) => { moved += ms; },
    restart: () => { sender = start(); },
    // a shared board's first look at its remote runs beside the pass, and what waited for it goes with the next one
    pass: async () => {
      await sender.pass([root]);
      if (await sender.looked()) await sender.pass([root]);
    },
    passOnly: () => sender.pass([root]),
    looked: () => sender.looked(),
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

test('An answer of the owner reaches the lead\'s thread also after that thread was renamed and stayed open.', POSIX, withEnv({}, async (e) => {
  e.board('g');
  const t3 = fakeT3(e);
  e.ok(['watch', 'thread', LEAD], { env: { PATH: t3.env.PATH } });
  t3.set([{ threadId: LEAD, title: 'Van • Lead' }]);
  e.ok(ASK('Which colour should the invoice use?'));
  e.ok(['answer', 'Q1', '--pick', '1', '--words', 'gold']);
  const h = hub(t3, e.dir);
  await h.pass();
  assert.deepEqual(t3.got().map((m) => [m.thread, m.text.includes('Q1 ')]), [[LEAD, true]]);
  t3.set([{ threadId: LEAD, title: 'Van • Lead, until 2026.12.20', settled: true }, { threadId: 'older', title: 'Van • Lead', createdAt: '2026-12-01T00:00:00Z' }, { threadId: 'newer', title: 'Van • Lead', createdAt: '2026-12-02T00:00:00Z' }]);
  e.ok(ASK('Which font should the invoice use?'));
  e.ok(['answer', 'Q2', '--pick', '1', '--words', 'gold']);
  h.later(LEAD_SEND.lookMs + 1000);
  await h.pass();
  assert.equal(t3.got()[1].thread, 'newer', 'the new title was learnt, and the newest of two open threads has it');
}));

test('After the lead\'s thread is named and then rotated before any message went to it, an answer of the owner goes to the new open thread with the title the first one had when it was named.', POSIX, withEnv({}, async (e) => {
  e.board('g');
  const t3 = fakeT3(e);
  e.ok(['watch', 'thread', LEAD], { env: { PATH: t3.env.PATH } });
  t3.set([{ threadId: LEAD, title: 'Shop • Lead, until 2026.12.20', settled: true }, { threadId: 'thread-new', title: 'Shop • Lead' }]);
  e.ok(ASK('Which colour should the invoice use?'));
  e.ok(['answer', 'Q1', '--pick', '1', '--words', 'gold']);
  await hub(t3, e.dir).pass();
  assert.deepEqual(t3.got().map((m) => m.thread), ['thread-new']);
}));

test('a board whose thread was named without a title learns it at the hub\'s next look', POSIX, withEnv({}, async (e) => {
  e.board('g');
  const t3 = fakeT3(e, []);
  e.ok(['watch', 'thread', LEAD], { env: { PATH: t3.env.PATH } });
  t3.set([{ threadId: LEAD, title: 'Shop • Lead' }]);
  const h = hub(t3, e.dir);
  await h.pass();
  t3.set([{ threadId: LEAD, title: 'Shop • Lead, until 2026.12.20', settled: true }, { threadId: 'thread-new', title: 'Shop • Lead' }]);
  e.ok(ASK('Which colour should the invoice use?'));
  h.later(LEAD_SEND.lookMs + 1000);
  await h.pass();
  assert.deepEqual(t3.got().map((m) => m.thread), ['thread-new']);
}));

test('An answer of the owner to a question that was passed on to him reaches the lead once, with the option he picked.', POSIX, withEnv({}, async (e) => {
  e.board('g');
  const t3 = fakeT3(e);
  const card = e.matter('wash the van');
  e.ok(['watch', 'thread', LEAD], { env: { PATH: t3.env.PATH } });
  e.ok(['ask', 'Which soap?', '--to', 'lead', '--blocks', String(card), '--option', 'green', '--option', 'blue']);
  e.ok(ASK('Which soap shall we use?'));
  e.ok(['answer', 'Q1', 'asked the owner: Q2']);
  const h = hub(t3, e.dir);
  await h.pass();
  e.ok(['answer', 'Q2', '--pick', '1', '--words', 'gold']);
  h.later(LEAD_SEND.lookMs + 1000);
  await h.pass();
  const told = t3.got().flatMap((m) => m.text.split('\n')).filter((l) => /answered by the owner/.test(l));
  assert.equal(told.length, 1, told.join('\n'));
  assert.match(told[0], new RegExp(`Q2 .*option 1 "gold".*free now: card ${card}`));
  assert.doesNotMatch(told[0], /green/);
  assert.doesNotMatch(e.ok(['next']), /has not taken/);
}));

test('the message about an answer to a question with parts holds its short name, the option picked and his words', POSIX, withEnv({}, async (e) => {
  e.board('g');
  const t3 = fakeT3(e);
  e.ok(['watch', 'thread', LEAD], { env: { PATH: t3.env.PATH } });
  fs.writeFileSync(path.join(e.dir, 'q.json'), JSON.stringify({ short: 'Colour of the invoice', text: 'Which colour should the invoice page use?', context: 'The page is plain grey today.', options: [{ choice: 'gold', leads: 'it matches the logo', recommended: 'the logo has it' }, { choice: 'bone', leads: 'it prints well' }] }));
  e.ok(['ask', '--scope', 'once', '--nothing-waits', '--file', 'q.json']);
  e.ok(['answer', 'Q1', '--pick', '1', '--words', 'the gold one']);
  await hub(t3, e.dir).pass();
  assert.match(t3.got()[0].text, /^Q1 "Colour of the invoice" answered by the owner at \S+: option 1 "gold", his words "the gold one" /m);
}));

test('a message that goes out between the two renames of a rotation waits, and the new thread gets it, also once the hub was started again', POSIX, withEnv({}, async (e) => {
  e.board('g');
  const t3 = fakeT3(e);
  e.ok(['watch', 'thread', LEAD], { env: { PATH: t3.env.PATH } });
  const old = { threadId: LEAD, title: 'Shop • Lead, until 2026.12.20' };
  t3.set([old]);
  e.ok(ASK('Which colour should the invoice use?'));
  e.ok(['answer', 'Q1', '--pick', '1', '--words', 'gold']);
  const h = hub(t3, e.dir);
  await h.pass();
  assert.deepEqual(t3.got(), [], 'a thread with an end date in its title is never the lead');

  t3.set([{ ...old, settled: true }, { threadId: 'thread-new', title: 'Shop • Lead' }]);
  h.restart();
  await h.pass();
  assert.deepEqual(t3.got().map((m) => m.thread), ['thread-new']);
}));

test('the title the lead was named by is looked for before the title learnt last', POSIX, withEnv({}, async (e) => {
  e.board('g');
  const t3 = fakeT3(e);
  e.ok(['watch', 'thread', LEAD], { env: { PATH: t3.env.PATH } });
  t3.set([{ threadId: LEAD, title: 'Shop • Lead, old' }]);
  e.ok(ASK('Which colour should the invoice use?'));
  const h = hub(t3, e.dir);
  await h.pass();
  t3.set([{ threadId: LEAD, title: 'Shop • Lead, old', settled: true }, { threadId: 'thread-new', title: 'Shop • Lead' }]);
  e.ok(['answer', 'Q1', '--pick', '1', '--words', 'gold']);
  h.later(LEAD_SEND.lookMs + 1000);
  await h.pass();
  assert.equal(t3.got()[1].thread, 'thread-new');
}));

test('a thread named or taken off while T3 is asked is not written over, and nothing goes to the old one', POSIX, withEnv({}, async (e) => {
  e.board('g');
  const t3 = fakeT3(e);
  e.ok(['watch', 'thread', LEAD], { env: { PATH: t3.env.PATH } });
  t3.set([{ threadId: LEAD, title: 'Van • Lead' }]);
  e.ok(ASK('Which colour should the invoice use?'));
  const h = hub(t3, e.dir, {
    find: async (env, root, lead) => {
      const found = await findLeadThread(env, root, lead);
      e.ok(['watch', 'thread', '--off']);
      return found;
    },
  });
  await h.pass();
  assert.deepEqual(t3.got(), []);
  assert.equal(e.json(['watch', 'thread']).thread, null);
}));

test('a kept thread with no title that is settled is asked about once while nothing waits, and at most every ten minutes while something does', POSIX, withEnv({}, async (e) => {
  e.board('g');
  const t3 = fakeT3(e, []);
  e.ok(['watch', 'thread', LEAD], { env: { PATH: t3.env.PATH } });
  t3.set([{ threadId: LEAD, settled: true }]);
  const before = t3.calls().length;
  const h = hub(t3, e.dir);
  const minutes = async (n) => {
    for (let i = 0; i < n; i++) {
      await h.pass();
      h.later(60000);
    }
  };
  await minutes(10);
  assert.deepEqual(t3.calls().slice(before), ['show']);

  t3.set([]);
  e.ok(ASK('Which colour should the invoice use?'));
  const asked = () => t3.calls().slice(before).filter((v) => v === 'show').length;
  await minutes(1);
  assert.equal(asked(), 2);
  await minutes(CLOSED_ASK_MS / 60000 - 1);
  assert.equal(asked(), 2);
  await minutes(2);
  assert.equal(asked(), 3);
}));

test('an answer that came through another program is told to the lead once, on this computer and on another', POSIX, withEnv({ git: false }, async (e) => {
  const { one, two, q } = shared(e);
  const t3 = fakeT3(e);
  one.ok(['watch', 'thread', LEAD]);
  const h = hub(t3, one.dir);
  await h.pass();
  const next = askedIn(one, 'Should the mail leave out old orders?');
  assert.equal(say(two, q, 2).exit, 0);
  assert.equal(say(one, next, 1).exit, 0);
  const told = () => t3.got().flatMap((m) => m.text.split('\n')).filter((l) => l.includes(`answered by ${PERSON} at ${AT}: `));
  h.later(LEAD_SEND.lookMs + 1000);
  await h.pass();
  assert.deepEqual(told().map((l) => l.match(/: (option \d "[^"]+")/)[1]).sort(), ['option 1 "Leave them out"', 'option 2 "Keep them"']);
  assert.match(say(one, next, 1).said.taken, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, 'who asks again reads when the lead got it');
  assert.doesNotMatch(one.ok(['next']), /has not taken/);
  h.restart();
  h.later(2 * 60 * 60 * 1000);
  await h.pass();
  assert.equal(told().length, 2);
}));

// two clones of one shared board whose lead's thread is named on the first one
function twoClones(e) {
  const w = world(e);
  const t3 = fakeT3(e);
  const [one, two] = [w.one.m, w.two.m];
  one.ok(['watch', 'thread', LEAD]);
  one.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.ok(['sync']);
  two.ok(['sync']);
  const asks = (text) => {
    const q = two.ok(ASK(text)).match(/Q[\w-]+/)[0];
    two.ok(['sync']);
    return q;
  };
  const answers = (q) => {
    two.ok(['answer', q, '--pick', '2', '--words', 'bone']);
    two.ok(['sync']);
  };
  return { one, t3, dir: one.dir, asks, answers };
}

test('a hub that starts, or comes back after its machine slept, looks at the remote of a shared board before it tells the lead anything', POSIX, withEnv({ git: false }, async (e) => {
  const { one, t3, dir, asks, answers } = twoClones(e);
  const first = asks('Which colour should the invoice use?');
  one.ok(['sync']);
  answers(first);
  const h = hub(t3, dir);
  await h.pass();
  assert.equal(t3.got().length, 1);
  assert.match(t3.got()[0].text, /^Minions here, from the board's watch: answer\n.* answered by the owner at .* option 2 "bone"/);

  const second = asks('Which font should the invoice use?');
  one.ok(['sync']);
  answers(second);
  h.later(2 * 60 * 60 * 1000);
  await h.pass();
  assert.equal(t3.got().length, 2);
  assert.match(t3.got()[1].text, /^Minions here, from the board's watch: answer\n.*Which font/);
  assert.doesNotMatch(t3.got().map((m) => m.text).join('\n'), /unsynced since|watch: owner/);
}));

test('while the remote of a shared board does not answer, the lead is told what this computer holds and since when', POSIX, withEnv({ git: false }, async (e) => {
  const { one, t3, dir, asks } = twoClones(e);
  asks('Which colour should the invoice use?');
  one.ok(['sync']);
  git(dir, 'remote', 'set-url', 'origin', path.join(e.base, 'away.git'));
  await hub(t3, dir).pass();
  assert.equal(t3.got().length, 1);
  assert.match(t3.got()[0].text, /Which colour[\s\S]*\nThis is what this computer holds: record unsynced since \d{4}-\d\d-\d\dT\S+: /);
}));

test('an answer this computer already holds goes to the lead at once while the first look at a remote that hangs still runs', POSIX, withEnv({ git: false }, async (e) => {
  const { one, t3, dir } = twoClones(e);
  one.ok(ASK('Which colour should the invoice use?'));
  one.ok(ASK('Which font should the invoice use?'));
  one.ok(['answer', 'Q1', '--pick', '1', '--words', 'gold']);
  const go = path.join(e.base, 'go');
  const slow = script(e, 'slow.mjs', `import fs from 'node:fs';
const wait = () => (fs.existsSync(${JSON.stringify(go)}) ? process.exit(1) : setTimeout(wait, 20));
wait();`);
  git(dir, 'config', 'core.sshCommand', slow);
  git(dir, 'remote', 'set-url', 'origin', 'ssh://nowhere/board.git');
  const h = hub(t3, dir);
  await h.passOnly();
  assert.equal(t3.got().length, 1);
  assert.match(t3.got()[0].text, /answered by the owner/);
  assert.doesNotMatch(t3.got()[0].text, /Which font/);
  fs.writeFileSync(go, '');
  await h.looked();
  await h.passOnly();
  assert.match(t3.got()[1].text, /Which font[\s\S]*record unsynced since/);
}));
