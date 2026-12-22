import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { SCRIPT, track, withEnv } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { WATCH_EVENTS, WATCH_MINUTES, eventCovers, watchEvents } from '../lib/watch.mjs';
import { MATTERS } from '../lib/matters.mjs';
import { ENGINE_WAITS } from '../lib/holds.mjs';

function ask(e, text) {
  e.ok(['ask', '--scope', 'once', text, '--context', 'The invoice page is plain grey today.',
    '--option', 'gold => the page matches the logo', '--option', 'bone => the page is easy to print',
    '--recommend', '1', '--because', 'customers know the colour from the logo', '--nothing-waits']);
}

// The in-process helper refuses a command that keeps running, so the watch runs as a process of its own.
function watch(e, ...args) {
  const child = track(spawn(process.execPath, [SCRIPT, 'watch', ...args], { cwd: e.dir, env: e.env(), stdio: ['ignore', 'pipe', 'pipe'] }));
  const got = { code: null, out: '', err: '' };
  child.stdout.on('data', (chunk) => (got.out += chunk));
  child.stderr.on('data', (chunk) => (got.err += chunk));
  return new Promise((resolve) => child.once('close', (code) => {
    got.code = code;
    resolve(got);
  }));
}

// What the engine records from the remote, the CI and the gates is written to the record here, as the engine writes it.
function onRecord(e, events) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  ctx.append(events);
}

test('one watch shows every lead the same events: a question for the owner, a stuck agent, a red check, and the delivery place or its CI failing', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoice total', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'export to the client board', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '1', '--here']);
  e.ok(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'Which tax rate applies to the bundle price?' } } }) });
  ask(e, 'Which colour should the invoice use?');
  onRecord(e, [
    { do: 'gate', gate: 'probes', commit: 'a'.repeat(40), state: 'red', red: ['P7'], runs: [] },
    { do: 'remote.down', remote: 'origin', said: 'could not resolve host' },
    { do: 'ci', commit: 'b'.repeat(40), branch: 'next', state: 'red', said: 'test (ubuntu) failed' },
  ]);

  const got = await watch(e, '--json');
  assert.equal(got.code, 0, got.err);
  const seen = JSON.parse(got.out);
  assert.equal(seen.replaced, false);
  assert.equal(seen.ended, false);
  const of = (event) => seen.new.filter((x) => x.event === event);
  assert.match(of('owner').map((x) => x.line).join('\n'), /Which colour should the invoice use\?/);
  assert.match(of('decide').map((x) => x.line).join('\n'), /stuck · Q1 to the lead, from worker \S+ of B1 stopped on card 1: "Which tax rate applies/);
  assert.deepEqual(of('stuck').filter((x) => /card 1/.test(x.line)), [], 'the stop reaches the lead once, as decide');
  assert.match(of('red').map((x) => x.line).join('\n'), /the check probes is red on .+ at aaaaaaa.*: P7/);
  const delivery = of('delivery').map((x) => x.line).join('\n');
  assert.match(delivery, /the remote origin does not answer since .+: could not resolve host/);
  assert.match(delivery, /the CI is red on next at bbbbbbb: test \(ubuntu\) failed/);

  const text = await watch(e, '--for', '0.05');
  assert.equal(text.code, 0, text.err);
  assert.match(text.out, /^nothing new on the board for 0\.05 min: start the watch again/m, 'what was printed once is not printed again');

  e.ok(['answer', 'Q2', 'gold', '--pick', '1', '--words', 'gold']);
  onRecord(e, [{ do: 'gate', gate: 'probes', commit: 'c'.repeat(40), state: 'red', red: ['P7'], runs: [] }]);
  ask(e, 'Which colour should the receipt use?');
  const next = await watch(e);
  assert.equal(next.code, 0, next.err);
  assert.match(next.out, /^new on the board: 1$/m, 'a gate that stays red is the same event');
  assert.match(next.out, /^1\. owner · .*Which colour should the receipt use\?/m);
  assert.match(next.out, /^then start the watch again   → minions watch$/m);
}));

test('the watch keeps reporting while the lead works: it ends before an agent host stops it, and a question that comes after that is still seen', withEnv({ git: false }, async (e) => {
  assert.ok(WATCH_MINUTES < 30, 'agent hosts stop a command left in the background after half an hour');
  e.ok(['init', 'g', '--words', 'go']);
  const quiet = await watch(e, '--for', '0.05');
  assert.equal(quiet.code, 0, quiet.err);
  assert.match(quiet.out, /^nothing new on the board for 0\.05 min: start the watch again, and it prints whatever came meanwhile   → minions watch --for 0\.05$/m);

  ask(e, 'Which colour should the invoice use?');
  const later = await watch(e, '--for', '0.05');
  assert.equal(later.code, 0, later.err);
  assert.match(later.out, /^new on the board: 1$/m);
  assert.match(later.out, /Which colour should the invoice use\?/);
}));

// every wait that the tool raises for the lead, and the words the list owes it
const WAITS = [
  /a question an agent asked the lead/, /work that stands still/, /a batch that used its tries/, /a doubt of a reviewer about a changed test/,
  /work beyond the order/, /something to look at, with a question to the owner/, /a setting or a runner that cannot start/, /a red check/,
  /the remote the board delivers to not answering/, /a push of the target that failed or was refused/,
  /a CI that does not answer/, /a red CI/, /a CI that cannot be followed/, /waiting for the owner/,
];
const VERDICT = /reaction|agreed|by default|acts on it|tells the owner|\bact\b|\btell\b/;

test('every lead of a board gets the same list of events, on a fresh board and on one with rules, and no line of the watch says whether to act or to tell', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const fresh = e.ok(['watch', 'events']);
  e.ok(['decide', 'when a check turns red, tell me', '--scope', 'all', '--words', 'w']);
  assert.equal(e.ok(['watch', 'events']), fresh);
  assert.equal(e.ok(['watch', 'events'], { env: { T3CODE_THREAD_ID: 'thread-other' } }), fresh);
  assert.doesNotMatch(fresh, VERDICT);

  const listed = WATCH_EVENTS.map(eventCovers).join('; ');
  for (const wait of WAITS) assert.match(listed, wait);
  const keys = (name) => Object.keys(WATCH_EVENTS.find((x) => x.name === name).waits);
  for (const kind of MATTERS) assert.ok(keys('decide').includes(kind), `decide covers ${kind}`);
  for (const kind of ENGINE_WAITS) assert.ok(keys('stuck').includes(kind), `stuck covers ${kind}`);

  ask(e, 'Which colour should the invoice use?');
  const got = await watch(e);
  assert.equal(got.code, 0, got.err);
  assert.doesNotMatch(got.out, VERDICT);
  assert.match(e.run(['watch', 'react', 'stuck', 'act', '--words', 'w']).err, /watch takes events or thread, got react/);
}));

test('the list names every way the delivery place or its CI reaches the lead, a refused or failed push among them', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const push = (repo, state) => ({ do: 'push', repo, remote: 'origin', branch: 'next', target: 'main', commit: 'a'.repeat(40), state });
  onRecord(e, [
    { do: 'remote.down', remote: 'origin', said: 'could not resolve host' },
    push(null, 'refused'),
    push('site', 'failed'),
    { do: 'push.held', commit: 'a'.repeat(40), said: 'gh: timeout' },
    { do: 'ci', commit: 'b'.repeat(40), branch: 'next', state: 'red' },
    { do: 'ci', repo: 'site', commit: 'b'.repeat(40), branch: 'next', state: 'blind', said: 'gh is missing' },
  ]);
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  const raised = new Set(watchEvents(ctx).filter((x) => x.event === 'delivery').map((x) => x.key.split(':')[1]));
  const { waits } = WATCH_EVENTS.find((x) => x.name === 'delivery');
  assert.deepEqual([...raised].sort(), Object.keys(waits).sort());
  assert.match(e.ok(['watch', 'events']), /^- delivery · .*a push of the target that failed or was refused/m);
}));

test('`watch events` prints each event of the watch with what it covers', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const text = e.ok(['watch', 'events']).split('\n').filter((line) => line.startsWith('- '));
  assert.deepEqual(text, WATCH_EVENTS.map((x) => `- ${x.name} · ${eventCovers(x)}`));
  assert.deepEqual(WATCH_EVENTS.map((x) => x.name), ['owner', 'stuck', 'red', 'delivery', 'decide']);
  assert.deepEqual(e.json(['watch', 'events']).events, WATCH_EVENTS.map((x) => ({ event: x.name, what: eventCovers(x) })));
}));

test('on a fresh board no event of the watch says act or tell', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (const row of e.json(['watch', 'events']).events) assert.deepEqual(Object.keys(row), ['event', 'what']);
  assert.doesNotMatch(e.ok(['watch', 'events']), VERDICT);
}));
