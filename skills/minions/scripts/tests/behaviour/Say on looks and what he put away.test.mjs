import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, git, wtOf } from '../board.mjs';
import { asked, boardOn, say } from '../Say kit.mjs';

const PLAIN = 'Without it you lose an afternoon.';

const filed = (e, args) => Number(e.ok(['add', ...args]).match(/^(?:filed )?(\d+) /m)[1]);
const matter = (e, title) => filed(e, [title, '--result', 'record', '--c', '[see] ok', '--plain', PLAIN]);
const proposed = (e, title, from) => filed(e, [title, '--kind', 'requirement', '--from', String(from), '--c', '[see] it holds', '--plain', PLAIN]);
const waiting = (e) => e.json(['owner']).waits;
const item = (e, name) => waiting(e).find((w) => w.item === String(name));
const show = (e, no) => e.json(['show', String(no)]);
const codes = (w) => w.shown.options.map((o) => o.code);
const pickOf = (w, code) => codes(w).indexOf(code) + 1;

// a finished result to look at, reviewed by somebody who did not make it
function toLookAt(e) {
  e.ok(['set', 'review.standard', 'before', '--words', 'w']);
  const no = filed(e, ['a prototype of the screen', '--result', 'show', '--c', '[see] it reads well', '--plain', 'A first look at the new screen.', '--words', 'w']);
  const out = e.ok(['dispatch', String(no)]);
  const wt = wtOf(out);
  const batch = out.match(/\bB\d+\b/)[0];
  fs.writeFileSync(path.join(wt, 'proto.html'), '<p>proto</p>\n');
  e.ok(['report', batch, '-'], { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: 'open the link' } }, links: ['http://example.test/proto'] }) });
  assert.equal(item(e, no), undefined, 'nobody but its author has looked at it yet');
  const review = e.ok(['review', batch]);
  const [name] = review.match(/\bV\d+\b/);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${name}.json`), JSON.stringify({ findings: [], covered: 'proto.html', not_covered: 'nothing else' }));
  e.ok(['verdict', name, '--code', review.match(/--code ([a-z0-9]+)/)[1]]);
  return no;
}

// a pull request of one card that only the owner can merge
function toMerge(e) {
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.board('g', ['--words', 'go', '--local', ...e.passing()]);
  e.ok(['set', 'deliver', 'pr', '--words', 'w']);
  const page = e.card('a page', '[run] green');
  const wt = wtOf(e.ok(['dispatch', String(page)]));
  commitFile(wt, 'page.txt', 'the page\n', `${page}: page`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes']);
  return page;
}

test('a finished result stands on his list with its address, he puts it off or says he has looked, and his look leaves the list and is all that say records', withEnv({}, (e) => {
  e.board('g', ['--words', 'go', ...e.passing()]);
  const m = boardOn(e);
  const no = toLookAt(e);
  const w = item(e, no);
  assert.deepEqual([w.kind, codes(w), w.shown.links], ['look', ['looked', 'not_yet'], ['http://example.test/proto']]);
  assert.ok(e.ok(['owner']).includes(`he answers an agent with: ${no}: 1 · ${no}: 2`));

  const off = say(m, w, 2);
  assert.deepEqual([off.exit, off.said?.pick, off.said?.ends], [0, 2, false], JSON.stringify(off));
  assert.deepEqual([item(e, no).print, item(e, no).now.later.person], [w.print, 'Anna Nowak']);
  assert.match(e.ok(['owner']), /^waiting on you: nothing$/m);

  const before = show(e, no);
  const looked = say(m, w, 1);
  assert.deepEqual([looked.exit, looked.said?.pick, looked.said?.ends], [0, 1, true], JSON.stringify(looked));
  assert.equal(item(e, no), undefined);
  const after = show(e, no);
  assert.deepEqual([after.column, after.mark, after.title], [before.column, before.mark, before.title]);
  assert.deepEqual([say(m, w, 1).code, say(m, w, 1).said], ['answered', looked.said]);
}));

test('a pull request only he can merge has its address and one option, which puts it off, and say never merges it', withEnv({}, (e) => {
  toMerge(e);
  const m = boardOn(e);
  const w = item(e, 'B1');
  assert.deepEqual([w.kind, codes(w), w.shown.links], ['merge', ['not_yet'], ['https://forge.example/pull/1']]);
  assert.ok(e.ok(['owner']).includes('he answers an agent with: B1: 1'));
  for (const item of ['B99', 'C99', 'X99', '99']) assert.equal(say(m, { ...w, item }, 1).code, 'bad-call', item);
  assert.equal(say(m, w, 2).code, 'bad-call');
  const off = say(m, w, 1);
  assert.deepEqual([off.exit, off.said?.pick, off.said?.ends], [0, 1, false], JSON.stringify(off));
  assert.deepEqual([item(e, 'B1').print, say(m, w, 1).code], [w.print, 'answered']);
  assert.equal(show(e, 'B1').landed ?? null, null);
}));

test('a matter and a requirement he put away stay in owner --json with since when and why, are printed apart and uncounted, and one answer takes, approves or drops them from there', withEnv({}, (e) => {
  e.board('g');
  const m = boardOn(e);
  const top = e.leaf('it sends mail', '[see] ok');
  const things = [[matter(e, 'tidy the shelf'), 'take', 'ready'], [matter(e, 'paint the door'), 'drop', 'dropped'], [proposed(e, 'it sends news', top), 'approve', 'agreed'], [proposed(e, 'it sends offers', top), 'drop', 'dropped']];
  const seen = things.map(([no]) => item(e, no));
  const away = seen.map((w) => say(m, w, pickOf(w, 'put_away')));
  assert.deepEqual(away.map((r) => r.said?.ends), [false, false, false, false], JSON.stringify(away));
  for (const w of seen) {
    const now = item(e, w.item);
    assert.equal(now.print, w.print);
    assert.deepEqual([now.now.later.person, now.now.later.until, now.now.later.why], ['Anna Nowak', null, null]);
    assert.ok(now.now.later.since);
  }
  const list = e.ok(['owner']);
  assert.match(list, /^waiting on you: nothing$/m);
  assert.match(list, new RegExp(`put off by you:[\\s\\S]*- ${things[0][0]} tidy the shelf · put away on `));
  assert.doesNotMatch(e.ok(['next']), /what waits on the owner/);
  things.forEach(([no, code, column], i) => {
    const answer = say(m, seen[i], pickOf(seen[i], code));
    assert.deepEqual([answer.exit, answer.said?.pick, answer.said?.ends], [0, pickOf(seen[i], code), true], JSON.stringify(answer));
    assert.deepEqual([show(e, no).column, item(e, no)], [column, undefined]);
  });

  const said = matter(e, 'sweep the floor');
  e.ok(['defer', String(said), '--why', 'after the holidays', '--words', 'after the holidays']);
  assert.deepEqual([item(e, said).now.later.person, item(e, said).now.later.why], [null, 'after the holidays']);
  e.ok(['accept', String(said), '--words', 'yes']);
  assert.deepEqual([show(e, said).column, item(e, said)], ['ready', undefined]);
  const byAgent = matter(e, 'wash the car');
  e.ok(['defer', String(byAgent), '--why', 'no car']);
  assert.equal(item(e, byAgent), undefined, 'what an agent parked is not his putting away');
}));

test('every kind that waits is shown with the same fields, null where one says nothing, and each answer says whether it ends the thing', withEnv({}, (e) => {
  const page = toMerge(e);
  const m = boardOn(e);
  const top = e.leaf('it sends mail', '[see] ok');
  const under = Number(e.ok(['add', 'it sends bills', '--kind', 'requirement', '--from', String(top), '--c', '[see] ok', '--plain', PLAIN, '--words', 'yes']).match(/^(\d+) /m)[1]);
  const look = toLookAt(e);
  const tidy = matter(e, 'tidy the shelf');
  const news = proposed(e, 'it sends news', top);
  const sign = filed(e, ['sign the form', '--for', 'owner', '--plain', PLAIN, '--why', 'only you can']);
  const held = e.matter('announce it', ['--plain', PLAIN]);
  e.ok(['duty', 'add', String(held), 'It is out.', '--place', 'the channel', '--to', 'the team']);
  const q = asked(m);
  e.ok(['prune', String(under), 'bills by post', '--why', 'nobody reads them']);
  e.ok(['decide', 'Bills are in euro.', '--scope', 'all', '--words', 'in euro']);
  const rules = e.json(['list', 'decisions']).decisions;
  e.ok(['decide', 'Bills are in dollars.', '--replaces', rules.at(-1).label, '--scope', 'all']);
  const all = waiting(e);
  const kinds = all.map((w) => w.kind);
  assert.deepEqual([...new Set(kinds)].toSorted(), ['change', 'idea', 'look', 'merge', 'pruning', 'question', 'requirement', 'task', 'text'], JSON.stringify(kinds));
  const form = { wait: Object.keys(all[0]), shown: Object.keys(all[0].shown), now: Object.keys(all[0].now), option: Object.keys(all[0].shown.options[0]) };
  for (const w of all) {
    const name = `${w.kind} ${w.item}`;
    assert.deepEqual({ wait: Object.keys(w), shown: Object.keys(w.shown), now: Object.keys(w.now) }, { wait: form.wait, shown: form.shown, now: form.now }, name);
    for (const o of w.shown.options) assert.deepEqual(Object.keys(o), form.option, name);
    for (const [field, value] of Object.entries(w.shown)) assert.notEqual(value, undefined, `${name} ${field}`);
    assert.equal(!!w.shown.agree, w.kind === 'text' && w.item === 'O1', name);
    assert.equal(!!w.shown.approves, ['change', 'pruning', 'idea', 'requirement', 'task'].includes(w.kind), name);
  }
  assert.ok(all.some((w) => w.item === q.item));
  assert.equal(all.find((w) => w.kind === 'merge').now.holds.length, 1);
  assert.ok(page && look && tidy && news && sign);

  const ends = { approve: true, drop: true, not_mine: true, looked: true, done: true, take: true, not_yet: false, put_away: false };
  for (const w of all) {
    const first = codes(w)[0];
    const r = say(m, w, 1);
    assert.equal(r.exit, 0, `${w.kind} ${JSON.stringify(r)}`);
    assert.equal(r.said.ends, w.kind === 'task' ? false : first ? ends[first] : true, w.kind);
    assert.deepEqual(Object.keys(r.said), ['person', 'at', 'print', 'pick', 'words', 'files', 'signed', 'read', 'refused', 'taken', 'used', 'done', 'ends'], w.kind);
  }
}));
