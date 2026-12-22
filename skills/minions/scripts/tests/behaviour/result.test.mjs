import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile } from '../board.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function setup(e, check = 'node -e 0') {
  e.board('g', ['--local', '--check', `fast=${check}`]);
}

// nothing but a landing runs a check on these boards
const runs = (e) => e.json(['list', 'runs']).runs;

test('--result is merge, show or record; --on goes with record; a batch never mixes them and proposals keep them apart', withEnv({}, (e) => {
  setup(e);
  const merged = String(e.card('a merged card', '[see] ok', ['--tag', 'feature:work']));
  const shownCard = String(e.matter('a prototype', ['--tag', 'feature:work', '--result', 'show', '--c', '[see] ok']));
  const recorded = String(e.matter('an analysis', ['--tag', 'feature:work', '--result', 'record', '--on', 'main', '--c', '[see] ok']));
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.match(e.run(['add', '--under', `${e.leaf('x')}.1`, '--result', 'ship', '--words', 'w']).err, /--result is merge, show or record, got ship/);
  assert.match(e.run(['add', 'y', '--result', 'show', '--on', 'main', '--words', 'w']).err, /--on names the branch a record is made from, so it goes with --result record/);
  const r = e.run(['dispatch', merged, shownCard, recorded]);
  assert.equal(r.code, 1);
  assert.match(r.err, new RegExp(`a batch never mixes where results go: merge for ${merged}, show for ${shownCard}, record for ${recorded}`));
  const next = e.ok(['next']);
  assert.match(next, new RegExp(`^\\d+\\. 1 ready card, no area: collisions are not checked · 3 cards +→ minions list cards ${merged} ${shownCard} ${recorded}$`, 'm'));
  const moves = e.json(['next']).moves.map((x) => x.cmd);
  for (const no of [merged, shownCard, recorded]) assert.ok(moves.some((c) => new RegExp(`dispatch ${no}$`).test(c)), `card ${no} is a move of its own in the JSON`);
  assert.match(e.ok(['show', recorded]), /^result: record from main$/m);
  assert.match(e.run(['edit', shownCard, '--result', 'merge', '--by', 'agentA']).err, new RegExp(`changing where the result of card ${shownCard} goes is the console's: this call comes from agentA`));
}));

test('show: no branch is made for the work, nothing is merged and no landing check runs; a report with nothing to look at is refused; someone not the author, and the owner for his criterion, finish it; his look and tick close the card', withEnv({}, (e) => {
  setup(e, 'node -e "process.exit(1)"');
  const card = String(e.matter('a prototype of the screen', ['--result', 'show', '--c', '[see] it reads well', '--c', '[owner] I like it']));
  const tip = git(e.dir, 'rev-parse', 'main');
  const branches = git(e.dir, 'for-each-ref', '--format=%(refname)', 'refs/heads');
  const wt = wtOf(e.ok(['dispatch', card]));
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /^Result: show: someone who is not you looks at what you made\. Hand in at least one exhibit, or an address to look at in "links"\.$/m);
  assert.match(brief, /^ "links": \["<an address to look at>"\],$/m);
  fs.writeFileSync(path.join(wt, 'proto.html'), '<p>proto</p>\n');
  const none = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: 'done' } }) });
  assert.equal(none.code, 1);
  assert.match(none.err, /B1 is shown, not merged, and its report gives nothing to look at/);
  assert.equal(e.json(['show', card]).column, 'doing', 'the refused report is not taken');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'open the link' } }, links: ['http://example.test/proto'] }) });
  assert.match(out, /^B1 shown: its work stays where it was done, to look at: http:\/\/example\.test\/proto; nothing was merged into main · 1 checking$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.equal(git(e.dir, 'for-each-ref', '--format=%(refname)', 'refs/heads'), branches);
  assert.deepEqual(runs(e), []);
  assert.equal(fs.readFileSync(path.join(wt, 'proto.html'), 'utf8'), '<p>proto</p>\n');
  const show = e.ok(['show', card]);
  assert.match(show, /^result: show$/m);
  assert.match(show, /someone who is not its author looks at what it shows/);
  assert.equal(e.json(['show', card]).column, 'checking');
  assert.match(e.run(['see', card, '--note', 'x', '--by', 'w1']).err, new RegExp(`w1 worked card ${card}: someone else looks`));
  e.ok(['see', card, '--note', 'it reads well', '--by', 'tester']);
  assert.equal(e.json(['show', card]).column, 'checking');
  e.ok(['tick', card, '--words', 'I like it']);
  assert.equal(e.json(['show', card]).column, 'done');
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
}));

test('record: the worker gets no copy of the target or of the branch --on names; a report with no document, exhibit or found card is refused; the document is recorded and nothing lands', withEnv({}, (e) => {
  setup(e, 'node -e "process.exit(1)"');
  git(e.dir, 'branch', 'collective');
  const tip = git(e.dir, 'rev-parse', 'main');
  const trees = () => git(e.dir, 'worktree', 'list', '--porcelain');
  const before = trees();
  const flow = String(e.matter('analyse the flow', ['--result', 'record', '--c', '[see] read']));
  const collective = String(e.matter('look at the collective branch', ['--result', 'record', '--on', 'collective', '--c', '[see] read']));
  const wt = wtOf(e.ok(['dispatch', flow]));
  assert.equal(trees(), before);
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /^You carry batch B1 on the board "g"\. Work in .*, the board's folder\. This is a matter: /m);
  assert.match(brief, /^Result: record only\. Hand in a document/m);
  assert.match(brief, /"proof": "…", "doc": "…"/);
  const none = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [flow]: 'done' } }) });
  assert.equal(none.code, 1);
  assert.match(none.err, /B1 is only recorded, and its report records nothing: hand in a document/);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [flow]: { state: 'done', proof: 'the document', doc: '# The flow\nThree steps.' } } }) });
  assert.match(out, /^B1 recorded: nothing was merged into main · 1 checking$/m);
  assert.equal(e.ok(['show', flow, '--doc']).trim(), '# The flow\nThree steps.');
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.deepEqual(runs(e), []);
  e.ok(['see', flow, '--note', 'read it', '--by', 'tester']);
  assert.equal(e.json(['show', flow]).column, 'done');
  const wt2 = wtOf(e.ok(['dispatch', collective]));
  assert.equal(trees(), before);
  assert.match(e.ok(['brief', 'B2'], { cwd: wt2 }), /The card names the branch collective: read it with git, and check nothing out\./);
  const wrong = e.run(['report', 'B1', '-'], { cwd: wt2, input: '{}' });
  assert.equal(wrong.code, 1);
  e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { [collective]: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'the branch lacks a test', plain: 'A part of the shared work has no check, so a break there goes unseen.' }] }) });
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.match(e.run(['report', 'B9', '-'], { cwd: e.dir, input: '{}' }).err, /there is no batch B9/);
}));

test('a merge batch refuses a document in its report, and a review the class asks for comes before a show is kept', withEnv({}, (e) => {
  setup(e);
  const merged = String(e.card('a merged card', '[see] ok'));
  const prototype = String(e.matter('a critical prototype', ['--class', 'critical', '--result', 'show', '--c', '[see] ok']));
  const wt = wtOf(e.ok(['dispatch', merged]));
  commitFile(wt, 'x.txt', 'x\n', `${merged}: x`);
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [merged]: { state: 'done', doc: 'no' } } }) });
  assert.equal(r.code, 1);
  assert.match(r.err, new RegExp(`card ${merged}: a document comes in the report only from a batch whose result is record; B1's is merge`));
  e.ok(['cancel', 'B1', '--why', 'next']);
  const wt2 = wtOf(e.ok(['dispatch', prototype]));
  fs.writeFileSync(path.join(wt2, 'p.html'), 'p\n');
  const out = e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { [prototype]: 'done' }, links: ['http://example.test/p'] }) });
  assert.match(out, /^B2 reported: waits for a review\./m);
  assert.notEqual(e.thing('B2').state, 'landed');
}));

test('with deliver pr, a show that waits on a card in an open pull request stands on no branch and makes no pull request of its own', withEnv({}, (e) => {
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  setup(e);
  e.ok(['set', 'deliver', 'pr', '--words', 'through pull requests']);
  const screen = String(e.card('the screen', '[see] ok', ['--area', 'ui']));
  const prototype = String(e.matter('a prototype on the screen', ['--after', screen, '--result', 'show', '--c', '[see] ok', '--area', 'ui']));
  const wt = wtOf(e.ok(['dispatch', screen]));
  commitFile(wt, 'screen.txt', 'screen\n', `${screen}: screen`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const out = e.ok(['dispatch', prototype]);
  assert.doesNotMatch(out, /stands on|pull request/);
  assert.ok(!fs.existsSync(path.join(wtOf(out), 'screen.txt')));
  assert.doesNotMatch(e.ok(['brief', 'B2'], { cwd: wtOf(out) }), /This batch's pull request goes into/);
}));

test('a matter gets no copy to keep: a report from its folder makes no branch and no worktree', withEnv({}, (e) => {
  setup(e);
  const state = () => [git(e.dir, 'worktree', 'list', '--porcelain'), git(e.dir, 'for-each-ref', '--format=%(refname)', 'refs/heads')];
  const before = state();
  const matter = String(e.matter('analyse', ['--result', 'record', '--c', '[see] ok']));
  const wt = wtOf(e.ok(['dispatch', matter]));
  fs.writeFileSync(path.join(wt, 'notes.md'), 'n\n');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [matter]: { state: 'done', doc: 'd' } } }) });
  assert.deepEqual(state(), before);
  assert.ok(fs.existsSync(path.join(wt, 'notes.md')));
}));

test("cancel of a matter leaves what was written in the board's folder", withEnv({}, (e) => {
  setup(e);
  const matter = String(e.matter('analyse', ['--result', 'record', '--c', '[see] ok']));
  const wt = wtOf(e.ok(['dispatch', matter]));
  fs.writeFileSync(path.join(wt, 'analysis.md'), 'so far\n');
  assert.doesNotMatch(e.ok(['cancel', 'B1', '--why', 'no']), /worktree/);
  assert.ok(fs.existsSync(path.join(wt, 'analysis.md')));
}));

test('cancel of a batch keeps a copy that holds uncommitted work and names it', withEnv({}, (e) => {
  setup(e);
  const card = String(e.card('a card', '[see] ok'));
  const wt = wtOf(e.ok(['dispatch', card]));
  fs.writeFileSync(path.join(wt, 'notes.md'), 'so far\n');
  assert.match(e.ok(['cancel', 'B1', '--why', 'no']), /^the worktree .* and the branch .* stay: they hold uncommitted changes in notes\.md$/m);
  assert.ok(fs.existsSync(path.join(wt, 'notes.md')));
}));
