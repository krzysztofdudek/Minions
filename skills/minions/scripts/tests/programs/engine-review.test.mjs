import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, TOOL, inlineScript } from '../board.mjs';
import { NEWS_WAIT } from '../../lib/news.mjs';
import { HEAD, APPROVE, SEEN, runner, tick, settle, coming } from '../engine-kit.mjs';
import { setup, card, agents, CARDS } from '../engine-tree-kit.mjs';

// a worker that says, each time, how its work meets the card's criteria as they read now
const MEETS = `${HEAD}${CARDS}const f = 'work-' + label + '.txt';
fs.writeFileSync(fs.existsSync(f) ? 'fixed-' + label + '.txt' : f, 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ cards: { [cards()[0]]: { state: 'done', note: 'see ' + f, criteria: 'it is safe, and the fix is in' } } }));
m('report', label);
`;

// the reviewer whose confirmed finding sends the batch back, filed against the card of its batch
const FIXED = inlineScript("import fs from 'node:fs';\nprocess.exit(fs.readdirSync('.').some((f) => f.startsWith('fixed-')) ? 0 : 1);\n");
const REVIEWER = `${HEAD}${CARDS}const root = process.env.MINIONS_ROOT;
const [no] = cards();
fs.writeFileSync(path.join(root, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [{ breaks: { card: no, quote: 'it is safe' }, plain: 'The owner would lose time.', title: 'the fix is missing', why: 'users hit it', blocks: true, probe: ${JSON.stringify(FIXED)}, about: no }], covered: 'all' }));
m('verdict', label);
`;

test('engine: a critical batch gets a reviewer; after a confirmed finding a worker that keeps no thread is not replaced until something new comes; an edit of the criteria of its card brings a new worker whose fix lands', withEnv({}, async (e) => {
  setup(e, { worker: MEETS });
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'reviewer.mjs', REVIEWER), '--words', 'use the script']);
  const c1 = card(e, 'secure it', '[see] it is safe', ['--class', 'critical', '--area', 'auth']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  const t2 = tick(e);
  assert.match(t2, /V1 opened on B1/);
  assert.match(t2, /A2 reviewer r1 started on V1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.doesNotMatch(tick(e), /(?<![\w-])A3(?!\w)/);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'B1'), [['worker', 'B1', NEWS_WAIT]]);
  const leaf = e.thing(c1).links.from[0];
  e.ok(['edit', String(leaf), '--add-c', '[see] the fix is in', '--with', String(c1), '--words', 'do it']);
  e.ok(['edit', String(c1), '--under', `${leaf}.1`, '--under', `${leaf}.2`, '--words', 'do it']);
  assert.match(tick(e), /A3 worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(e.thing(c1).column, 'done');
  assert.deepEqual(agents(e).map((a) => a.role), ['worker', 'reviewer', 'worker']);
  assert.ok(agents(e).every((a) => a.state === 'done'));
}));

test('engine: a reviewer in the engine\'s own session gets its code only in the environment; the prompt carries neither --code nor --root', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'seen.mjs', SEEN), '--words', 'use the script']);
  assert.doesNotMatch(e.ok(['runner']), /session/);
  const c1 = card(e, 'secure it', '[see] it is safe', ['--class', 'critical', '--area', 'auth']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A2 reviewer r1 started on V1/);
  await settle(e);
  const seen = JSON.parse(fs.readFileSync(path.join(e.dir, '..', 'seen-V1.json'), 'utf8'));
  assert.equal(seen.prompt, `You are a Minions reviewer. Run: ${TOOL} brief V1. Do what it prints. End with the one line the tool gives you.`);
  assert.doesNotMatch(seen.prompt, /--code|--root/);
  assert.equal(seen.env, true);
  tick(e);
  assert.equal(e.json(['show', 'V1']).verdict.verdict, 'approve');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: debt over the threshold gets a debt review', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
  const c1 = card(e, 'page', '[see] reads well', ['--area', 'ui']);
  tick(e);
  await settle(e);
  assert.equal(e.thing(c1).column, 'checking');
  const t2 = tick(e);
  assert.match(t2, /V1 opened on the debt/);
  assert.match(t2, /A2 reviewer r1 started on V1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'V1']).verdict.verdict, 'findings');
  assert.equal(e.thing(c1).column, 'done');
  assert.match(e.ok(['health']), /debt: 0 cards/);
}));

test('engine: with nothing else to do on a drained board, a debt under the threshold opens no debt review by itself: it waits for the release', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  const c1 = card(e, 'page', '[see] reads well', ['--area', 'ui']);
  const c2 = card(e, 'later', '[see] ok', ['--area', 'other']);
  e.ok(['set', 'wip', '1']);
  tick(e);
  await settle(e);
  assert.equal(e.thing(c1).column, 'checking');
  assert.doesNotMatch(tick(e), /opened on the debt/);
  await settle(e);
  assert.equal(e.thing(c2).column, 'checking');
  assert.doesNotMatch(tick(e), /opened on the debt/);
  await settle(e);
  tick(e);
  assert.equal(e.thing(c1).column, 'checking');
  assert.equal(e.thing(c2).column, 'checking');
}));
