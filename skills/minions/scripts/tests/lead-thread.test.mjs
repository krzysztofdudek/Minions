import test from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeLeadSender, sendToThread, LEAD_SEND } from '../lib/leadthread.mjs';

function ask(e, text) {
  e.ok(['ask', text, '--context', 'The invoice page is plain grey today.',
    '--option', 'gold => the page matches the logo', '--option', 'bone => the page is easy to print',
    '--recommend', '1', '--because', 'customers know the colour from the logo', '--nothing-waits']);
}

function fakeRunner() {
  const sends = [];
  return { sends, send: async (env, thread, message) => (sends.push({ thread, message }), { ok: true, said: '' }) };
}

test('the hub sends one event of the watch once to the thread the console set, and none again after a restart', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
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
  ask(e, 'Which font should the invoice use?');
  at += LEAD_SEND.lookMs + 1000;
  await restarted.pass([e.dir]);
  assert.equal(runner.sends.length, 2, 'a new event is sent once');
  assert.match(runner.sends[1].message, /Which font should the invoice use\?/);
}));

test('a send the thread does not take is tried again, and the console can turn the sending off', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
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
