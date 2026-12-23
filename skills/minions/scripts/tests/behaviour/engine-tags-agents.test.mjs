import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, codeOf, wtOf, commitFile, inlineScript } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';

const PLAIN = 'The owner would lose time.';

function boardOf(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return { ctx, b: ctx.board() };
}

const numbered = (b, no) => [...b.cards.values()].find((c) => c.no === no);

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

test('the engine tags a card carries from another are the ones the list reaches: a listed tag and the tags under it, and none of a closed branch', withEnv({}, (e) => {
  e.board('g');
  e.ok(['tag', 'epic:studio', '--title', 'Studio', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'epic:studio', '--words', 'the studio epic is on']);
  e.ok(['tag', 'feature:x', '--parent', 'epic:studio', '--words', 'w']);
  const inEpic = e.card('in the epic', '[see] ok', ['--tag', 'epic:studio', '--words', 'w']);
  const underFeature = e.card('under the feature', '[see] ok', ['--tag', 'feature:x', '--words', 'w']);
  const elsewhere = e.card('elsewhere', '[see] ok', ['--tag', 'release:0.5.0', '--words', 'w']);
  const { b } = boardOf(e);
  assert.deepEqual(b.engineTagsOf([numbered(b, inEpic)]), ['epic:studio']);
  assert.deepEqual(b.engineTagsOf([numbered(b, underFeature)]), ['feature:x']);
  assert.deepEqual(b.engineTagsOf([numbered(b, elsewhere)]), []);
  e.ok(['drop', `${inEpic},${underFeature}`, '--why', 'not needed']);
  e.ok(['tag', 'epic:studio', '--close', '--words', 'w']);
  const closed = boardOf(e).b;
  assert.deepEqual(closed.engineTagsOf([numbered(closed, inEpic)]), []);
  assert.deepEqual(closed.engineTagsOf([numbered(closed, underFeature)]), []);
}));

test("a blocker a debt review files about a card in the engine tags carries no engine tag: it waits on the list of findings and holds the release of that card's tag", withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('BROKEN') ? 1 : 0);\n");
  e.board('the goal', e.passing(chk));
  e.ok(['set', 'checkpoint.cards', '1', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'epic:studio', '--words', 'the studio epic is on']);
  const one = e.card('one', '[see] reads well', ['--area', 'a', '--words', 'w']);
  const two = e.card('two', '[see] reads well', ['--area', 'b', '--tag', 'epic:studio', '--words', 'w']);
  const wt1 = wtOf(e.ok(['dispatch', String(one)]));
  commitFile(wt1, 'one.txt', '1\n', '1: one');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  const wt2 = wtOf(e.ok(['dispatch', String(two)]));
  commitFile(wt2, 'two.txt', '2\n', '2: two');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  const d = e.ok(['review', '--debt']);
  const probe = inlineScript("import fs from 'node:fs';\nprocess.exit(fs.existsSync('two.txt') ? 1 : 0);\n");
  inbox(e, 'V1', { findings: [{ breaks: { card: two, quote: 'reads well' }, plain: PLAIN, title: 'two.txt must not ship', why: 'leaks', blocks: true, probe, about: two }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const blocker = e.json(['list', 'findings']).findings.find((c) => c.tags.includes('blocker'));
  assert.deepEqual(blocker.tags, ['blocker']);
  assert.equal(blocker.column, 'ideas');
  assert.match(e.run(['gate', '--tag', 'epic:studio']).all, new RegExp(`held in ideas: ${blocker.no} \\(blocker of V1\\)`));
}));

test("a card a worker files as found from a batch carries no engine tag of the batch's cards: it is a finding", withEnv({}, (e) => {
  e.board('g');
  e.ok(['set', 'engine.tags', 'epic:studio', '--words', 'the studio epic is on']);
  const work = e.card('the studio work', '[see] ok', ['--tag', 'epic:studio', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(work)]));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [work]: { state: 'done', proof: 'work.txt' } }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: PLAIN, title: 'a follow-up of the studio work', why: 'it came up while the work ran' }] }) });
  const filed = e.json(['list', 'findings']).findings.find((c) => c.title === 'a follow-up of the studio work');
  assert.deepEqual(filed.tags, []);
}));

test("a card an agent adds from a card takes no engine tag of that card, and the lead's add takes only the tags it names", withEnv({}, (e) => {
  e.board('g');
  e.ok(['set', 'engine.tags', 'epic:studio', '--words', 'the studio epic is on']);
  const inEpic = e.card('in the epic', '[see] ok', ['--tag', 'epic:studio', '--words', 'w']);
  const leaf = e.leaf('the other promise');
  const defect = (by, test) => Number(e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--test', test, '--caused-by', String(inEpic), '--by', by, '--again']).match(/^(\d+) /m)[1]);
  const byReviewer = defect('V26', 'the reviewer saw it');
  const byLead = defect('lead', 'the lead saw it');
  const cards = e.json(['list', 'cards']).cards;
  assert.deepEqual(cards.find((c) => c.no === byReviewer).tags, []);
  assert.deepEqual(cards.find((c) => c.no === byLead).tags, []);
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [byReviewer]);
}));

test('a worker whose found card brings a tag the owner has not started is told to use a tag that exists or none, not to ask him or to report again with words it cannot give', withEnv({}, (e) => {
  e.board('g');
  const a = e.card('a', '[see] ok', ['--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(a)]));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  const data = JSON.stringify({ cards: { [a]: { state: 'done', proof: 'work.txt' } }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: PLAIN, title: 'seen on the way', why: 'it came up', tags: ['mine'] }] });
  let r;
  assert.equal(e.wrote(() => {
    r = e.run(['report', 'B1', '-'], { cwd: wt, input: data });
  }), false);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /there is no tag mine, and a new tag is the console's: the session that leads the board starts it;/);
  assert.match(r.err, /do: use a tag that exists, or none, and report again: starting a new one is the lead's, and nothing of yours waits for it/);
  assert.doesNotMatch(r.err, /ask him|"stuck"/);
  assert.doesNotMatch(r.err, /report again with --words/);
}));

test("an agent told that a card cannot go under a closed tag files it without that tag, and a closed release's tag is dropped from its finding", withEnv({}, (e) => {
  e.board('g');
  const released = e.card('in the release', '[see] ok', ['--tag', 'release:0.2', '--tag', 'epic:studio', '--words', 'w']);
  const card = e.card('a card', '[see] ok', ['--words', 'w']);
  const leaf = e.leaf('the other promise');
  e.ok(['dispatch', String(card)]);
  e.ok(['drop', String(released), '--why', 'not needed']);
  e.ok(['tag', 'release:0.2', '--close', '--words', 'w']);
  e.ok(['tag', 'epic:studio', '--close', '--words', 'w']);
  const defect = (test, tag) => ['add', '--kind', 'defect', '--under', `${leaf}.1`, '--test', test, '--tag', tag, '--by', 'w1'];
  const r = e.run(defect('d', 'epic:studio'));
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /the tag epic:studio is closed: a card cannot be filed into it/);
  assert.match(r.err, /file it without epic:studio: reopening it is the lead's, and nothing of yours waits for it/);
  assert.doesNotMatch(r.err, /ask him|if he does/);
  const out = e.ok(defect('e', 'release:0.2'));
  assert.match(out, /is a finding/);
  assert.deepEqual(e.json(['list', 'findings']).findings.find((c) => c.no === Number(out.match(/^(\d+) /m)[1])).tags, []);
}));
