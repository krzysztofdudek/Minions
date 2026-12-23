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

test('the release tags a card holds, its own or of a tag above it, are the ones a card filed from it carries, and a closed release carries none', withEnv({}, (e) => {
  e.board('g');
  const inRelease = e.card('in the release', '[see] ok', ['--tag', 'release:0.4.0', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:0.4.0', '--words', 'w']);
  const underFeature = e.card('under the feature', '[see] ok', ['--tag', 'feature:x', '--words', 'w']);
  const next = e.card('in the next release', '[see] ok', ['--tag', 'release:0.5.0', '--tag', 'blocker', '--words', 'w']);
  const onlyBlocker = e.card('only a blocker', '[see] ok', ['--tag', 'blocker', '--words', 'w']);
  const { b } = boardOf(e);
  assert.deepEqual(b.releaseTagsOf([numbered(b, inRelease)]), ['release:0.4.0']);
  assert.deepEqual(b.releaseTagsOf([numbered(b, underFeature)]), ['release:0.4.0']);
  assert.deepEqual(b.releaseTagsOf([numbered(b, next), numbered(b, inRelease)]), ['release:0.4.0', 'release:0.5.0']);
  assert.deepEqual(b.releaseTagsOf([numbered(b, onlyBlocker)]), []);
  e.ok(['drop', `${inRelease},${underFeature}`, '--why', 'not now', '--words', 'w']);
  e.ok(['tag', 'release:0.4.0', '--close', '--words', 'w']);
  const closed = boardOf(e).b;
  assert.deepEqual(closed.releaseTagsOf([numbered(closed, inRelease)]), []);
  assert.deepEqual(closed.releaseTagsOf([numbered(closed, underFeature)]), []);
  assert.deepEqual(closed.releaseTagsOf([numbered(closed, next)]), ['release:0.5.0']);
}));

test("a card a worker files as found from a batch carries no release tag of the batch's cards: it waits on the list of findings", withEnv({}, (e) => {
  e.board('g');
  const work = e.card('the release work', '[see] ok', ['--tag', 'release:0.4.0', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(work)]));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [work]: { state: 'done', proof: 'work.txt' } }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: PLAIN, title: 'a follow-up of the release work', why: 'it came up while the work ran' }] }) });
  const filed = e.json(['list', 'cards']).cards.find((c) => c.title === 'a follow-up of the release work');
  assert.deepEqual(filed.tags, []);
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [filed.no]);
}));

test("a blocker a debt review files about a card of a release carries no release tag, waits on the list of findings, and still holds that release's gate", withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('BROKEN') ? 1 : 0);\n");
  e.board('the goal', ['--check', `fast=${chk}`]);
  e.ok(['set', 'checkpoint.cards', '1', '--words', 'w']);
  const one = e.card('one', '[see] reads well', ['--area', 'a', '--words', 'w']);
  const two = e.card('two', '[see] reads well', ['--area', 'b', '--tag', 'release:0.4.0', '--words', 'w']);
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
  const blocker = e.json(['list', 'cards', '--column', 'ideas']).cards.find((c) => c.tags.includes('blocker'));
  assert.deepEqual([...blocker.tags].sort(), ['blocker']);
  assert.match(e.run(['gate', '--tag', 'release:0.4.0']).all, new RegExp(`held in ideas: ${blocker.no} \\(blocker of V1\\)`));
}));
