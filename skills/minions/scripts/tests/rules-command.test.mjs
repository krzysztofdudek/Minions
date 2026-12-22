import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from './helpers.mjs';

const context = (e) => JSON.parse(e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) })).hookSpecificOutput.additionalContext;
const ruleNos = (text) => [...text.matchAll(/^- D(\d+) \(/gm)].map((m) => Number(m[1]));
const ruleLines = (text) => text.split('\n').filter((l) => /^- D\d+ \(/.test(l));

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

function tree(e) {
  e.ok(['add', 'seed of x', '--c', 'works', '--tag', 'feature:x', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  e.ok(['add', 'seed of y', '--c', 'works', '--tag', 'feature:y', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--words', 'y in 2.2.0']);
  e.ok(['tag', 'ecom-template:1.0.0', '--parent', 'feature:x', '--words', 'ecom under x']);
}

test('the session start has the general rules and one line per open tag with its number of rules, and keeps every tag line when the tag lines alone pass its size limit', withEnv({}, (e) => {
  setup(e);
  e.ok(['decide', 'general rule for the lead', '--scope', 'lead', '--words', 'his word']);
  e.ok(['decide', 'release rule one', '--scope', 'tag:release:2.2.0', '--words', 'his word']);
  e.ok(['decide', 'release rule two', '--scope', 'tag:release:2.2.0', '--words', 'his word']);
  e.ok(['decide', 'feature rule', '--scope', 'tag:feature:x', '--words', 'his word']);
  e.ok(['decide', 'epic rule before any card carries the tag', '--scope', 'tag:epic:plan', '--words', 'his word']);
  e.ok(['decide', 'views rule', '--scope', 'area:views', '--words', 'his word']);
  e.ok(['next']);
  const text = context(e);
  assert.doesNotMatch(text, /has not synced/);
  assert.deepEqual(ruleNos(text), [1]);
  assert.match(text, /^- tag release:2\.2\.0: 2 rules \(/m);
  assert.match(text, /^- tag feature:x: 1 rule \(/m);
  assert.match(text, /^- tag epic:plan: 1 rule \(/m);
  assert.equal((text.match(/^- tag /gm) ?? []).length, 3);
  assert.ok(text.length <= 6000, String(text.length));
  for (let i = 1; i <= 60; i++) e.ok(['decide', `rule on epic ${i}`, '--scope', `tag:epic:${String(i).padStart(2, '0')}-${'w'.repeat(40)}`, '--words', 'his word']);
  const long = context(e);
  assert.deepEqual(ruleNos(long), [1]);
  assert.equal((long.match(/^- tag /gm) ?? []).length, 63);
  assert.doesNotMatch(long, /^… \d+ more/m);
  assert.match(long, /^Nothing else is left to drop: /m);
  assert.match(long, /^The tool: /m);
}));

test('the rules printed for a card equal those in the worker brief of that card, and for a tag those of its whole branch upwards', withEnv({}, (e) => {
  setup(e);
  tree(e);
  e.ok(['decide', 'the release keeps its old api', '--scope', 'tag:release:2.2.0', '--words', 'his word']);
  e.ok(['decide', 'feature x keeps its flag', '--scope', 'tag:feature:x', '--words', 'his word']);
  e.ok(['decide', 'ecom pages stay light', '--scope', 'tag:ecom-template:1.0.0', '--words', 'his word']);
  e.ok(['decide', 'feature y writes no migration', '--scope', 'tag:feature:y', '--words', 'his word']);
  e.ok(['decide', 'every card names what it changed', '--scope', 'all', '--words', 'his word']);
  e.ok(['decide', 'the lead checks ecom pages', '--scope', 'lead', '--scope', 'tag:ecom-template:1.0.0', '--words', 'his word']);
  e.ok(['decide', 'views rule', '--scope', 'area:views', '--words', 'his word']);
  e.ok(['add', 'a page of the ecom template', '--c', 'works', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  e.ok(['dispatch', '3']);
  const brief = e.ok(['brief', 'B1']);
  const card = e.ok(['rules', '3']);
  assert.deepEqual(ruleNos(brief), [5, 1, 2, 3]);
  assert.deepEqual(ruleLines(card), ruleLines(brief));
  const branch = e.ok(['rules', 'tag:ecom-template:1.0.0']);
  assert.deepEqual(ruleNos(branch), [5, 1, 2, 3, 6]);
  assert.deepEqual(e.json(['rules', 'tag:ecom-template:1.0.0']).rules.map((x) => x.label), ['D5', 'D1', 'D2', 'D3', 'D6']);
  assert.doesNotMatch(branch, /feature y writes no migration/);
  assert.doesNotMatch(branch, /views rule/);
  assert.deepEqual(ruleNos(e.ok(['rules', 'area:views/plan'])), [5, 7]);
}));
