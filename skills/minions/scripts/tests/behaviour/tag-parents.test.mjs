import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, cloneRepo } from '../board.mjs';

const lastOf = (e, tag) => {
  const { by, words, what } = e.json(['show', `tag:${tag}`]).history.at(-1);
  return { by, words, what };
};
const listed = (e) => e.json(['list', 'tags']).tags;
const parentOf = (e, tag) => e.json(['show', `tag:${tag}`]).parent;

function board(e) {
  e.board('g');
  return e.card('a', '[see] ok', ['--tag', 'release:2.2.0', '--tag', 'feature:x', '--tag', 'feature:y']);
}

test('a tag is given a parent, moved to another and taken out of the tree by the console or with the words of the owner; from anyone else nothing is recorded', withEnv({}, (e) => {
  board(e);
  for (const args of [['tag', 'feature:x', '--parent', 'release:2.2.0', '--by', 'agentA'], ['tag', 'feature:x', '--unparent', '--by', 'agentA']]) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(args); }), false);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /is the console's: this call comes from agentA/);
  }
  assert.equal(parentOf(e, 'feature:x'), null);

  assert.match(e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x belongs to 2.2.0']), /^tag feature:x put under release:2\.2\.0$/m);
  assert.equal(parentOf(e, 'feature:x'), 'release:2.2.0');
  assert.deepEqual(lastOf(e, 'feature:x'), { by: 'owner', words: 'x belongs to 2.2.0', what: 'put under release:2.2.0' });

  assert.equal(e.wrote(() => assert.equal(e.run(['tag', 'feature:x', '--parent', 'release:2.3.0', '--by', 'agentA']).code, 1)), false);
  assert.match(e.ok(['tag', 'feature:x', '--parent', 'release:2.3.0', '--words', 'x moves to 2.3.0']), /^tag feature:x moved from under release:2\.2\.0 to under release:2\.3\.0$/m);
  assert.equal(parentOf(e, 'feature:x'), 'release:2.3.0');
  assert.ok(listed(e).some((t) => t.tag === 'release:2.3.0'), 'a new parent is a new tag, started by the same words');

  assert.match(e.ok(['tag', 'feature:x', '--unparent', '--words', 'x stands alone']), /^tag feature:x taken out of the tree: it was under release:2\.3\.0$/m);
  assert.equal(parentOf(e, 'feature:x'), null);
  assert.deepEqual(e.json(['show', 'tag:feature:x']).history.map((h) => [h.what, h.words]), [
    ['put under release:2.2.0', 'x belongs to 2.2.0'],
    ['put under release:2.3.0', 'x moves to 2.3.0'],
    ['taken out of the tree', 'x stands alone'],
  ]);
}));

test('a tag put under a put-away tag, moved between put-away tags or taken out of one says what happens to the cards under it', withEnv({}, (e) => {
  e.board('g');
  const card = e.card('the feature', '[see] ok', ['--tag', 'feature:x']);
  e.ok(['tag', 'release:2.2.0', '--title', 'R', '--words', 'w']);
  e.ok(['tag', 'release:2.2.0', '--park', '--words', 'not this month']);
  assert.match(e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x belongs to 2.2.0']), /^tag feature:x put under release:2\.2\.0; its unfinished cards are put away because release:2\.2\.0 is put away$/m);
  assert.equal(e.thing(card).column, 'parked');

  e.ok(['tag', 'release:2.3.0', '--title', 'R3', '--words', 'w']);
  e.ok(['tag', 'release:2.3.0', '--park', '--words', 'later']);
  assert.match(e.ok(['tag', 'feature:x', '--parent', 'release:2.3.0', '--words', 'x moves to 2.3.0']), /^tag feature:x moved from under release:2\.2\.0 to under release:2\.3\.0; its unfinished cards stay put away because release:2\.3\.0 is put away$/m);
  assert.equal(e.thing(card).column, 'parked');

  assert.match(e.ok(['tag', 'feature:x', '--unparent', '--words', 'x stands alone']), /^tag feature:x taken out of the tree: it was under release:2\.3\.0; its unfinished cards are no longer put away$/m);
  assert.notEqual(e.thing(card).column, 'parked');
}));

test('a tag that would become its own ancestor is refused and nothing is recorded', withEnv({}, (e) => {
  board(e);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'w']);
  e.ok(['tag', 'ecom-template:1.0.0', '--parent', 'feature:x', '--words', 'w']);
  const refusals = [['feature:x', 'feature:x'], ['release:2.2.0', 'ecom-template:1.0.0']].map(([tag, parent]) => ['tag', tag, '--parent', parent, '--words', 'w']);
  refusals.push(['tag', 'release:2.2.0', '--parent', 'feature:x', '--title', 'Two', '--words', 'w']);
  let self;
  let loop;
  let mixed;
  assert.equal(e.wrote(() => { [self, loop, mixed] = refusals.map((args) => e.run(args)); }), false);
  assert.equal(self.code, 1);
  assert.match(self.err, /a tag cannot be its own parent: feature:x under feature:x; nothing is recorded/);
  assert.equal(loop.code, 1);
  assert.match(loop.err, /ecom-template:1\.0\.0 stands under release:2\.2\.0 already \(release:2\.2\.0 › feature:x › ecom-template:1\.0\.0\), so release:2\.2\.0 would be its own ancestor; nothing is recorded/);
  assert.equal(mixed.code, 1);
  assert.equal(parentOf(e, 'release:2.2.0'), null);
}));

test('two copies of the record that each set one half of a loop merge into a tree: the later half is not taken and its history says so', withEnv({}, (e) => {
  const remote = path.join(e.base, 'remote.git');
  git(e.base, 'init', '-q', '--bare', remote);
  git(e.dir, 'remote', 'add', 'origin', remote);
  const a = { cwd: path.join(e.dir, 'topic') };
  fs.mkdirSync(a.cwd);
  e.board('shared goal', ['--shared'], a);
  e.ok(['set', 'product', 'shop'], a);
  e.card('a', '[see] ok', ['--tag', 'one', '--tag', 'two'], a);
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-q', '-m', 'record');
  git(e.dir, 'push', '-q', 'origin', 'HEAD');
  e.ok(['set', 'sync.push', 'true', '--words', 'w'], a);
  e.ok(['sync'], a);
  const clone = path.join(e.base, 'clone');
  cloneRepo(remote, clone);
  git(clone, 'config', 'user.name', 'B');
  git(clone, 'config', 'user.email', 'b@example.com');
  const b = { cwd: path.join(clone, 'topic') };
  e.ok(['sync'], b);
  e.ok(['tag', 'one', '--parent', 'two', '--words', 'one under two'], a);
  e.ok(['tag', 'two', '--parent', 'one', '--words', 'two under one'], b);
  e.ok(['sync'], b);
  e.ok(['sync'], a);
  e.ok(['sync'], b);
  const halves = ['one', 'two'].flatMap((tag) => e.json(['show', `tag:${tag}`], a).history).filter((h) => /^(not )?put under /.test(h.what));
  assert.equal(halves.length, 2);

  for (const at of [a, b]) {
    const parents = Object.fromEntries(e.json(['list', 'tags'], at).tags.map((t) => [t.tag, t.parent]));
    const taken = Object.entries(parents).filter(([, p]) => p);
    assert.equal(taken.length, 1, `${at.cwd}: one half of the loop stands`);
    const [child, parent] = taken[0];
    const refused = e.json(['show', `tag:${parent}`], at).history.at(-1);
    assert.equal(refused.what, `not put under ${child}: ${child} stood under it, and a tag is never its own ancestor`);
    assert.deepEqual(e.json(['show', `tag:${parent}`], at).ancestors, []);
    assert.deepEqual(e.json(['show', `tag:${child}`], at).ancestors, [parent]);
  }
  assert.deepEqual(e.json(['list', 'tags'], a).tags.map((t) => [t.tag, t.parent]), e.json(['list', 'tags'], b).tags.map((t) => [t.tag, t.parent]));

  const [child, parent] = Object.entries(Object.fromEntries(e.json(['list', 'tags'], a).tags.map((t) => [t.tag, t.parent]))).find(([, p]) => p);
  const refused = `tag ${parent} not put under ${child}: ${child} stood under it, and a tag is never its own ancestor`;
  const feed = e.json(['board'], a).feed.map((f) => f.text);
  assert.ok(feed.some((t) => t.endsWith(refused)), feed.join('\n'));
  assert.ok(feed.some((t) => t.endsWith(`tag ${child} put under ${parent}`)), feed.join('\n'));
  const filed = e.ok(['filed', '--words', parent === 'two' ? 'two under one' : 'one under two'], a);
  assert.match(filed, new RegExp(`^  ${refused.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
  assert.doesNotMatch(filed, new RegExp(`tag ${parent} put under ${child}`));
}));

test('a tag holds the cards of the tags under it: its progress, its closing question, putting it away, a later until it and its gate', withEnv({}, (e) => {
  e.board('g');
  const feature = e.card('the feature', '[see] ok', ['--tag', 'feature:x']);
  const template = e.card('the template', '[see] ok', ['--tag', 'ecom-template:1.0.0']);
  const paper = e.matter('sign the paper', ['--for', 'owner', '--words', 'I sign it myself']);
  e.ok(['tag', 'release:2.2.0', '--title', 'R', '--c', '[owner] it ships', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'w']);
  e.ok(['tag', 'ecom-template:1.0.0', '--parent', 'feature:x', '--words', 'w']);

  const rel = e.json(['show', 'tag:release:2.2.0']);
  assert.deepEqual([rel.done, rel.total, rel.cards], [0, 2, [feature, template]]);
  assert.deepEqual([e.json(['show', 'tag:feature:x']).total, e.json(['show', 'tag:ecom-template:1.0.0']).total], [2, 1]);
  assert.match(e.ok(['show', 'tag:release:2.2.0']), new RegExp(`^  ${template} · the template \\(criterion 1\\)   \\[ecom-template:1\\.0\\.0\\] \\(ready\\)$`, 'm'));
  assert.equal(listed(e).find((t) => t.tag === 'release:2.2.0').columns.ready, 2);
  assert.doesNotMatch(e.ok(['owner']), /release:2\.2\.0 waits for the owner's tick/);
  assert.match(e.run(['gate', '--tag', 'release:2.2.0']).out, new RegExp(`^open: ${feature} ready · ${template} ready$`, 'm'));

  assert.match(e.ok(['later', String(paper), '--until', 'release:2.2.0', '--words', 'after the release']), /put off until/);
  assert.deepEqual(e.json(['owner']).later.map((x) => x.label), [String(paper)]);

  assert.match(e.ok(['tag', 'feature:x', '--park', '--words', 'not now']), /^tag feature:x parked: 2 cards put away$/m);
  assert.deepEqual([feature, template].map((n) => e.thing(n).column), ['parked', 'parked']);
  e.ok(['tag', 'feature:x', '--unpark', '--words', 'back']);
  assert.deepEqual([feature, template].map((n) => e.thing(n).column), ['ready', 'ready']);

  e.ok(['done', String(feature), '--note', 'n']);
  e.ok(['see', String(feature), '--note', 'looked'], { env: { MINIONS_BY: 'other' } });
  assert.deepEqual(e.json(['owner']).later.map((x) => x.label), [String(paper)], 'the template under the feature is not done yet');
  assert.doesNotMatch(e.ok(['owner']), /release:2\.2\.0 waits for the owner's tick/);
  e.ok(['done', String(template), '--note', 'n']);
  e.ok(['see', String(template), '--note', 'looked'], { env: { MINIONS_BY: 'other' } });
  assert.deepEqual(e.json(['owner']).later, []);
  assert.match(e.ok(['owner']), /release:2\.2\.0 waits for the owner's tick on "it ships"/);
}));

test('show <tag> and list tags print the tree, at any depth and across families', withEnv({}, (e) => {
  const card = board(e);
  e.card('b', '[see] ok', ['--tag', 'ecom-template:1.0.0', '--tag', 'bugfixes:2.2.0']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'w']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--title', 'Y', '--words', 'w']);
  e.ok(['tag', 'bugfixes:2.2.0', '--parent', 'release:2.2.0', '--words', 'w']);
  e.ok(['tag', 'ecom-template:1.0.0', '--parent', 'feature:x', '--words', 'w']);
  e.ok(['tag', 'wonka-template:1.0.0', '--parent', 'feature:x', '--words', 'w']);
  e.ok(['decide', 'templates stay small', '--scope', 'tag:feature:x', '--words', 'w']);

  assert.deepEqual(e.ok(['list', 'tags']).trimEnd().split('\n').map((l) => l.replace(/\(owner: "w"\)/, '(…)')), [
    'release:',
    '  release:2.2.0 · open · 2 ready',
    '    └ bugfixes:2.2.0 · open · 1 ready',
    '    └ feature:x · open · 2 ready',
    '        D1 (…): templates stay small',
    '      └ ecom-template:1.0.0 · open · 1 ready',
    '      └ wonka-template:1.0.0 · open · no cards',
    '    └ feature:y (Y) · open · 1 ready',
  ]);
  const json = listed(e);
  assert.deepEqual(json.map((t) => [t.tag, t.parent, t.children]), [
    ['release:2.2.0', null, ['bugfixes:2.2.0', 'feature:x', 'feature:y']],
    ['bugfixes:2.2.0', 'release:2.2.0', []],
    ['feature:x', 'release:2.2.0', ['ecom-template:1.0.0', 'wonka-template:1.0.0']],
    ['ecom-template:1.0.0', 'feature:x', []],
    ['wonka-template:1.0.0', 'feature:x', []],
    ['feature:y', 'release:2.2.0', []],
  ]);
  assert.deepEqual(e.ok(['list', 'tags', '--family', 'feature']).trimEnd().split('\n').filter((l) => !l.startsWith('    ')), [
    'feature:',
    '  feature:x · open · 2 ready · under release:2.2.0',
    '  feature:y (Y) · open · 1 ready · under release:2.2.0',
  ]);

  const x = e.ok(['show', 'tag:feature:x']).split('\n');
  assert.deepEqual(x.slice(0, 5), [
    'feature:x 0/2 · open',
    'under: release:2.2.0 › feature:x',
    'tags under it:',
    '  ecom-template:1.0.0 0/1 · open',
    '  wonka-template:1.0.0 0/0 · open',
  ]);
  const top = e.ok(['show', 'tag:release:2.2.0']).split('\n');
  assert.deepEqual(top.slice(0, 7), [
    'release:2.2.0 0/2 · open',
    'tags under it:',
    '  bugfixes:2.2.0 0/1 · open',
    '  feature:x 0/2 · open',
    '    ecom-template:1.0.0 0/1 · open',
    '    wonka-template:1.0.0 0/0 · open',
    '  feature:y (Y) 0/1 · open',
  ]);
  const deep = e.json(['show', 'tag:ecom-template:1.0.0']);
  assert.equal(deep.parent, 'feature:x');
  assert.deepEqual(deep.ancestors, ['feature:x', 'release:2.2.0']);
  assert.deepEqual(e.json(['show', 'tag:release:2.2.0']).children.map((c) => [c.tag, c.children.map((g) => g.tag)]), [
    ['bugfixes:2.2.0', []], ['feature:x', ['ecom-template:1.0.0', 'wonka-template:1.0.0']], ['feature:y', []],
  ]);
  assert.deepEqual(e.thing(card).tags, ['release:2.2.0', 'feature:x', 'feature:y'], 'a card still carries several tags');
}));
