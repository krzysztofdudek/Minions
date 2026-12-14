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

test('the release tags a card holds, its own or of a tag above it, are the ones a card filed from it carries, and a closed release carries none', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'in the release', '--c', '[see] ok', '--tag', 'release:0.4.0', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:0.4.0', '--words', 'w']);
  e.ok(['add', 'under the feature', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  e.ok(['add', 'in the next release', '--c', '[see] ok', '--tag', 'release:0.5.0', '--tag', 'blocker', '--words', 'w']);
  e.ok(['add', 'only a blocker', '--c', '[see] ok', '--tag', 'blocker', '--words', 'w']);
  const { b } = boardOf(e);
  assert.deepEqual(b.releaseTagsOf([titled(b, 'in the release')]), ['release:0.4.0']);
  assert.deepEqual(b.releaseTagsOf([titled(b, 'under the feature')]), ['release:0.4.0']);
  assert.deepEqual(b.releaseTagsOf([titled(b, 'in the next release'), titled(b, 'in the release')]), ['release:0.4.0', 'release:0.5.0']);
  assert.deepEqual(b.releaseTagsOf([titled(b, 'only a blocker')]), []);
  boardOf(e).ctx.append([{ do: 'tag', tag: 'release:0.4.0', state: 'closed' }]);
  const closed = boardOf(e).b;
  assert.deepEqual(closed.releaseTagsOf([titled(closed, 'in the release')]), []);
  assert.deepEqual(closed.releaseTagsOf([titled(closed, 'under the feature')]), []);
  assert.deepEqual(closed.releaseTagsOf([titled(closed, 'in the next release')]), ['release:0.5.0']);
}));

test('a card a worker files as found from a batch carries no release tag of the batch\'s cards: it waits on the list of findings', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the release work', '--c', '[see] ok', '--tag', 'release:0.4.0', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'work.txt' } }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: PLAIN, title: 'a follow-up of the release work', why: 'it came up while the work ran' }] }) });
  const filed = e.json(['list', 'cards']).cards.find((c) => c.title === 'a follow-up of the release work');
  assert.deepEqual(filed.tags, []);
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [filed.no]);
}));

test('a blocker a debt review files about a card of a release carries no release tag, waits on the list of findings, and still holds that release\'s gate', withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('BROKEN') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'checkpoint.cards', '1', '--words', 'w']);
  e.ok(['add', 'one', '--c', '[see] reads well', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[see] reads well', '--area', 'b', '--tag', 'release:0.4.0', '--words', 'w']);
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
  const blocker = e.json(['list', 'cards', '--column', 'ideas']).cards.find((c) => c.tags.includes('blocker'));
  assert.deepEqual([...blocker.tags].sort(), ['blocker']);
  assert.match(e.run(['gate', '--tag', 'release:0.4.0']).all, new RegExp(`held in ideas: ${blocker.no} \\(blocker of V1\\)`));
}));
