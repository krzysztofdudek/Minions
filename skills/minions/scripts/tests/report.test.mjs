import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, probeScript } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('report from stdin files found cards with probes, copies exhibits, keeps notes; refuses uncommitted work', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'page', '--c', '[see] looks right', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(wt, 'loose.txt'), 'x');
  const dirty = e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(dirty.code, 1);
  assert.match(dirty.err, /B1 has uncommitted changes: loose.txt\ndo: commit them in .*, then minions report B1 --done all$/m);
  fs.mkdirSync(path.join(wt, 'shots'));
  fs.writeFileSync(path.join(wt, 'shots', 'pin.png'), 'png');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: page');
  const fail = probeScript(e, 'f.mjs', 'process.exit(1)\n');
  const input = JSON.stringify({
    cards: { 1: { state: 'done', proof: 'shots/pin.png' } }, not_covered: 'mobile',
    found: [{ breaks: { card: 1, quote: 'looks right' }, plain: 'The owner would lose time.', title: 'header overlaps', why: 'on small screens', kind: 'defect', area: 'ui', probe: fail }, { criteria: ['[see] it is settled'], breaks: { card: 1, quote: 'looks right' }, plain: 'The owner would lose time.', title: 'dark mode', kind: 'idea' }],
    exhibits: [{ card: 1, path: 'shots/pin.png', caption: 'the pin' }],
    notes: { ui: 'pages live in shots/' },
  });
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input });
  assert.match(out, /filed 2 ideas \(waits for the owner: minions accept 2 --words "…"\) · 3 ideas/);
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [2, 3]);
  assert.match(out, /P1 registered: red now/);
  assert.match(out, /B1 landed at/);
  assert.ok(fs.existsSync(path.join(e.dir, '.minions', 'local', 'exhibits', '1', 'pin.png')));
  assert.match(e.ok(['show', '1']), /exhibit: 1\/pin.png \(the pin\)/);
  assert.equal(e.json(['show', '1']).column, 'checking');
  e.ok(['add', 'next page', '--c', '[see] ok', '--area', 'ui', '--words', 'w']);
  const wt2 = wtOf(e.ok(['dispatch', '4']));
  assert.match(e.ok(['brief', 'B2'], { cwd: wt2 }), /## What earlier workers left about this area\nui: pages live in shots\//);
}));

test('a busy target checkout keeps the batch reported; a cancel with commits removes the branch and keeps the commit on a ref; a shared board closes for writes', withEnv({}, (e) => {
  e.ok(['init', 'g', '--shared', '--words', 'go']);
  e.ok(['add', 'touch readme', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'README.md', 'batch\n', '1: readme');
  fs.writeFileSync(path.join(e.dir, 'README.md'), 'local edit\n');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 green, not landed: uncommitted changes in .* overlap the landing \([0-9a-f]{7} is kept\); when they are committed or put aside: minions land B1$/m);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  assert.equal(fs.readFileSync(path.join(e.dir, 'README.md'), 'utf8'), 'local edit\n');
  assert.equal(e.events().filter((x) => x.do === 'batch.fail').pop().kind, 'busy');
  git(e.dir, 'checkout', '--', 'README.md');
  assert.match(e.ok(['land', 'B1']), /B1 landed at/);
  e.ok(['add', 'keep', '--c', '[see] ok', '--area', 'b', '--words', 'w']);
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'k.txt', 'k\n', '2: k');
  assert.match(e.ok(['cancel', 'B2', '--why', 'later']), /^removed the worktree and the branch .*; its 1 commit is kept under refs\/keep\/[0-9a-f]{16}$/m);
  assert.ok(!fs.existsSync(wt2));
  assert.match(e.ok(['close', '--summary', 'enough', '--words', 'enough']), /the board is closed/);
  const r = e.run(['add', 'more', '--words', 'w']);
  assert.equal(r.code, 1);
  assert.match(r.err, /the board is closed/);
}));

test('a report is taken only from the checkout the batch lives in; a batch worked in place only from its place', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'mine', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'other', '--c', '[see] ok', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  const refused = (r, no, where) => {
    assert.equal(r.code, 1, r.all);
    assert.ok(r.err.includes(`B${no} lives in ${where}, on branch mine: `), r.err);
    assert.ok(r.err.includes(': its report is taken only from there'), r.err);
    assert.match(r.err, /^do: run .*minions report B\d .*in /m);
  };
  for (const cwd of [e.dir, wt2, e.base]) refused(e.run(['report', 'B1', '--done', 'all', '--note', 'n', '--root', e.dir], { cwd }), 1, wt);
  refused(e.run(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 1: 'done' } }) }), 1, wt);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  commitFile(wt, 'sub/a.txt', 'a\n', '1: a');
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'sub/a.txt'], { cwd: path.join(wt, 'sub') }), /B1 landed at/);
  e.ok(['add', 'in place', '--c', '[see] ok', '--area', 'c', '--words', 'w']);
  e.ok(['dispatch', '3', '--here']);
  const away = e.run(['report', 'B3', '--done', 'all', '--note', 'n'], { cwd: wt2 });
  assert.equal(away.code, 1, away.all);
  assert.ok(away.err.includes(`B3 is worked in place, in ${e.dir}: its report is taken only from there`), away.err);
  commitFile(e.dir, 'here.txt', 'h\n', '3: here');
  assert.match(e.ok(['report', 'B3', '--done', 'all', '--note', 'here.txt']), /B3 landed at/);
}));

test('in a plain folder a batch worked in place is reported from inside that folder', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'note', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '1', '--here']);
  const away = e.run(['report', 'B1', '--done', 'all', '--note', 'n', '--root', e.dir], { cwd: e.base });
  assert.equal(away.code, 1, away.all);
  assert.ok(away.err.includes(`B1 is worked in place, in ${e.dir}: its report is taken only from there`), away.err);
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'n']), /B1 finished by its report/);
}));

test('a found entry whose tags are one string is read as one tag', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'one', '--title', 'One', '--words', 'w']);
  e.ok(['add', 'a', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '1', '--here']);
  e.ok(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 1: 'done' }, found: [{ criteria: ['[see] it is settled'], breaks: { card: 1, quote: 'ok' }, plain: 'The owner would lose time.', title: 'seen on the way', tags: 'one' }] }) });
  assert.deepEqual(e.json(['list', 'cards']).cards.find((c) => c.title === 'seen on the way').tags, ['one']);
}));

test('a report with a found entry that is not well formed records nothing', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '1', '--here']);
  const good = { beyond: true, plain: 'The owner would lose time.', title: 'fine', criteria: ['[see] it is fine'] };
  const cases = [
    [{ plain: 'The owner would lose time.', title: 't' }, /found is a list/],
    ['t', /found is a list/],
    [[good, 'a title alone'], /found entry 2 is not an object/],
    [[good, null], /found entry 2 is not an object/],
    [[good, { why: 'no title' }], /found entry 2 has no title/],
    [[good, { plain: 'The owner would lose time.', title: '  ' }], /found entry 2 has no title/],
    [[good, { plain: 'The owner would lose time.', title: 't', why: ['x'] }], /found entry 2: why is one string/],
    [[good, { plain: 'The owner would lose time.', title: 't', area: 3 }], /found entry 2: area is one string/],
    [[good, { plain: 'The owner would lose time.', title: 't', probe: ['x'] }], /found entry 2: probe is one string/],
    [[good, { plain: 'The owner would lose time.', title: 't', class: 'huge' }], /found entry 2: class is routine, standard or critical/],
    [[good, { plain: 'The owner would lose time.', title: 't', kind: 'bug' }], /found entry 2: kind is task, defect, idea or requirement/],
    [[good, { plain: 'The owner would lose time.', title: 't', tags: { one: true } }], /found entry 2: tags are strings/],
    [[good, { plain: 'The owner would lose time.', title: 't', tags: [1] }], /found entry 2: tags are strings/],
    [[good, { plain: 'The owner would lose time.', title: 't', criteria: [{ by: 'see' }] }], /found entry 2: a criterion is a string/],
    [[good, { plain: 'The owner would lose time.', title: 't', c: 4 }], /found entry 2: a criterion is a string/],
  ];
  for (const [found, said] of cases) {
    const r = e.run(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 1: 'done' }, found }) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, said);
    assert.match(r.err, /^do: /m);
  }
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 1);
}));

test('a report whose exhibits or notes are not well formed records nothing', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '1', '--here']);
  const cases = [
    [{ exhibits: { card: 1, path: 'shot.png' } }, /exhibits is a list of entries/],
    [{ exhibits: [null] }, /exhibit entry 1 is not an object/],
    [{ exhibits: ['shot.png'] }, /exhibit entry 1 is not an object/],
    [{ exhibits: [{ card: 'one', path: 'shot.png' }] }, /exhibit entry 1: card is a card number/],
    [{ exhibits: [{ card: [1], path: 'shot.png' }] }, /exhibit entry 1: card is a card number/],
    [{ exhibits: [{ card: 1 }] }, /exhibit entry 1: path is one string/],
    [{ exhibits: [{ card: 1, path: ['shot.png'] }] }, /exhibit entry 1: path is one string/],
    [{ exhibits: [{ card: 1, path: 'shot.png', caption: 3 }] }, /exhibit entry 1: caption is one string/],
    [{ notes: 'pages live in shots/' }, /notes is a map from an area to one string/],
    [{ notes: ['pages live in shots/'] }, /notes is a map from an area to one string/],
    [{ notes: { ui: ['pages live in shots/'] } }, /the note for ui is one string/],
  ];
  for (const [extra, said] of cases) {
    const r = e.run(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 1: 'done' }, ...extra }) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, said);
    assert.match(r.err, /nothing is recorded/);
    assert.match(r.err, /^do: /m);
  }
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
  assert.equal(e.json(['show', 'B1']).state, 'open');
}));

test('an exhibit that names a folder is skipped with a line, and the report still lands', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'page', '--c', '[see] ok', '--area', 'ui', '--words', 'w']);
  e.ok(['dispatch', '1', '--here']);
  commitFile(e.dir, 'shots/pin.png', 'png\n', '1: page');
  const out = e.ok(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 1: 'done' }, exhibits: [{ card: 1, path: 'shots' }] }) });
  assert.match(out, /^exhibit shots is not a file in .+: skipped$/m);
  assert.match(out, /B1 landed/);
  assert.doesNotMatch(e.ok(['show', '1']), /^exhibit:/m);
}));

test('a card reported as stuck needs a note of at least three words, and that note becomes the question to the lead', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '1', '--here']);
  const cases = [
    [{ state: 'stuck' }, /card 1 is stuck with no note: its note is the question that stops the card, in at least 3 words/],
    [{ state: 'stuck', note: '  ' }, /card 1 is stuck with no note/],
    [{ state: 'stuck', note: '…' }, /card 1 is stuck with no note/],
    [{ state: 'stuck', note: 'Which price?' }, /card 1 is stuck with a note of 2 words/],
    ['stuck', /card 1 is stuck with no note/],
  ];
  for (const [card, said] of cases) {
    const r = e.run(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 1: card } }) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, said);
    assert.match(r.err, /nothing is recorded/);
    assert.match(r.err, /^do: /m);
  }
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  const question = 'Which price should the bundle show: the list price or the discount?';
  assert.match(e.ok(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 1: { state: 'stuck', note: question } } }) }), /card 1 waits in B1 on a question to the lead/);
  assert.equal(e.events().filter((x) => x.do === 'question').at(-1).text, question);
}));
