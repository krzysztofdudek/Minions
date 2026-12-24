import test from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, wtOf } from '../board.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { watchEvents } from '../../lib/watch.mjs';
import { makeLeadSender, sendToThread, LEAD_SEND } from '../../lib/leadthread.mjs';


function ask(e, text, env) {
  e.ok(['ask', '--scope', 'once', text, '--context', 'The invoice page is plain grey today.',
    '--option', 'gold => the page matches the logo', '--option', 'bone => the page is easy to print',
    '--recommend', '1', '--because', 'customers know the colour from the logo', '--nothing-waits'], env && { env });
}

function fakeRunner() {
  const sends = [];
  return { sends, send: async (env, thread, message) => (sends.push({ thread, message }), { ok: true, said: '' }) };
}

test('the hub sends one event of the watch once to the thread the console set, and none again after a restart', withEnv({}, async (e) => {
  e.board('g');
  const runner = fakeRunner();
  assert.deepEqual(await makeLeadSender({ env: e.env(), send: runner.send }).pass([e.dir]), [0]);
  assert.equal(runner.sends.length, 0, 'no thread is set, so nothing is sent');

  e.ok(['watch', 'thread', 'thread-lead']);
  ask(e, 'Which colour should the invoice use?');
  let at = 0;
  const now = () => at;
  const first = makeLeadSender({ env: e.env(), send: runner.send, now });
  await first.pass([e.dir]);
  assert.equal(runner.sends.length, 1);
  assert.equal(runner.sends[0].thread, 'thread-lead');
  assert.match(runner.sends[0].message, /Which colour should the invoice use\?/);

  at += LEAD_SEND.idleLookMs + 1000;
  await first.pass([e.dir]);
  assert.equal(runner.sends.length, 1, 'the same hub sends it only once');
  const restarted = makeLeadSender({ env: e.env(), send: runner.send, now });
  await restarted.pass([e.dir]);
  assert.equal(runner.sends.length, 1, 'a restarted hub sends it not again');
  ask(e, 'Which font should the invoice use?', { T3CODE_THREAD_ID: 'thread-lead' });
  at += LEAD_SEND.lookMs + 1000;
  await restarted.pass([e.dir]);
  assert.equal(runner.sends.length, 2, 'a new event is sent once');
  assert.match(runner.sends[1].message, /Which font should the invoice use\?/);
}));

test('a send the thread does not take is tried again, and the console can turn the sending off', withEnv({}, async (e) => {
  e.board('g');
  e.ok(['watch', 'thread', 'thread-lead']);
  ask(e, 'Which colour should the invoice use?');
  let ok = false;
  const sends = [];
  const said = [];
  let at = 0;
  const sender = makeLeadSender({ env: e.env(), send: async (env, thread) => (sends.push(thread), { ok, said: 'thread not found' }), say: (root, l) => said.push(l), now: () => at });
  await sender.pass([e.dir]);
  assert.equal(sends.length, 1);
  assert.match(said.join('\n'), /could not be sent to the T3 thread thread-lead: thread not found/);
  ok = true;
  at += LEAD_SEND.lookMs + 1000;
  await sender.pass([e.dir]);
  assert.equal(sends.length, 1, 'a failed send waits before it is tried again');
  at += LEAD_SEND.retryMs;
  await sender.pass([e.dir]);
  assert.equal(sends.length, 2, 'the failed send is tried again');
  e.ok(['watch', 'thread', '--off']);
  assert.match(e.ok(['watch', 'thread']), /no thread is set/);
}));

test('the send hands the message to T3 on its input, for the thread named', { skip: process.platform === 'win32' && 'the stand-in for t3 is a shell script' }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lead-thread-'));
  try {
    const got = path.join(base, 'got.json');
    fs.writeFileSync(path.join(base, 't3.mjs'), `import fs from 'node:fs';\nlet input = '';\nprocess.stdin.on('data', (c) => (input += c));\nprocess.stdin.on('end', () => fs.writeFileSync(${JSON.stringify(got)}, JSON.stringify({ argv: process.argv.slice(2), input })));\n`);
    fs.writeFileSync(path.join(base, 't3'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(base, 't3.mjs')}" "$@"\n`, { mode: 0o755 });
    const r = await sendToThread({ ...process.env, PATH: [base, process.env.PATH].join(path.delimiter) }, 'thread-lead', 'Minions here: one event');
    assert.equal(r.ok, true, r.said);
    assert.deepEqual(JSON.parse(fs.readFileSync(got, 'utf8')), { argv: ['thread', 'send', 'thread-lead', '-', '--json'], input: 'Minions here: one event' });
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

// a sender whose sends land in a list, and whose next look at the board is due each time
function sender(e, options = {}) {
  const sends = [];
  let at = 0;
  const lead = makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sends.push({ thread, message }), options.during?.(), { ok: true, said: '' }), now: () => at, ...options.lead });
  return { sends, pass: () => (at += LEAD_SEND.idleLookMs + 1000, lead.pass([e.dir])) };
}

test('naming a lead thread sends it no message for anything that waited before, and the answer says how many things wait', withEnv({}, async (e) => {
  e.board('g');
  ask(e, 'Which colour should the invoice use?');
  ask(e, 'Which paper should the invoice use?');
  e.ok(['answer', 'Q2', '--pick', '1', '--words', 'the first one']);
  const said = e.ok(['watch', 'thread', 'thread-lead']);
  assert.match(said, /^the hub sends each event of the watch to the T3 thread thread-lead, once, also across its restarts; 2 things wait for the lead and are not sent to it {3}→ minions next$/m);
  const listed = e.ok(['next']);
  assert.match(listed, /what waits on the owner[^\n]* Q1 /, 'the command it names lists the question');
  assert.match(listed, /Q2 was answered, and the lead has not taken the answer/, 'and the answer');
  assert.deepEqual(e.json(['watch', 'thread', 'thread-lead']), { thread: 'thread-lead', waiting: 2, cmd: 'minions next' });
  const hub = sender(e);
  await hub.pass();
  assert.deepEqual(hub.sends, [], 'what waited before is sent to no thread');
  ask(e, 'Which font should the invoice use?');
  await hub.pass();
  assert.equal(hub.sends.length, 1);
  assert.match(hub.sends[0].message, /Which font should the invoice use\?/);
  assert.doesNotMatch(hub.sends[0].message, /Which colour|Which paper/);
  const fromLead = () => e.ok(['next'], { env: { T3CODE_THREAD_ID: 'thread-lead' } });
  const told = fromLead();
  assert.match(told, /^Q2 was answered, and here is the answer whole, so the lead has heard it:\nQ2 "Which paper should the invoice use\?" answered by the owner at /m, 'nobody but the lead hears it for the lead');
  assert.doesNotMatch(told, /has not taken the answer/);
  assert.doesNotMatch(fromLead(), /Q2 /, 'the lead has heard it once next showed it there');
}));

test('a thread named while a message is on its way to the one before it hears only what comes from then on', withEnv({}, async (e) => {
  e.board('g');
  e.ok(['watch', 'thread', 'thread-old']);
  ask(e, 'Which colour should the invoice use?');
  let named = false;
  const hub = sender(e, { during() {
    if (named) return;
    named = true;
    ask(e, 'Which paper should the invoice use?');
    e.ok(['watch', 'thread', 'thread-new']);
  } });
  await hub.pass();
  assert.deepEqual(hub.sends.map((m) => m.thread), ['thread-old']);
  await hub.pass();
  assert.equal(hub.sends.length, 1, 'both questions waited when the new thread was named');
  ask(e, 'Which font should the invoice use?');
  await hub.pass();
  assert.deepEqual(hub.sends.map((m) => m.thread), ['thread-old', 'thread-new']);
  assert.doesNotMatch(hub.sends[1].message, /Which colour|Which paper/);
}));

test('a thread named while T3 is asked for the one before it is sent nothing of what waited', withEnv({}, async (e) => {
  e.board('g');
  e.ok(['watch', 'thread', 'thread-lead']);
  ask(e, 'Which colour should the invoice use?');
  let named = false;
  const hub = sender(e, { lead: { find: async (env, root, lead) => {
    if (!named) e.ok(['watch', 'thread', 'thread-lead']);
    named = true;
    return { thread: lead.thread };
  } } });
  await hub.pass();
  await hub.pass();
  assert.deepEqual([named, hub.sends], [true, []]);
}));

test('a lead thread that was renamed, replaced by another of its title and named again hears nothing twice', withEnv({}, async (e) => {
  e.board('g');
  e.ok(['watch', 'thread', 'thread-old']);
  let thread = 'thread-old';
  const hub = sender(e, { lead: { find: async () => ({ thread, title: 'Shop • Lead' }) } });
  ask(e, 'Which colour should the invoice use?');
  await hub.pass();
  thread = 'thread-new';
  await hub.pass();
  assert.equal(hub.sends.length, 1, 'the thread that takes over is told nothing of what the first one heard');
  e.ok(['next'], { env: { T3CODE_THREAD_ID: 'thread-old' } });
  ask(e, 'Which paper should the invoice use?');
  await hub.pass();
  assert.equal(hub.sends[1]?.thread, 'thread-new');
  assert.doesNotMatch(hub.sends[1].message, /Which colour/);
  e.ok(['watch', 'thread', 'thread-new']);
  await hub.pass();
  assert.equal(hub.sends.length, 2, 'named again, it hears nothing again');
}));

test('while the lead has run no command since the last message to its thread, new events join the next message, one line each, with no line about the default reaction', withEnv({}, async (e) => {
  e.board('g', [], { env: { T3CODE_THREAD_ID: 'thread-lead' } });
  const cards = [1, 2, 3].map((n) => e.card(`card ${n}`, '[see] it is done', ['--area', `a${n}`]));
  const wt = cards.map((no) => wtOf(e.ok(['dispatch', String(no)])));
  const stuck = (i, note) => e.ok(['report', `B${i + 1}`, '-'], { cwd: wt[i], input: JSON.stringify({ cards: { [cards[i]]: { state: 'stuck', note } } }) });
  stuck(0, 'the first note');
  const sends = [];
  let at = 0;
  const sender = makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sends.push({ thread, message }), { ok: true, said: '' }), now: () => at });
  await sender.pass([e.dir]);
  assert.equal(sends.length, 1, 'the first event goes at once');
  assert.match(sends[0].message, /the first note/);
  assert.doesNotMatch(sends[0].message, /reaction|agreed|by default/);

  stuck(1, 'the second note');
  stuck(2, 'the third note');
  at += LEAD_SEND.lookMs + 1000;
  await sender.pass([e.dir]);
  assert.equal(sends.length, 1, 'the lead has run no command since its last message, so the next events wait');

  e.ok(['next'], { env: { T3CODE_THREAD_ID: 'thread-lead' } });
  at += LEAD_SEND.lookMs + 1000;
  await sender.pass([e.dir]);
  assert.equal(sends.length, 2, 'once the lead has run a command, the waiting events go in one message');
  assert.equal(sends[1].thread, 'thread-lead');
  const [head, ...lines] = sends[1].message.split('\n');
  assert.equal(head, 'Minions here, from the board\'s watch: 2 new things');
  assert.equal(lines.length, 2, 'one line for each event');
  assert.match(lines[0], new RegExp(`^decide · stuck · Q2 to the lead, from worker w2 of B2 stopped on card ${cards[1]}: "the second note" {3}→ minions answer Q2 "<your answer>"$`));
  assert.match(lines[1], new RegExp(`^decide · stuck · Q3 to the lead, from worker w3 of B3 stopped on card ${cards[2]}: "the third note" {3}→ minions answer Q3 "<your answer>"$`));
  assert.doesNotMatch(sends[1].message, /reaction|agreed/);
}));

test('a question answered while the message is put together is not sent to the lead', withEnv({}, async (e) => {
  e.board('g');
  e.ok(['watch', 'thread', 'thread-lead']);
  ask(e, 'Which colour should the invoice use?');
  ask(e, 'Which font should the invoice use?');
  const sends = [];
  let answered = false;
  const gather = (ctx) => {
    const items = watchEvents(ctx);
    if (!answered) {
      answered = true;
      e.ok(['answer', 'Q1', 'gold', '--pick', '1', '--words', 'gold']);
    }
    return items;
  };
  const sender = makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sends.push(message), { ok: true, said: '' }), now: () => 0, gather });
  await sender.pass([e.dir]);
  assert.equal(sends.length, 1);
  assert.match(sends[0], /Which font/);
  assert.doesNotMatch(sends[0], /^owner · Q1/m);
  assert.match(sends[0], /^answer · Q1 "Which colour should the invoice use\?" answered by the owner/m);
}));

test('a note of several lines takes one line in a message of several things', withEnv({}, async (e) => {
  e.board('g', [], { env: { T3CODE_THREAD_ID: 'thread-lead' } });
  const cards = [1, 2, 3].map((n) => e.card(`card ${n}`, '[see] it is done', ['--area', `a${n}`]));
  const wt = cards.map((no) => wtOf(e.ok(['dispatch', String(no)])));
  const stuck = (i, note) => e.ok(['report', `B${i + 1}`, '-'], { cwd: wt[i], input: JSON.stringify({ cards: { [cards[i]]: { state: 'stuck', note } } }) });
  stuck(0, 'the first note');
  const sends = [];
  let at = 0;
  const sender = makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sends.push(message), { ok: true, said: '' }), now: () => at });
  await sender.pass([e.dir]);
  stuck(1, 'the second note\nwith a second line\nand a third');
  stuck(2, 'the third note');
  e.ok(['next'], { env: { T3CODE_THREAD_ID: 'thread-lead' } });
  at += LEAD_SEND.lookMs + 1000;
  await sender.pass([e.dir]);
  assert.equal(sends.length, 2);
  const [head, ...lines] = sends[1].split('\n');
  assert.equal(head, 'Minions here, from the board\'s watch: 2 new things');
  assert.equal(lines.length, 2, 'one line for each event');
  assert.match(lines[0], /"the second note with a second line and a third"/);
}));

test('a lead that has run no command for an hour since its last message gets all that waits in one message, at most once an hour', withEnv({}, async (e) => {
  e.board('g');
  e.ok(['watch', 'thread', 'thread-lead']);
  ask(e, 'Which colour should the invoice use?');
  const sends = [];
  let moved = 0;
  const sender = makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sends.push(message), { ok: true, said: '' }), now: () => Date.now() + moved });
  const later = (ms) => {
    moved += ms;
  };
  await sender.pass([e.dir]);
  assert.equal(sends.length, 1, 'the first event goes at once');
  ask(e, 'Which font should the invoice use?');
  ask(e, 'Which border should the invoice use?');
  later(LEAD_SEND.lookMs + 1000);
  await sender.pass([e.dir]);
  assert.equal(sends.length, 1, 'the lead has run no command since its message, so the next events wait');
  later(59 * 60 * 1000);
  await sender.pass([e.dir]);
  assert.equal(sends.length, 1, 'less than an hour of silence sends nothing');
  later(2 * 60 * 1000);
  await sender.pass([e.dir]);
  assert.equal(sends.length, 2, 'an hour of silence sends all that waits in one message');
  const [head, ...lines] = sends[1].split('\n');
  assert.equal(head, 'Minions here, from the board\'s watch: 2 new things');
  assert.equal(lines.length, 2, 'one line for each event');
  assert.match(sends[1], /Which font/);
  assert.match(sends[1], /Which border/);
  ask(e, 'Which logo should the invoice use?');
  later(10 * 60 * 1000);
  await sender.pass([e.dir]);
  assert.equal(sends.length, 2, 'the next message comes an hour after the last one, so the new event waits');
  later(51 * 60 * 1000);
  await sender.pass([e.dir]);
  assert.equal(sends.length, 3, 'an hour after the last message, the event that waits goes');
  assert.match(sends[2], /Which logo/);
}));

test('the lead.silent setting of the board sets the hour: ten minutes of silence send what waits', withEnv({}, async (e) => {
  e.board('g');
  e.ok(['watch', 'thread', 'thread-lead']);
  e.ok(['set', 'lead.silent', '10', '--words', 'ten minutes is enough']);
  ask(e, 'Which colour should the invoice use?');
  const sends = [];
  let moved = 0;
  const sender = makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sends.push(message), { ok: true, said: '' }), now: () => Date.now() + moved });
  const later = (ms) => {
    moved += ms;
  };
  await sender.pass([e.dir]);
  ask(e, 'Which font should the invoice use?');
  later(LEAD_SEND.lookMs + 1000);
  await sender.pass([e.dir]);
  assert.equal(sends.length, 1, 'the lead has run no command since its message');
  later(9 * 60 * 1000);
  await sender.pass([e.dir]);
  assert.equal(sends.length, 1, 'nine minutes of silence is not ten');
  later(2 * 60 * 1000);
  await sender.pass([e.dir]);
  assert.equal(sends.length, 2, 'ten minutes of silence send what waits');
  assert.match(sends[1], /Which font/);
}));

test('while a sent message waits for the lead to run a command, the hub looks at the board once a minute, and as soon as before once the lead has run one', withEnv({}, async (e) => {
  e.board('g', [], { env: { T3CODE_THREAD_ID: 'thread-lead' } });
  let at = 0;
  let looks = 0;
  const sends = [];
  const sender = makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sends.push(message), { ok: true, said: '' }), now: () => at, gather: (ctx) => (looks++, watchEvents(ctx)) });
  const after = async (ms) => {
    at += ms;
    looks = 0;
    await sender.pass([e.dir]);
    return looks > 0;
  };
  ask(e, 'Which colour should the invoice use?');
  assert.equal(await after(0), true);
  assert.equal(sends.length, 1);
  ask(e, 'Which font should the invoice use?');
  assert.equal(await after(LEAD_SEND.lookMs + 1000), false, 'nothing may be sent, so nothing is looked at yet');
  assert.equal(await after(LEAD_SEND.idleLookMs - LEAD_SEND.lookMs), true, 'a minute after the last look it looks');
  assert.equal(sends.length, 1);
  e.ok(['next'], { env: { T3CODE_THREAD_ID: 'thread-lead' } });
  assert.equal(await after(LEAD_SEND.lookMs + 1000), true, 'the lead has run a command');
  assert.equal(sends.length, 2);
  assert.match(sends[1], /Which font should the invoice use\?/);
}));

test("the board's state shows since when the lead is silent and how many things wait for it, and shows nothing once the lead runs a command", withEnv({}, async (e) => {
  e.board('g');
  e.ok(['watch', 'thread', 'thread-lead']);
  ask(e, 'Which colour should the invoice use?');
  await makeLeadSender({ env: e.env(), send: async () => ({ ok: true, said: '' }), now: () => 0 }).pass([e.dir]);
  const quiet = e.state().board.silence;
  assert.match(quiet.since, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.equal(quiet.waiting, 0, 'the message went, so nothing waits');
  ask(e, 'Which font should the invoice use?');
  assert.equal(e.state().board.silence.waiting, 1, 'one thing waits for the lead');
  e.ok(['next'], { env: { T3CODE_THREAD_ID: 'thread-lead' } });
  assert.equal(e.state().board.silence, null, 'a command of the lead ends the silence');
}));
