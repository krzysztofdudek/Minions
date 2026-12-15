import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { SCRIPT, track, withEnv } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { WATCH_MINUTES } from '../lib/watch.mjs';

const DEFAULT_LINE = { owner: 'the lead tells the owner', stuck: 'the lead acts on it alone', red: 'the lead acts on it alone', board: 'the lead acts on it alone', delivery: 'the lead acts on it alone' };
const UNAGREED = (event) => `no reaction agreed with the owner yet: by default ${DEFAULT_LINE[event]}`;

function ask(e, text) {
  e.ok(['ask', text, '--context', 'The invoice page is plain grey today.',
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

// What the engine records from the remote, the CI, the gates and another board's results is written to the record here, as the engine writes it.
function onRecord(e, events) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  ctx.append(events);
}

const idOf = (e, no) => e.events().find((x) => x.do === 'card.add' && x.no === no).id;

test('one watch shows every lead the same events: a question for the owner, a stuck agent, a red check, a report from another board, and the delivery place or its CI failing', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoice total', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'export to the client board', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '1', '--here']);
  e.ok(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'Which tax rate applies to the bundle price?' } } }) });
  ask(e, 'Which colour should the invoice use?');
  onRecord(e, [
    { do: 'gate', gate: 'probes', commit: 'a'.repeat(40), state: 'red', red: ['P7'], runs: [] },
    { do: 'card.said', card: idOf(e, 2), board: 'client', name: 'the client board', state: 'done', note: 'exported and checked there', digest: 'x', at_n: 1, done_when: [] },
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
  assert.match(of('board').map((x) => x.line).join('\n'), /card 2 \(export to the client board\): the board the client board reports it done: exported and checked there/);
  const delivery = of('delivery').map((x) => x.line).join('\n');
  assert.match(delivery, /the remote origin does not answer since .+: could not resolve host/);
  assert.match(delivery, /the CI is red on next at bbbbbbb: test \(ubuntu\) failed/);
  assert.ok(seen.new.every((x) => x.reaction === (x.event === 'owner' ? 'tell' : 'act') && x.decision === null), 'nothing is agreed yet, so each event keeps its default reaction');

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
  assert.ok(next.out.includes(`   ${UNAGREED('owner')}`), next.out);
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

test('the owner agrees per board what the lead does with each event, and each agreed reaction stands in the board\'s decisions with his words', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const before = e.ok(['watch', 'events']);
  for (const event of Object.keys(DEFAULT_LINE)) assert.match(before, new RegExp(`^- ${event} · .+ · ${UNAGREED(event)}$`, 'm'));

  const unsaid = e.run(['watch', 'react', 'stuck', 'act']);
  assert.equal(unsaid.code, 1, unsaid.all);
  assert.match(unsaid.err, /is the owner's: it needs his exact words/);
  assert.match(e.run(['watch', 'react', 'weather', 'act', '--words', 'w']).err, /weather is no event of the watch: owner, stuck, red, board, delivery, decide; nothing is recorded/);
  assert.match(e.run(['watch', 'react', 'stuck', 'maybe', '--words', 'w']).err, /say what the lead does with it: act \(it acts alone\) or tell \(it tells the owner\)/);

  assert.match(e.ok(['watch', 'react', 'stuck', 'act', '--words', 'niech sam to ogarnia']), /^D1 recorded: When the board's watch sees work that stands still.*, the lead acts on it alone\.$/m);
  assert.match(e.ok(['watch', 'react', 'red', 'tell', '--words', 'czerwone mów mi']), /^D2 recorded: When the board's watch sees a check on the target that turned red, the lead tells the owner\.$/m);
  assert.match(e.ok(['watch', 'react', 'stuck', 'tell', '--words', 'jednak mów mi']), /^D3 recorded: .*the lead tells the owner\. · replaces D1$/m);
  assert.match(e.ok(['watch', 'react', 'stuck', 'tell', '--words', 'mów mi']), /^D3 already holds it: .*nothing is recorded$/m);

  const decisions = e.ok(['list', 'decisions']);
  assert.match(decisions, /^D2 \(owner: "czerwone mów mi"\): When the board's watch sees a check on the target that turned red, the lead tells the owner\./m);
  assert.match(decisions, /^D3 \(owner: "jednak mów mi"\): When the board's watch sees work that stands still/m);
  const rows = e.json(['watch', 'events']).events;
  assert.deepEqual(rows.map((r) => [r.event, r.reaction, r.decision]), [['owner', 'tell', null], ['stuck', 'tell', 'D3'], ['red', 'tell', 'D2'], ['board', 'act', null], ['delivery', 'act', null], ['decide', 'act', null]]);

  e.ok(['watch', 'react', 'owner', 'act', '--words', 'pytania rozstrzygaj sam']);
  ask(e, 'Which colour should the invoice use?');
  const got = await watch(e);
  assert.equal(got.code, 0, got.err);
  assert.match(got.out, /^   agreed with the owner \(D4\): the lead acts on it alone$/m);
}));

test('On a fresh board a stuck, red, board and delivery event says act, an owner event says tell.', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const rows = e.json(['watch', 'events']).events;
  assert.deepEqual(rows.map((r) => [r.event, r.reaction, r.decision]), [['owner', 'tell', null], ['stuck', 'act', null], ['red', 'act', null], ['board', 'act', null], ['delivery', 'act', null], ['decide', 'act', null]]);
  const text = e.ok(['watch', 'events']);
  for (const event of Object.keys(DEFAULT_LINE)) assert.match(text, new RegExp(`^- ${event} · .+ · ${UNAGREED(event)}$`, 'm'));
}));
