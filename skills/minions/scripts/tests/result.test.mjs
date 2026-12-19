import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile } from './helpers.mjs';
import { keepRef } from '../lib/git.mjs';

const boardLoop = (e) => e.events().find((x) => x.do === 'init').loop;

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function setup(e, check = 'node -e 0') {
  e.ok(['init', 'g', '--local', '--check', `fast=${check}`, '--words', 'go']);
}

const landings = (e) => e.events().filter((x) => x.do === 'run' && x.where === 'landing');

test('--result is merge, show or record; --on goes with record; a batch never mixes them and proposals keep them apart', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'a merged card', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'a prototype', '--result', 'show', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'an analysis', '--result', 'record', '--on', 'main', '--c', '[see] ok', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.match(e.run(['add', 'x', '--result', 'ship', '--words', 'w']).err, /--result is merge, show or record, got ship/);
  assert.match(e.run(['add', 'y', '--result', 'show', '--on', 'main', '--words', 'w']).err, /--on names the branch a record is made from, so it goes with --result record/);
  const r = e.run(['dispatch', '1', '2', '3']);
  assert.equal(r.code, 1);
  assert.match(r.err, /a batch never mixes where results go: merge for 1, show for 2, record for 3/);
  assert.match(e.run(['dispatch', '2', '--here']).err, /a batch in place cannot keep that apart from main/);
  const next = e.ok(['next']);
  assert.match(next, /^\d+\. 1 ready card, no area: collisions are not checked · 3 cards +→ minions list cards 1 2 3$/m);
  const moves = e.json(['next']).moves.map((x) => x.cmd);
  for (const no of [1, 2, 3]) assert.ok(moves.some((c) => new RegExp(`dispatch ${no}$`).test(c)), `card ${no} is a move of its own in the JSON`);
  assert.match(e.ok(['show', '3']), /^result: record from main$/m);
  assert.match(e.run(['edit', '2', '--result', 'merge', '--by', 'agentA']).err, /changing where the result of card 2 goes is the console's: this call comes from agentA/);
}));

test('show: the work is kept on a branch the card names, nothing is merged and no landing check runs; a report with nothing to look at is refused; someone not the author, and the owner for his criterion, finish it; done removes the branch unless the console keeps it', withEnv({}, (e) => {
  setup(e, 'node -e "process.exit(1)"');
  e.ok(['add', 'a prototype of the screen', '--result', 'show', '--c', '[see] it reads well', '--c', '[owner] I like it', '--words', 'w']);
  e.ok(['add', 'a second prototype', '--result', 'show', '--c', '[see] ok', '--words', 'w']);
  const tip = git(e.dir, 'rev-parse', 'main');
  const wt = wtOf(e.ok(['dispatch', '1']));
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /^Result: show, not merged: commit your work; the tool keeps it on a branch of its own for someone who is not you to look at, and merges nothing into main\. Hand in at least one exhibit, or an address to look at in "links"\.$/m);
  assert.match(brief, /^ "links": \["<an address to look at>"\],$/m);
  commitFile(wt, 'proto.html', '<p>proto</p>\n', '1: the prototype');
  const none = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' } }) });
  assert.equal(none.code, 1);
  assert.match(none.err, /B1 is shown, not merged, and its report gives nothing to look at/);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'open the link' } }, links: ['http://example.test/proto'] }) });
  const kept = out.match(/its work is kept on the branch (\S+?)[;,]/)[1];
  assert.match(out, /^B1 shown: its work is kept on the branch show-a-prototype-of-the-screen, to look at: http:\/\/example\.test\/proto; nothing was merged into main · 1 checking$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.deepEqual(landings(e), []);
  assert.equal(git(e.dir, 'show', `${kept}:proto.html`), '<p>proto</p>');
  assert.ok(!fs.existsSync(wt));
  const show = e.ok(['show', '1']);
  assert.match(show, new RegExp(`^result: show · kept on the branch ${kept}$`, 'm'));
  assert.match(show, /someone who is not its author looks at what it shows/);
  assert.equal(e.json(['show', '1']).column, 'checking');
  assert.match(e.run(['see', '1', '--note', 'x', '--by', 'w1']).err, /w1 worked card 1: someone else looks/);
  e.ok(['see', '1', '--note', 'it reads well', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'checking');
  assert.ok(git(e.dir, 'branch', '--list', kept));
  e.ok(['tick', '1', '--words', 'I like it']);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(git(e.dir, 'branch', '--list', kept), '');
  assert.match(e.ok(['show', 'B1']), new RegExp(`^B1 shown on the branch ${kept} \\(removed\\)`, 'm'));
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'b.html', 'b\n', '2: b');
  const out2 = e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { 2: 'done' }, exhibits: [{ card: 2, path: 'b.html' }] }) });
  const kept2 = out2.match(/its work is kept on the branch (\S+?)[;,]/)[1];
  assert.match(e.run(['keep', 'B2', '--by', 'agentA']).err, /keeping the branch of B2 is the console's: this call comes from agentA/);
  assert.match(e.ok(['keep', 'B2']), /the branch .* stays when its cards are done or dropped/);
  e.ok(['see', '2', '--note', 'ok', '--by', 'tester']);
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.ok(git(e.dir, 'branch', '--list', kept2));
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
}));

test('record: the worker gets a copy of the target, or of the branch --on names; a report with no document, exhibit or found card is refused; the document is recorded and nothing lands', withEnv({}, (e) => {
  setup(e, 'node -e "process.exit(1)"');
  git(e.dir, 'branch', 'collective');
  commitFile(e.dir, 'only-on-main.txt', 'm\n');
  const tip = git(e.dir, 'rev-parse', 'main');
  e.ok(['add', 'analyse the flow', '--result', 'record', '--c', '[see] read', '--words', 'w']);
  e.ok(['add', 'look at the collective branch', '--result', 'record', '--on', 'collective', '--c', '[see] read', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  assert.equal(git(wt, 'rev-parse', 'HEAD'), tip);
  assert.equal(git(wt, 'branch', '--show-current'), '');
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /^You carry batch B1 on the board "g"\. Work only in .*, a copy of main as it stands\./m);
  assert.match(brief, /^Result: record only: nothing you commit lands, and no commit is expected\. Hand in a document/m);
  assert.match(brief, /"proof": "…", "doc": "…"/);
  fs.writeFileSync(path.join(wt, 'scratch.md'), 'notes\n');
  const none = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' } }) });
  assert.equal(none.code, 1);
  assert.match(none.err, /B1 is only recorded, and its report records nothing: hand in a document/);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'the document', doc: '# The flow\nThree steps.' } } }) });
  assert.match(out, /^B1 recorded: nothing was merged into main · 1 checking$/m);
  assert.equal(e.ok(['show', '1', '--doc']).trim(), '# The flow\nThree steps.');
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.deepEqual(landings(e), []);
  assert.ok(!fs.existsSync(wt));
  e.ok(['see', '1', '--note', 'read it', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'done');
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  assert.equal(git(wt2, 'rev-parse', 'HEAD'), git(e.dir, 'rev-parse', 'collective'));
  assert.ok(!fs.existsSync(path.join(wt2, 'only-on-main.txt')));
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
  commitFile(wt2, 'p.html', 'p\n', '2: p');
  const out = e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { 2: 'done' }, links: ['http://example.test/p'] }) });
  assert.match(out, /^B2 reported: waits for a review\./m);
  assert.ok(!e.events().some((x) => x.do === 'batch.land'));
}));

test('with deliver pr, a show that waits on a card in an open pull request stands on its branch and says it makes no pull request of its own', withEnv({}, (e) => {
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
  assert.match(out, /B2 stands on B1, .*; its result is shown, so it makes no pull request/);
  assert.ok(fs.existsSync(path.join(wtOf(out), 'screen.txt')));
  assert.doesNotMatch(e.ok(['brief', 'B2']), /This batch's pull request goes into/);
}));

test('a record whose copy holds commits keeps the copy and says so', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'analyse', '--result', 'record', '--c', '[see] ok', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'notes.md', 'n\n', '1: notes');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', doc: 'd' } } }) });
  assert.match(out, /^1 commit in .* landed nowhere: a record lands no commit; that copy stays$/m);
  assert.ok(fs.existsSync(wt));
}));

test('cancel of a record removes its copy and says so, and keeps the commit of one that holds a commit on a ref', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'analyse', '--result', 'record', '--c', '[see] ok', '--words', 'w']);
  const empty = wtOf(e.ok(['dispatch', '1']));
  assert.ok(e.ok(['cancel', 'B1', '--why', 'no']).includes(`removed the worktree ${empty}`));
  assert.ok(!fs.existsSync(empty));
  const held = wtOf(e.ok(['dispatch', '1']));
  const notes = commitFile(held, 'notes.md', 'n\n', '1: notes');
  assert.ok(e.ok(['cancel', 'B2', '--why', 'no']).includes(`removed the worktree ${held}; its 1 commit is kept under refs/keep/`));
  assert.ok(!fs.existsSync(held));
  assert.match(git(e.dir, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/keep/'), new RegExp(`^${keepRef(boardLoop(e), 'B2-unlanded')} ${notes}$`, 'm'));
}));

test('cancel of a record keeps a copy that holds uncommitted work and names it', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'analyse', '--result', 'record', '--c', '[see] ok', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(wt, 'analysis.md'), 'so far\n');
  assert.ok(e.ok(['cancel', 'B1', '--why', 'no']).includes(`the worktree ${wt} stays: it holds uncommitted changes in analysis.md`));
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
