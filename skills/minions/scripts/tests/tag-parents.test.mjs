import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, cloneRepo, trackEvents } from './helpers.mjs';

const tagEvents = (e) => e.events().filter((x) => x.do === 'tag');
const listed = (e) => e.json(['list', 'tags']).tags;
const parentOf = (e, tag) => e.json(['show', `tag:${tag}`]).parent;

function board(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', 'release:2.2.0', '--tag', 'feature:x', '--tag', 'feature:y', '--words', 'w']);
}

test('a tag is given a parent, moved to another and taken out of the tree by the console or with the words of the owner; from anyone else nothing is recorded', withEnv({}, (e) => {
  board(e);
  const before = e.events().length;
  for (const args of [['tag', 'feature:x', '--parent', 'release:2.2.0', '--by', 'agentA'], ['tag', 'feature:x', '--unparent', '--by', 'agentA']]) {
    const r = e.run(args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /is the console's: this call comes from agentA/);
  }
  assert.equal(e.events().length, before);
  assert.equal(parentOf(e, 'feature:x'), null);

  assert.match(e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x belongs to 2.2.0']), /^tag feature:x put under release:2\.2\.0$/m);
  assert.equal(parentOf(e, 'feature:x'), 'release:2.2.0');
  assert.deepEqual(tagEvents(e).at(-1), { ...tagEvents(e).at(-1), by: 'owner', words: 'x belongs to 2.2.0', tag: 'feature:x', parent: 'release:2.2.0' });

  const unchanged = e.events().length;
  assert.equal(e.run(['tag', 'feature:x', '--parent', 'release:2.3.0', '--by', 'agentA']).code, 1);
  assert.equal(e.events().length, unchanged);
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
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the feature', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  e.ok(['tag', 'release:2.2.0', '--title', 'R', '--words', 'w']);
  e.ok(['tag', 'release:2.2.0', '--park', '--words', 'not this month']);
  assert.match(e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x belongs to 2.2.0']), /^tag feature:x put under release:2\.2\.0; its unfinished cards are put away because release:2\.2\.0 is put away$/m);
  assert.equal(e.json(['show', '1']).column, 'parked');

  e.ok(['tag', 'release:2.3.0', '--title', 'R3', '--words', 'w']);
  e.ok(['tag', 'release:2.3.0', '--park', '--words', 'later']);
  assert.match(e.ok(['tag', 'feature:x', '--parent', 'release:2.3.0', '--words', 'x moves to 2.3.0']), /^tag feature:x moved from under release:2\.2\.0 to under release:2\.3\.0; its unfinished cards stay put away because release:2\.3\.0 is put away$/m);
  assert.equal(e.json(['show', '1']).column, 'parked');

  assert.match(e.ok(['tag', 'feature:x', '--unparent', '--words', 'x stands alone']), /^tag feature:x taken out of the tree: it was under release:2\.3\.0; its unfinished cards are no longer put away$/m);
  assert.notEqual(e.json(['show', '1']).column, 'parked');
}));

test('a tag that would become its own ancestor is refused and nothing is recorded', withEnv({}, (e) => {
  board(e);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'w']);
  e.ok(['tag', 'ecom-template:1.0.0', '--parent', 'feature:x', '--words', 'w']);
  const before = e.events().length;
  const self = e.run(['tag', 'feature:x', '--parent', 'feature:x', '--words', 'w']);
  assert.equal(self.code, 1);
  assert.match(self.err, /a tag cannot be its own parent: feature:x under feature:x; nothing is recorded/);
  const loop = e.run(['tag', 'release:2.2.0', '--parent', 'ecom-template:1.0.0', '--words', 'w']);
  assert.equal(loop.code, 1);
  assert.match(loop.err, /ecom-template:1\.0\.0 stands under release:2\.2\.0 already \(release:2\.2\.0 › feature:x › ecom-template:1\.0\.0\), so release:2\.2\.0 would be its own ancestor; nothing is recorded/);
  const mixed = e.run(['tag', 'release:2.2.0', '--parent', 'feature:x', '--title', 'Two', '--words', 'w']);
  assert.equal(mixed.code, 1);
  assert.equal(e.events().length, before);
  assert.equal(parentOf(e, 'release:2.2.0'), null);
}));

test('two copies of the record that each set one half of a loop merge into a tree: the later half is not taken and its history says so', withEnv({}, (e) => {
  e.ok(['init', 'shared goal', '--shared', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', 'one', '--tag', 'two', '--words', 'w']);
  trackEvents(e.dir, e.dir);
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-q', '-m', 'record');
  const b = path.join(e.base, 'clone');
  cloneRepo(e.dir, b);
  git(b, 'config', 'user.name', 'B');
  git(b, 'config', 'user.email', 'b@example.com');
  e.ok(['tag', 'one', '--parent', 'two', '--words', 'one under two']);
  e.ok(['tag', 'two', '--parent', 'one', '--words', 'two under one'], { cwd: b });
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-q', '-m', 'A');
  git(b, 'add', '-A');
  git(b, 'commit', '-q', '-m', 'B');
  git(e.dir, 'pull', '-q', '--no-rebase', '--no-edit', b, 'main');
  git(b, 'pull', '-q', '--no-rebase', '--no-edit', e.dir, 'main');
  assert.equal(tagEvents(e).filter((x) => 'parent' in x).length, 2);

  for (const cwd of [e.dir, b]) {
    const parents = Object.fromEntries(e.json(['list', 'tags'], { cwd }).tags.map((t) => [t.tag, t.parent]));
    const taken = Object.entries(parents).filter(([, p]) => p);
    assert.equal(taken.length, 1, `${cwd}: one half of the loop stands`);
    const [child, parent] = taken[0];
    const refused = e.json(['show', `tag:${parent}`], { cwd }).history.at(-1);
    assert.equal(refused.what, `not put under ${child}: ${child} stood under it, and a tag is never its own ancestor`);
    assert.deepEqual(e.json(['show', `tag:${parent}`], { cwd }).ancestors, []);
    assert.deepEqual(e.json(['show', `tag:${child}`], { cwd }).ancestors, [parent]);
  }
  assert.deepEqual(e.json(['list', 'tags']).tags.map((t) => [t.tag, t.parent]), e.json(['list', 'tags'], { cwd: b }).tags.map((t) => [t.tag, t.parent]));

  const [child, parent] = Object.entries(Object.fromEntries(listed(e).map((t) => [t.tag, t.parent]))).find(([, p]) => p);
  const refused = `tag ${parent} not put under ${child}: ${child} stood under it, and a tag is never its own ancestor`;
  const feed = e.json(['board']).feed.map((f) => f.text);
  assert.ok(feed.some((t) => t.endsWith(refused)), feed.join('\n'));
  assert.ok(feed.some((t) => t.endsWith(`tag ${child} put under ${parent}`)), feed.join('\n'));
  const filed = e.ok(['filed', '--words', parent === 'two' ? 'two under one' : 'one under two']);
  assert.match(filed, new RegExp(`^  ${refused.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
  assert.doesNotMatch(filed, new RegExp(`tag ${parent} put under ${child}`));
}));

test('a tag holds the cards of the tags under it: its progress, its closing question, putting it away, a later until it and its gate', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the feature', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  e.ok(['add', 'the template', '--c', '[see] ok', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  e.ok(['add', 'sign the paper', '--for', 'owner', '--words', 'I sign it myself']);
  e.ok(['tag', 'release:2.2.0', '--title', 'R', '--c', '[owner] it ships', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'w']);
  e.ok(['tag', 'ecom-template:1.0.0', '--parent', 'feature:x', '--words', 'w']);

  const rel = e.json(['show', 'tag:release:2.2.0']);
  assert.deepEqual([rel.done, rel.total, rel.cards], [0, 2, [1, 2]]);
  assert.deepEqual([e.json(['show', 'tag:feature:x']).total, e.json(['show', 'tag:ecom-template:1.0.0']).total], [2, 1]);
  assert.match(e.ok(['show', 'tag:release:2.2.0']), /^  2 · the template   \[ecom-template:1\.0\.0\] \(ready\)$/m);
  assert.equal(listed(e).find((t) => t.tag === 'release:2.2.0').columns.ready, 2);
  assert.doesNotMatch(e.ok(['owner']), /release:2\.2\.0 waits for the owner's tick/);
  assert.match(e.run(['gate', '--tag', 'release:2.2.0']).out, /^open: 1 ready · 2 ready$/m);

  assert.match(e.ok(['later', '3', '--until', 'release:2.2.0', '--words', 'after the release']), /put off until/);
  assert.deepEqual(e.json(['owner']).later.map((x) => x.label), ['3']);

  assert.match(e.ok(['tag', 'feature:x', '--park', '--words', 'not now']), /^tag feature:x parked: 2 cards put away$/m);
  assert.deepEqual([1, 2].map((n) => e.json(['show', String(n)]).column), ['parked', 'parked']);
  e.ok(['tag', 'feature:x', '--unpark', '--words', 'back']);
  assert.deepEqual([1, 2].map((n) => e.json(['show', String(n)]).column), ['ready', 'ready']);

  e.ok(['done', '1', '--note', 'n']);
  e.ok(['see', '1', '--note', 'looked'], { env: { MINIONS_BY: 'other' } });
  assert.deepEqual(e.json(['owner']).later.map((x) => x.label), ['3'], 'the template under the feature is not done yet');
  assert.doesNotMatch(e.ok(['owner']), /release:2\.2\.0 waits for the owner's tick/);
  e.ok(['done', '2', '--note', 'n']);
  e.ok(['see', '2', '--note', 'looked'], { env: { MINIONS_BY: 'other' } });
  assert.deepEqual(e.json(['owner']).later, []);
  assert.match(e.ok(['owner']), /release:2\.2\.0 waits for the owner's tick on "it ships"/);
}));

test('show <tag> and list tags print the tree, at any depth and across families', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'b', '--c', '[see] ok', '--tag', 'ecom-template:1.0.0', '--tag', 'bugfixes:2.2.0', '--words', 'w']);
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
  assert.deepEqual(e.json(['show', '1']).tags, ['release:2.2.0', 'feature:x', 'feature:y'], 'a card still carries several tags');
}));

// Written by minions 0.3.0 (git tag v0.3.0), with the text and JSON it printed for this record.
const W = 'kfvo5gp7';
const OLD = [
  { id: `${W}.1`, n: 1, at: '2026-12-07T10:53:52Z', by: 'owner', via: 'lead', words: 'go', do: 'init', goal: 'old goal', target: 'master', mode: 'local', loop: '0o5zxv', commit: null },
  { id: `${W}.2`, n: 2, at: '2026-12-07T10:53:52Z', by: 'owner', via: 'lead', words: 'w', do: 'card.add', no: 1, title: 'first', criteria: [{ text: 'ok', by: 'see' }], kind: 'task', area: 'ui', tags: ['release:0.3.0', 'ux'], after: [], caused_by: [], rank: 1 },
  { id: `${W}.3`, n: 3, at: '2026-12-07T10:53:53Z', by: 'owner', via: 'lead', words: 'w', do: 'card.add', no: 2, title: 'second', criteria: [{ text: 'ok', by: 'see' }], kind: 'task', tags: ['release:0.3.0', 'epic:plan'], after: [], caused_by: [], rank: 2 },
  { id: `${W}.4`, n: 4, at: '2026-12-07T10:53:53Z', by: 'owner', via: 'lead', words: 'w', do: 'tag', tag: 'release:0.3.0', title: 'The release', criteria: [{ text: 'it ships', by: 'owner' }], state: 'open', declare: true },
  { id: `${W}.5`, n: 5, at: '2026-12-07T10:53:53Z', by: 'owner', via: 'lead', words: 'w', do: 'tag', tag: 'epic:plan', state: 'parked', why: 'later' },
  { id: `${W}.6`, n: 6, at: '2026-12-07T10:53:53Z', by: 'owner', via: 'lead', words: 'w', do: 'tag', tag: 'ux', state: 'closed' },
  { id: `${W}.7`, n: 7, at: '2026-12-07T10:53:53Z', by: 'owner', via: 'lead', words: 'w', do: 'decision', no: 1, text: 'keep it small', scope: ['tag:release:0.3.0'], replaces: [] },
];

const OLD_TEXT = {
  'show tag:release:0.3.0': 'release:0.3.0 (The release) 0/2 · open\ncriteria of its own:\n  1. waits for the owner\'s tick: [owner] it ships\nthe owner\'s words: "w"\ncards:\n  1 · first   [area ui · release:0.3.0 ux] (ready)\n  2 · second   [release:0.3.0 epic:plan] (parked)\nD1 (owner: "w"): keep it small\nhistory:\n  2026-12-07T10:53:53Z owner: declared: The release ("w")\n',
  'show tag:epic:plan': 'epic:plan 0/1 · parked\ncards:\n  2 · second   [release:0.3.0 epic:plan] (parked)\nhistory:\n  2026-12-07T10:53:53Z owner: put away: later ("w")\n',
  'show tag:ux': 'ux 0/1 · closed\ncards:\n  1 · first   [area ui · release:0.3.0 ux] (ready)\nhistory:\n  2026-12-07T10:53:53Z owner: closed ("w")\n',
  'list tags': 'epic:\n  epic:plan · put away · 1 parked\nrelease:\n  release:0.3.0 (The release) · open · 1 ready · 1 parked\n    D1 (owner: "w"): keep it small\nno family:\n  ux · closed · 1 ready\n',
  'list tags --family release': 'release:\n  release:0.3.0 (The release) · open · 1 ready · 1 parked\n    D1 (owner: "w"): keep it small\n',
};

const OLD_JSON = {
  'list tags': { tags: [{ tag: 'epic:plan', family: 'epic', title: null, state: 'parked', columns: { ideas: 0, considering: 0, ready: 0, doing: 0, checking: 0, done: 0, parked: 1, dropped: 0 }, criteria: [], rules: [] }, { tag: 'release:0.3.0', family: 'release', title: 'The release', state: 'open', columns: { ideas: 0, considering: 0, ready: 1, doing: 0, checking: 0, done: 0, parked: 1, dropped: 0 }, criteria: [{ text: '[owner] it ships', by: 'owner', ticked: false }], rules: [{ label: 'D1', text: 'keep it small', boundary: false, by: 'owner', words: 'w' }] }, { tag: 'ux', family: null, title: null, state: 'closed', columns: { ideas: 0, considering: 0, ready: 1, doing: 0, checking: 0, done: 0, parked: 0, dropped: 0 }, criteria: [], rules: [] }] },
  'show tag:release:0.3.0': { tag: 'release:0.3.0', family: 'release', title: 'The release', state: 'open', columns: { ideas: 0, considering: 0, ready: 1, doing: 0, checking: 0, done: 0, parked: 1, dropped: 0 }, criteria: [{ text: '[owner] it ships', by: 'owner', ticked: false }], rules: [{ label: 'D1', text: 'keep it small', boundary: false, by: 'owner', words: 'w' }], declared: true, done: 0, total: 2, by: 'owner', words: 'w', cards: [1, 2], history: [{ at: '2026-12-07T10:53:53Z', by: 'owner', words: 'w', what: 'declared: The release' }] },
};

// Every key 0.3.0 printed keeps its value; the keys added since (parent, ancestors, children) hold an empty tree.
function holds(now, before, at) {
  if (before === null || typeof before !== 'object') return assert.deepEqual(now, before, at);
  if (Array.isArray(before)) {
    assert.equal(now.length, before.length, at);
    return before.forEach((x, i) => holds(now[i], x, `${at}[${i}]`));
  }
  for (const [k, v] of Object.entries(before)) holds(now[k], v, `${at}.${k}`);
  for (const k of Object.keys(now).filter((k) => !(k in before))) assert.ok(k === 'engineTag' ? now[k] === false : ['parent', 'ancestors', 'children'].includes(k) && (now[k] === null || (Array.isArray(now[k]) && !now[k].length)), `${at}.${k} is new and holds nothing`);
}

test('a record written by 0.3.0, with no parents, reads as 0.3.0 printed it', withEnv({ git: false }, (e) => {
  const rec = path.join(e.dir, '.minions');
  fs.mkdirSync(path.join(rec, 'events'), { recursive: true });
  fs.mkdirSync(path.join(rec, 'local'), { recursive: true });
  fs.writeFileSync(path.join(rec, '.gitignore'), '*\n');
  fs.writeFileSync(path.join(rec, 'local', 'writer'), `${W}\n`);
  fs.writeFileSync(path.join(rec, 'events', `${W}.jsonl`), OLD.map((x) => JSON.stringify(x)).join('\n') + '\n');
  for (const [cmd, out] of Object.entries(OLD_TEXT)) assert.equal(e.ok(cmd.split(' ')), out, cmd);
  for (const [cmd, json] of Object.entries(OLD_JSON)) holds(e.json(cmd.split(' ')), json, cmd);
}));
