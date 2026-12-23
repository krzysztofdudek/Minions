import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, track, until, withEnv, script, git, commitFile, wtOf } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { WATCH_EVENTS, WATCH_MINUTES, eventCovers, watchEvents } from '../../lib/watch.mjs';
import { MATTERS } from '../../lib/matters.mjs';
import { ENGINE_WAITS } from '../../lib/holds.mjs';

function ask(e, text) {
  e.ok(['ask', '--scope', 'once', text, '--context', 'The invoice page is plain grey today.',
    '--option', 'gold => the page matches the logo', '--option', 'bone => the page is easy to print',
    '--recommend', '1', '--because', 'customers know the colour from the logo', '--nothing-waits']);
}

// The in-process helper refuses a command that keeps running, so the watch runs as a process of its own.
const watchFile = (e) => path.join(e.dir, '.minions', 'local', 'watch.json');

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

// a board whose engine takes no card, so that a round only pushes the target and reads the CI, which this command answers from a file
function delivering(e) {
  const bare = path.join(e.base, 'remote.git');
  git(e.base, 'init', '-q', '--bare', bare);
  git(e.dir, 'remote', 'add', 'origin', bare);
  e.board('g');
  const answer = path.join(e.base, 'ci.json');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', script(e, 'ci.mjs', `import fs from 'node:fs';
const said = fs.readFileSync(${JSON.stringify(answer)}, 'utf8');
if (said === 'gh: timeout') {
  process.stderr.write(said);
  process.exit(1);
}
process.stdout.write(said);
`), '--words', 'go']);
  e.ok(['set', 'runner.worker.cmd', script(e, 'worker.mjs', ''), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const commit = (message) => git(e.dir, 'commit', '--allow-empty', '-q', '-m', message);
  const answers = (said) => fs.writeFileSync(answer, typeof said === 'string' ? said : JSON.stringify(said));
  return {
    bare,
    commit,
    answers,
    red() {
      answers({ state: 'not answering', ended: false });
      commit('a red commit');
      e.round();
      answers({ state: 'red', failed: [{ name: 'CI', jobs: ['test (ubuntu)'], tests: ['the sum'] }] });
      e.round();
    },
    remoteDown(card) {
      git(e.dir, 'remote', 'set-url', 'origin', path.join(e.base, 'gone.git'));
      e.ok(['set', 'deliver', 'pr', '--words', 'by pull request']);
      e.run(['dispatch', String(card)]);
      e.ok(['set', 'deliver', 'local', '--words', 'land it here']);
      git(e.dir, 'remote', 'set-url', 'origin', bare);
    },
  };
}

test('one watch shows every lead the same events: a question for the owner, a stuck agent, a red check, and the delivery place or its CI failing', withEnv({}, async (e) => {
  const place = delivering(e);
  const total = e.card('invoice total', '[see] ok', ['--words', 'w']);
  const exported = e.card('export to the client board', '[see] ok', ['--words', 'w']);
  e.ok(['dispatch', String(total), '--here']);
  e.ok(['report', 'B1', '-'], { input: JSON.stringify({ cards: { [total]: { state: 'stuck', note: 'Which tax rate applies to the bundle price?' } } }) });
  ask(e, 'Which colour should the invoice use?');
  place.red();
  const land = (title) => {
    const no = e.card(title, '[see] ok', ['--words', 'w']);
    const wt = wtOf(e.ok(['dispatch', String(no)]));
    commitFile(wt, `${no}.txt`, 'x\n', `${no}: ${title}`);
    e.ok(['report', wt.match(/B\d+$/)?.[0] ?? e.json(['list', 'batches']).batches.at(-1).label, '--done', 'all'], { cwd: wt });
  };
  land('footer');
  e.ok(['set', 'checks.full.cmd', script(e, 'full.mjs', 'process.exit(1);\n'), '--words', 'go']);
  e.ok(['set', 'checks.full.when', '1', '--words', 'go']);
  e.round();
  place.remoteDown(exported);

  const got = await watch(e, '--json');
  assert.equal(got.code, 0, got.err);
  const seen = JSON.parse(got.out);
  assert.equal(seen.replaced, false);
  assert.equal(seen.ended, false);
  const of = (event) => seen.new.filter((x) => x.event === event);
  assert.match(of('owner').map((x) => x.line).join('\n'), /Which colour should the invoice use\?/);
  assert.match(of('decide').map((x) => x.line).join('\n'), new RegExp(`stuck · Q1 to the lead, from worker \\S+ of B1 stopped on card ${total}: "Which tax rate applies`));
  assert.deepEqual(of('stuck').filter((x) => new RegExp(`card ${total}\\b`).test(x.line)), [], 'the stop reaches the lead once, as decide');
  assert.match(of('red').map((x) => x.line).join('\n'), /the check full is red on .+ at [0-9a-f]{7}.*: full/);
  const delivery = of('delivery').map((x) => x.line).join('\n');
  assert.match(delivery, /the remote origin does not answer since .+: .*gone\.git/);
  assert.match(delivery, /the CI is red on next at [0-9a-f]{7}/);

  const text = await watch(e, '--for', '0.05');
  assert.equal(text.code, 0, text.err);
  assert.match(text.out, /^nothing new on the board for 0\.05 min: start the watch again/m, 'what was printed once is not printed again');

  e.ok(['answer', 'Q2', 'gold', '--pick', '1', '--words', 'gold']);
  place.answers({ state: 'passed' });
  land('header');
  e.round();
  ask(e, 'Which colour should the receipt use?');
  const next = await watch(e);
  assert.equal(next.code, 0, next.err);
  assert.match(next.out, /^new on the board: 2$/m, 'a gate that stays red is the same event');
  assert.match(next.out, /^1\. owner · .*Which colour should the receipt use\?/m);
  assert.match(next.out, /^2\. answer · Q2 "Which colour should the invoice use\?" answered by the owner/m);
  assert.match(next.out, /^then start the watch again   → minions watch$/m);
}));

test('the watch keeps reporting while the lead works: it ends before an agent host stops it, and a question that comes after that is still seen', withEnv({ git: false }, async (e) => {
  assert.ok(WATCH_MINUTES < 30, 'agent hosts stop a command left in the background after half an hour');
  e.board('g');
  const quiet = await watch(e, '--for', '0.05');
  assert.equal(quiet.code, 0, quiet.err);
  assert.match(quiet.out, /^nothing new on the board for 0\.05 min: start the watch again, and it prints whatever came meanwhile   → minions watch --for 0\.05$/m);

  ask(e, 'Which colour should the invoice use?');
  const later = await watch(e, '--for', '0.05');
  assert.equal(later.code, 0, later.err);
  assert.match(later.out, /^new on the board: 1$/m);
  assert.match(later.out, /Which colour should the invoice use\?/);
}));

test('a watch keeps waiting while nothing is new, prints what comes within a short while of each other together, and a newer watch on the machine replaces an older one', withEnv({ git: false }, async (e) => {
  e.board('g');
  ask(e, 'Which colour should the invoice use?');
  await watch(e);
  const token = () => JSON.parse(fs.readFileSync(watchFile(e), 'utf8')).waiter;
  const before = token();
  const older = watch(e);
  await until('the older watch took the record over', () => token() !== before);
  const first = token();
  const newer = watch(e);
  await until('the newer watch took the record over', () => token() !== first);
  const replaced = await older;
  assert.equal(replaced.code, 0, replaced.err);
  assert.match(replaced.out, /^replaced by a newer watch on this machine/m);
  ask(e, 'Which colour should the receipt use?');
  ask(e, 'Which colour should the table use?');
  const got = await newer;
  assert.equal(got.code, 0, got.err);
  assert.match(got.out, /^new on the board: 2$/m);
  assert.match(got.out, /receipt/);
  assert.match(got.out, /table/);
  assert.doesNotMatch(got.out, /invoice use/);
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
  e.board('g');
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
  assert.match(e.run(['watch', 'react', 'stuck', 'act']).err, /watch takes events or thread, got react/);
}));

test('the list names every way the delivery place or its CI reaches the lead, a refused or failed push among them', withEnv({}, async (e) => {
  const place = delivering(e);
  const card = e.card('invoice total', '[see] ok', ['--words', 'w']);
  const raised = new Set();
  const look = () => {
    const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
    ctx.root = e.dir;
    for (const x of watchEvents(ctx)) if (x.event === 'delivery') raised.add(x.key.split(':')[1]);
  };
  place.red();
  look();
  place.answers({ state: 'not answering', ended: false });
  place.commit('a run that goes');
  e.round();
  place.answers('gh: timeout');
  place.commit('waits for the CI');
  e.round();
  place.commit('waits behind the run nobody can read');
  e.round();
  look();
  place.answers({ state: 'passed' });
  const other = path.join(e.base, 'other');
  git(e.base, 'clone', '-q', '-b', 'next', place.bare, other);
  git(other, 'commit', '--allow-empty', '-q', '-m', 'from another machine');
  git(other, 'push', '-q', 'origin', 'next');
  place.commit('refused by the remote');
  e.round();
  look();
  place.remoteDown(card);
  look();
  const { waits } = WATCH_EVENTS.find((x) => x.name === 'delivery');
  assert.deepEqual([...raised].sort(), Object.keys(waits).sort());
  assert.match(e.ok(['watch', 'events']), /^- delivery · .*a push of the target that failed or was refused/m);
}));

test('`watch events` prints each event of the watch with what it covers', withEnv({ git: false }, async (e) => {
  e.board('g');
  const text = e.ok(['watch', 'events']).split('\n').filter((line) => line.startsWith('- '));
  assert.deepEqual(text, WATCH_EVENTS.map((x) => `- ${x.name} · ${eventCovers(x)}`));
  assert.deepEqual(WATCH_EVENTS.map((x) => x.name), ['owner', 'answer', 'stuck', 'red', 'delivery', 'decide']);
  assert.deepEqual(e.json(['watch', 'events']).events, WATCH_EVENTS.map((x) => ({ event: x.name, what: eventCovers(x) })));
}));

test('on a fresh board no event of the watch says act or tell', withEnv({ git: false }, async (e) => {
  e.board('g');
  for (const row of e.json(['watch', 'events']).events) assert.deepEqual(Object.keys(row), ['event', 'what']);
  assert.doesNotMatch(e.ok(['watch', 'events']), VERDICT);
}));
