import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, wtOf, SCRIPT } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { leadMatters, MATTERS } from '../lib/matters.mjs';
import { makeLeadSender, LEAD_SEND } from '../lib/leadthread.mjs';
import { COMMANDS } from '../lib/commands.mjs';
import { landLock } from '../lib/batches.mjs';
import { watchEvents } from '../lib/watch.mjs';

const SCRIPTS = path.resolve(path.dirname(SCRIPT));
const REPO = path.resolve(SCRIPTS, '..', '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

const kinds = (e) => [...new Set(leadMatters(libCtx(e)).map((m) => m.kind))].sort();

test('the engine has no lead call of any kind: a round that meets every matter opens none and raises no lead, no plan holds one, and the call kinds, their briefs, their command, their runner and the lead agent definition are gone from the tool and its texts', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'use the script']);
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  e.ok(['set', 'stale', '0', '--words', 'at once']);
  e.ok(['add', '--tag', 'feature:work', 'pick a db', '--c', '[see] it has one', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'postgres or sqlite?' } } }) });
  e.ok(['add', '--tag', 'feature:work', 'the new screen', '--c', '[owner] it looks right', '--done', '--words', 'w']);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  e.ok(['consider', '3', '--note', 'worth a look']);
  e.ok(['add', '--tag', 'feature:work', 'behind the vpn', '--c', '[see] ok', '--needs', 'vpn', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'handed out', '--c', '[see] ok', '--area', 'b', '--words', 'w']);
  e.ok(['dispatch', '5', '--carrier', 't3-thread-7']);
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.deepEqual(kinds(e), ['considering', 'escalated', 'stuck', 'tick', 'wait'], 'what a call was raised for waits on the board');
  for (let i = 0; i < 3; i++) e.ok(['_engine', '--once']);
  const events = e.events();
  assert.deepEqual(events.filter((x) => x.do === 'lead.open'), [], 'no lead call is opened');
  assert.deepEqual(events.filter((x) => x.do === 'agent.start' && x.role !== 'worker' && x.role !== 'reviewer'), [], 'no lead is raised');
  assert.deepEqual(e.json(['board']).next.filter((x) => x.kind === 'lead'), [], 'no plan holds a lead call');
  assert.deepEqual(kinds(e), ['considering', 'escalated', 'stuck', 'tick', 'wait'], 'each still waits for the lead');

  assert.equal(COMMANDS.lead, undefined, 'no command closes a lead call');
  assert.match(e.run(['brief', 'L1']).err, /L1 is not a batch or review/);
  assert.match(e.run(['set', 'runner.lead.cmd', 'node -e 0 {prompt}', '--words', 'w']).err, /runner\.lead\.cmd is not a setting any more/);
  assert.match(e.run(['runner', 'test', 'lead']).err, /runner test takes worker or reviewer/);
  for (const f of ['agents/lead.md', 'com.github.copilot/agents/lead.agent.md']) assert.equal(fs.existsSync(path.join(REPO, f)), false, `${f} is gone`);
  const lib = fs.readdirSync(path.join(SCRIPTS, 'lib')).map((f) => fs.readFileSync(path.join(SCRIPTS, 'lib', f), 'utf8')).join('\n');
  assert.doesNotMatch(lib, /do: 'lead\.open', (?:no|situation)/, 'nothing writes a lead call');
  assert.doesNotMatch(lib, /function leadBrief|# Lead brief/, 'there is no lead brief');
  assert.equal(fs.existsSync(path.join(SCRIPTS, 'lib', 'calls.mjs')), false);
  const texts = [read('skills/minions/SKILL.md'), ...fs.readdirSync(path.join(REPO, 'skills/minions/references')).map((f) => read(`skills/minions/references/${f}`)), read('README.md'), read('docs/guide.md')].join('\n');
  assert.doesNotMatch(texts, /brief L<n>|minions lead L|lead L<n>|\*\*Lead call\.\*\*|raises a lead agent|calls a lead agent/, 'the skill, its parts, the README and the guide describe no lead call');
}));

test("init records the T3 thread of the session that runs it as the board's lead thread, and a board with none set shows setting it as the first move of next and on its page", withEnv({}, (e) => {
  const out = e.ok(['init', 'g', '--words', 'go'], { env: { T3CODE_THREAD_ID: 'thread-of-the-console' } });
  assert.match(out, /^lead thread: thread-of-the-console, the T3 thread of this session, which leads the board/m);
  assert.equal(e.json(['watch', 'thread']).thread, 'thread-of-the-console');
  assert.equal(e.json(['board']).board.leadThread, 'thread-of-the-console');
  assert.deepEqual(e.json(['next']).moves.filter((m) => /lead thread/.test(m.text)), []);

  // a board with none set: one started outside T3, or an older record
  e.ok(['watch', 'thread', '--off']);
  const [first] = e.json(['next']).moves;
  assert.deepEqual([first.text, first.cmd], ["this board has no lead thread, so the watch's events reach no session: set the T3 thread of the session that leads the board", 'minions watch thread here']);
  assert.match(e.ok(['next']), /^moves:\n1\. this board has no lead thread[^\n]*→ minions watch thread here$/m);
  assert.equal(e.run(['next', '--check']).code, 3, 'setting the thread is no work of the board that a loop waits on');
  assert.equal(e.json(['board']).board.leadThread, null);
  const page = read('skills/minions/scripts/page/index.html');
  assert.match(page, /return bsec\('The engine', null, leadThreadHtml\(b\) \+ '<div class="wl-eng"/, 'the page puts it first in The engine');
  assert.match(page, /if \(b\.leadThread !== null\) return '';/);
  assert.match(page, /This board has no lead thread, so what waits for the lead reaches no session\. First set the T3 thread of the session that leads it: <code>' \+ esc\('minions watch thread here'\)/);
  e.ok(['watch', 'thread', 'here'], { env: { T3CODE_THREAD_ID: 'thread-again' } });
  assert.equal(e.json(['board']).board.leadThread, 'thread-again');
}));

test("each matter that opened a lead call is sent once to the lead's thread as the watch event decide, naming what to decide and the command for it, and that command settles it from the lead's session", withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`], { env: { T3CODE_THREAD_ID: 'thread-lead' } });
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  e.ok(['set', 'stale', '0', '--words', 'at once']);
  e.ok(['add', 'pick a db', '--c', '[see] it has one', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'postgres or sqlite?' } } }) });
  e.ok(['add', 'the new screen', '--c', '[owner] it looks right', '--done', '--words', 'w']);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  e.ok(['consider', '3', '--note', 'worth a look']);
  e.ok(['add', 'behind the vpn', '--c', '[see] ok', '--needs', 'vpn', '--words', 'w']);
  e.ok(['add', 'handed out', '--c', '[see] ok', '--area', 'b', '--words', 'w']);
  e.ok(['dispatch', '5', '--carrier', 't3-thread-7']);
  e.ok(['add', 'login', '--c', 'works', '--class', 'critical', '--area', 'c', '--words', 'w']);
  const lwt = wtOf(e.ok(['dispatch', '6']));
  commitFile(lwt, 'login.txt', 'login\n', '6: login');
  e.ok(['report', 'B3', '--done', 'all'], { cwd: lwt });
  const rv = e.ok(['review', 'B3']);
  inbox(e, 'V1', { findings: [], drift: [{ question: 'A page changed: keep it?', context: 'The work needs this settled.', options: ['leave it => it stays as it is', 'undo it => it goes back'], recommend: 1, because: 'nothing broke', nothing_waits: true }] });
  e.ok(['verdict', 'V1', '--code', codeOf(rv)]);
  assert.deepEqual(kinds(e), ['considering', 'drift', 'escalated', 'stuck', 'tick', 'wait'].sort());
  assert.ok(MATTERS.every((k) => ['stuck', 'escalated', 'stalled', 'tick', 'considering', 'markers', 'refs', 'away', 'wait', 'drift', 'doubt'].includes(k)) && MATTERS.length === 11, 'the kinds of matter are the situations calls were raised for');

  const sends = [];
  let at = 0;
  const sender = makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sends.push({ thread, message }), { ok: true, said: '' }), now: () => at });
  await sender.pass([e.dir]);
  const decide = sends.filter((x) => /from the board's watch: decide\n/.test(x.message));
  assert.ok(decide.every((x) => x.thread === 'thread-lead'));
  const sent = (kind) => decide.filter((x) => new RegExp(`\\n${kind} · `).test(x.message));
  for (const kind of ['stuck', 'escalated', 'tick', 'considering', 'wait', 'drift']) assert.equal(sent(kind).length, 1, `${kind} is sent once`);
  for (const x of decide) assert.match(x.message, / {3}→ minions \S+/, 'each names the command that settles it');
  assert.match(sent('stuck')[0].message, /\nstuck · Q1 to the lead, from worker w1 of B1 stopped on card 1: "postgres or sqlite\?" {3}→ minions answer Q1 "<your answer>"\n/);
  assert.match(sent('escalated')[0].message, /\nescalated · B2 \(cards 5\) gets no worker until you decide: it was handed out by hand to t3-thread-7.* {3}→ minions takeover B2 --why "…" {3}or {3}minions cancel B2 --why "…"\n/);
  assert.match(sent('drift')[0].message, /\ndrift · V1 saw work that went beyond what was asked \(V1 drift 1\): "A page changed: keep it\?" {3}→ minions drift V1 1 --left\|--card <n> --note/);
  at += LEAD_SEND.idleLookMs + 1000;
  await sender.pass([e.dir]);
  assert.equal(sends.filter((x) => /from the board's watch: decide\n/.test(x.message)).length, decide.length, 'nothing is sent twice');

  // each is settled from the lead's session with the command it named
  const before = leadMatters(libCtx(e)).filter((m) => m.kind !== 'wait').map((m) => m.key);
  e.ok(['answer', 'Q1', 'use sqlite']);
  e.ok(['cancel', 'B2', '--why', 'its carrier stopped']);
  e.ok(['drift', 'V1', '1', '--left', '--note', 'nobody sees it']);
  e.ok(['consider', '3', '--back']);
  e.ok(['reach', 'vpn']);
  e.ok(['ask', 'Does the new screen look right on your phone?', '--context', 'The screen changed.', '--option', 'yes => the card is done', '--option', 'no => it goes back', '--act', '1 tick 2', '--recommend', '1', '--because', 'only you can see it', '--nothing-waits', '--card', '2']);
  assert.deepEqual(leadMatters(libCtx(e)).filter((m) => before.includes(m.key)).map((m) => m.line), [], 'every matter the lead settled leaves');
  assert.deepEqual(e.events().filter((x) => x.do === 'lead.open'), []);
}));

test("one stop of a worker with a question to the lead reaches the lead's thread as one message: the decide that names its answer, and no stuck event besides", withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go'], { env: { T3CODE_THREAD_ID: 'thread-lead' } });
  e.ok(['add', 'pick a db', '--c', '[see] it has one', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'postgres or sqlite?' } } }) });
  const sends = [];
  const sender = makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sends.push(message), { ok: true, said: '' }), now: () => 0 });
  await sender.pass([e.dir]);
  const aboutStop = sends.filter((m) => /postgres or sqlite\?|reported it stuck/.test(m));
  assert.equal(aboutStop.length, 1, aboutStop.join('\n---\n'));
  assert.match(aboutStop[0], /\nstuck · Q1 to the lead, from worker w1 of B1 stopped on card 1: "postgres or sqlite\?" {3}→ minions answer Q1 "<your answer>"\n/);
  e.ok(['answer', 'Q1', 'use sqlite']);
  await sender.pass([e.dir]);
  assert.equal(sends.filter((m) => /reported it stuck/.test(m)).length, 0, 'the stop is not sent as stuck once its question is answered');
}));

test('a reported batch is no wait for the lead while a landing runs in its repository, its merge or its check, and is one again once that landing ends', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  e.ok(['add', 'card 1', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'see a.txt'], { cwd: wt });
  const unlanded = () => watchEvents(libCtx(e)).filter((x) => x.event === 'decide' && /B1 reported and not landed/.test(x.line));
  assert.equal(unlanded().length, 1, 'with no landing running, the batch waits for the lead');
  const release = landLock(null, e.dir, { waitMs: 0 });
  try {
    assert.deepEqual(unlanded(), [], 'a landing runs: the lead is not told to land the batch');
    assert.doesNotMatch(e.ok(['health']), /B1 reported and not landed/);
  } finally {
    release();
  }
  assert.equal(unlanded().length, 1, 'once the landing ends, the batch waits for the lead again');
}));
