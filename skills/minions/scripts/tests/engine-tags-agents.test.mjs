import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, codeOf, wtOf, commitFile } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';

const PLAIN = 'The owner would lose time.';

function boardOf(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return { ctx, b: ctx.board() };
}

const titled = (b, title) => [...b.cards.values()].find((c) => c.title === title);

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function probeFile(e, rel, code) {
  const f = path.join(e.dir, '.minions', 'probes', ...rel.split('/'));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, code);
  return `node {probes}/${rel}`;
}

test('the engine tags a card carries from another are the ones the list reaches: a listed tag and the tags under it, and none of a closed branch', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'epic:studio', '--title', 'Studio', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'epic:studio', '--words', 'the studio epic is on']);
  e.ok(['tag', 'feature:x', '--parent', 'epic:studio', '--words', 'w']);
  e.ok(['add', 'in the epic', '--c', '[see] ok', '--tag', 'epic:studio', '--words', 'w']);
  e.ok(['add', 'under the feature', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  e.ok(['add', 'elsewhere', '--c', '[see] ok', '--tag', 'release:0.5.0', '--words', 'w']);
  const { b } = boardOf(e);
  assert.deepEqual(b.engineTagsOf([titled(b, 'in the epic')]), ['epic:studio']);
  assert.deepEqual(b.engineTagsOf([titled(b, 'under the feature')]), ['feature:x']);
  assert.deepEqual(b.engineTagsOf([titled(b, 'elsewhere')]), []);
  boardOf(e).ctx.append([{ do: 'tag', tag: 'epic:studio', state: 'closed' }]);
  const closed = boardOf(e).b;
  assert.deepEqual(closed.engineTagsOf([titled(closed, 'in the epic')]), []);
  assert.deepEqual(closed.engineTagsOf([titled(closed, 'under the feature')]), []);
}));

test("a blocker a debt review files about a card in the engine tags carries no engine tag: it waits on the list of findings and holds the release of that card's tag", withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('BROKEN') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'checkpoint.cards', '1', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'epic:studio', '--words', 'the studio epic is on']);
  e.ok(['add', 'one', '--c', '[see] reads well', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[see] reads well', '--area', 'b', '--tag', 'epic:studio', '--words', 'w']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt1, 'one.txt', '1\n', '1: one');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'two.txt', '2\n', '2: two');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  const d = e.ok(['review', '--debt']);
  const probe = probeFile(e, 'V1/no-two.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('two.txt') ? 1 : 0);\n");
  inbox(e, 'V1', { findings: [{ breaks: { card: 2, quote: 'reads well' }, plain: PLAIN, title: 'two.txt must not ship', why: 'leaks', blocks: true, probe, about: 2 }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const blocker = e.json(['list', 'findings']).findings.find((c) => c.tags.includes('blocker'));
  assert.deepEqual(blocker.tags, ['blocker']);
  assert.equal(blocker.column, 'ideas');
  assert.match(e.run(['gate', '--tag', 'epic:studio']).all, new RegExp(`held in ideas: ${blocker.no} \\(blocker of V1\\)`));
}));

test("a card a worker files as found from a batch carries no engine tag of the batch's cards: it is a finding", withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'epic:studio', '--words', 'the studio epic is on']);
  e.ok(['add', 'the studio work', '--c', '[see] ok', '--tag', 'epic:studio', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'work.txt' } }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: PLAIN, title: 'a follow-up of the studio work', why: 'it came up while the work ran' }] }) });
  const filed = e.json(['list', 'findings']).findings.find((c) => c.title === 'a follow-up of the studio work');
  assert.deepEqual(filed.tags, []);
}));

test("a card an agent adds from a card takes no engine tag of that card, and the lead's add takes only the tags it names", withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'epic:studio', '--words', 'the studio epic is on']);
  e.ok(['add', 'in the epic', '--c', '[see] ok', '--tag', 'epic:studio', '--words', 'w']);
  e.ok(['add', 'filed by a reviewer', '--c', '[see] ok', '--caused-by', '1', '--plain', PLAIN, '--by', 'V26']);
  e.ok(['add', 'filed by the lead', '--c', '[see] ok', '--caused-by', '1', '--plain', PLAIN, '--by', 'lead']);
  const cards = e.json(['list', 'cards']).cards;
  assert.deepEqual(cards.find((c) => c.title === 'filed by a reviewer').tags, []);
  assert.deepEqual(cards.find((c) => c.title === 'filed by the lead').tags, []);
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.title), ['filed by a reviewer']);
}));

test('a worker whose found card brings a tag the owner has not started is told to use a tag that exists or none, not to ask him or to report again with words it cannot give', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  const data = JSON.stringify({ cards: { 1: { state: 'done', proof: 'work.txt' } }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: PLAIN, title: 'seen on the way', why: 'it came up', tags: ['mine'] }] });
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: data });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /there is no tag mine, and a new tag is the console's: the session that leads the board starts it;/);
  assert.match(r.err, /do: use a tag that exists, or none, and report again: starting a new one is the lead's, and nothing of yours waits for it/);
  assert.doesNotMatch(r.err, /ask him|"stuck"/);
  assert.doesNotMatch(r.err, /report again with --words/);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
}));

test("an agent told that a card cannot go under a closed tag files it without that tag, and a closed release's tag is dropped from its finding", withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'in the release', '--c', '[see] ok', '--tag', 'release:0.2', '--tag', 'epic:studio', '--words', 'w']);
  e.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '2']);
  boardOf(e).ctx.append([{ do: 'tag', tag: 'release:0.2', state: 'closed' }, { do: 'tag', tag: 'epic:studio', state: 'closed' }]);
  const r = e.run(['add', 'd', '--c', '[see] ok', '--tag', 'epic:studio', '--plain', PLAIN, '--by', 'w1']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /the tag epic:studio is closed: a card cannot be filed into it/);
  assert.match(r.err, /file it without epic:studio: reopening it is the owner's, and nothing of yours waits for it/);
  assert.doesNotMatch(r.err, /ask him|if he does/);
  assert.match(e.ok(['add', 'e', '--c', '[see] ok', '--tag', 'release:0.2', '--plain', PLAIN, '--by', 'w1']), /is a finding/);
  assert.deepEqual(e.json(['list', 'findings']).findings.find((c) => c.title === 'e').tags, []);
}));
