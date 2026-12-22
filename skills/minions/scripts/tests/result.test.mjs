import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function setup(e, check = 'node -e 0') {
  e.ok(['init', 'g', '--local', '--check', `fast=${check}`, '--words', 'go']);
}

const landings = (e) => e.events().filter((x) => x.do === 'run' && x.where === 'landing');

test('--result is merge, show or record; --on goes with record; a batch never mixes them and proposals keep them apart', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'product', 'repo']);
  e.ok(['add', '--tag', 'feature:work', 'a merged card', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'a prototype', '--result', 'show', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'an analysis', '--result', 'record', '--on', 'main', '--c', '[see] ok', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.match(e.run(['add', 'x', '--result', 'ship', '--words', 'w']).err, /--result is merge, show or record, got ship/);
  assert.match(e.run(['add', 'y', '--result', 'show', '--on', 'main', '--words', 'w']).err, /--on names the branch a record is made from, so it goes with --result record/);
  const r = e.run(['dispatch', '1', '2', '3']);
  assert.equal(r.code, 1);
  assert.match(r.err, /a batch never mixes where results go: merge for 1, show for 2, record for 3/);
  const next = e.ok(['next']);
  assert.match(next, /^\d+\. 1 ready card, no area: collisions are not checked · 3 cards +→ minions list cards 1 2 3$/m);
  const moves = e.json(['next']).moves.map((x) => x.cmd);
  for (const no of [1, 2, 3]) assert.ok(moves.some((c) => new RegExp(`dispatch ${no}$`).test(c)), `card ${no} is a move of its own in the JSON`);
  assert.match(e.ok(['show', '3']), /^result: record from main$/m);
  assert.match(e.run(['edit', '2', '--result', 'merge', '--by', 'agentA']).err, /changing where the result of card 2 goes is the console's: this call comes from agentA/);
}));

test('show: no branch is made for the work, nothing is merged and no landing check runs; a report with nothing to look at is refused; someone not the author, and the owner for his criterion, finish it; his look and tick close the card', withEnv({}, (e) => {
  setup(e, 'node -e "process.exit(1)"');
  e.ok(['add', 'a prototype of the screen', '--result', 'show', '--c', '[see] it reads well', '--c', '[owner] I like it', '--words', 'w']);
  const tip = git(e.dir, 'rev-parse', 'main');
  const branches = git(e.dir, 'for-each-ref', '--format=%(refname)', 'refs/heads');
  const wt = wtOf(e.ok(['dispatch', '1']));
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /^Result: show: someone who is not you looks at what you made\. Hand in at least one exhibit, or an address to look at in "links"\.$/m);
  assert.match(brief, /^ "links": \["<an address to look at>"\],$/m);
  fs.writeFileSync(path.join(wt, 'proto.html'), '<p>proto</p>\n');
  const none = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' } }) });
  assert.equal(none.code, 1);
  assert.match(none.err, /B1 is shown, not merged, and its report gives nothing to look at/);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'open the link' } }, links: ['http://example.test/proto'] }) });
  assert.match(out, /^B1 shown: its work stays where it was done, to look at: http:\/\/example\.test\/proto; nothing was merged into main · 1 checking$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.equal(git(e.dir, 'for-each-ref', '--format=%(refname)', 'refs/heads'), branches);
  assert.deepEqual(landings(e), []);
  assert.equal(fs.readFileSync(path.join(wt, 'proto.html'), 'utf8'), '<p>proto</p>\n');
  const show = e.ok(['show', '1']);
  assert.match(show, /^result: show$/m);
  assert.match(show, /someone who is not its author looks at what it shows/);
  assert.equal(e.json(['show', '1']).column, 'checking');
  assert.match(e.run(['see', '1', '--note', 'x', '--by', 'w1']).err, /w1 worked card 1: someone else looks/);
  e.ok(['see', '1', '--note', 'it reads well', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'checking');
  e.ok(['tick', '1', '--words', 'I like it']);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
}));

test('record: the worker gets no copy of the target or of the branch --on names; a report with no document, exhibit or found card is refused; the document is recorded and nothing lands', withEnv({}, (e) => {
  setup(e, 'node -e "process.exit(1)"');
  git(e.dir, 'branch', 'collective');
  const tip = git(e.dir, 'rev-parse', 'main');
  const trees = () => git(e.dir, 'worktree', 'list', '--porcelain');
  const before = trees();
  e.ok(['add', 'analyse the flow', '--result', 'record', '--c', '[see] read', '--words', 'w']);
  e.ok(['add', 'look at the collective branch', '--result', 'record', '--on', 'collective', '--c', '[see] read', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  assert.equal(trees(), before);
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /^You carry batch B1 on the board "g"\. Work in .*, the board's folder\. This is a matter: /m);
  assert.match(brief, /^Result: record only\. Hand in a document/m);
  assert.match(brief, /"proof": "…", "doc": "…"/);
  const none = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' } }) });
  assert.equal(none.code, 1);
  assert.match(none.err, /B1 is only recorded, and its report records nothing: hand in a document/);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'the document', doc: '# The flow\nThree steps.' } } }) });
  assert.match(out, /^B1 recorded: nothing was merged into main · 1 checking$/m);
  assert.equal(e.ok(['show', '1', '--doc']).trim(), '# The flow\nThree steps.');
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.deepEqual(landings(e), []);
  e.ok(['see', '1', '--note', 'read it', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'done');
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  assert.equal(trees(), before);
  assert.match(e.ok(['brief', 'B2'], { cwd: wt2 }), /The card names the branch collective: read it with git, and check nothing out\./);
  const wrong = e.run(['report', 'B1', '-'], { cwd: wt2, input: '{}' });
  assert.equal(wrong.code, 1);
  e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { 2: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'the branch lacks a test', plain: 'A part of the shared work has no check, so a break there goes unseen.', kind: 'idea' }] }) });
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.match(e.run(['report', 'B9', '-'], { cwd: e.dir, input: '{}' }).err, /there is no batch B9/);
}));

test('a merge batch refuses a document in its report, and a review the class asks for comes before a show is kept', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'a merged card', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'a critical prototype', '--class', 'critical', '--result', 'show', '--c', '[see] ok', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'x.txt', 'x\n', '1: x');
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', doc: 'no' } } }) });
  assert.equal(r.code, 1);
  assert.match(r.err, /card 1: a document comes in the report only from a batch whose result is record; B1's is merge/);
  e.ok(['cancel', 'B1', '--why', 'next']);
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  fs.writeFileSync(path.join(wt2, 'p.html'), 'p\n');
  const out = e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { 2: 'done' }, links: ['http://example.test/p'] }) });
  assert.match(out, /^B2 reported: waits for a review\./m);
  assert.ok(!e.events().some((x) => x.do === 'batch.land'));
}));

test('with deliver pr, a show that waits on a card in an open pull request stands on no branch and makes no pull request of its own', withEnv({}, (e) => {
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  setup(e);
  e.ok(['set', 'deliver', 'pr', '--words', 'through pull requests']);
  e.ok(['add', 'the screen', '--c', '[see] ok', '--area', 'ui', '--words', 'w']);
  e.ok(['add', 'a prototype on the screen', '--after', '1', '--result', 'show', '--c', '[see] ok', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'screen.txt', 'screen\n', '1: screen');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const out = e.ok(['dispatch', '2']);
  assert.doesNotMatch(out, /stands on|pull request/);
  assert.ok(!fs.existsSync(path.join(wtOf(out), 'screen.txt')));
  assert.doesNotMatch(e.ok(['brief', 'B2'], { cwd: wtOf(out) }), /This batch's pull request goes into/);
}));

test('a matter gets no copy to keep: a report from its folder makes no branch and no worktree', withEnv({}, (e) => {
  setup(e);
  const state = () => [git(e.dir, 'worktree', 'list', '--porcelain'), git(e.dir, 'for-each-ref', '--format=%(refname)', 'refs/heads')];
  const before = state();
  e.ok(['add', 'analyse', '--result', 'record', '--c', '[see] ok', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(wt, 'notes.md'), 'n\n');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', doc: 'd' } } }) });
  assert.deepEqual(state(), before);
  assert.ok(fs.existsSync(path.join(wt, 'notes.md')));
}));

test("cancel of a matter leaves what was written in the board's folder", withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'analyse', '--result', 'record', '--c', '[see] ok', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(wt, 'analysis.md'), 'so far\n');
  assert.doesNotMatch(e.ok(['cancel', 'B1', '--why', 'no']), /worktree/);
  assert.ok(fs.existsSync(path.join(wt, 'analysis.md')));
}));

test('cancel of a batch keeps a copy that holds uncommitted work and names it', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(wt, 'notes.md'), 'so far\n');
  assert.match(e.ok(['cancel', 'B1', '--why', 'no']), /^the worktree .* and the branch .* stay: they hold uncommitted changes in notes\.md$/m);
  assert.ok(fs.existsSync(path.join(wt, 'notes.md')));
}));
