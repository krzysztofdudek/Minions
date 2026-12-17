import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, wtOf } from './helpers.mjs';

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function reviewed(e) {
  e.ok(['init', 'g', '--words', 'go']);
  commitFile(e.dir, 'CHANGELOG.md', '# Changelog\n\n## Unreleased\n', 'changelog');
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--class', 'critical', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'right\n', 'totals');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt', changelog: 'fixed: Totals are right now.' } } }) });
  return codeOf(e.ok(['review', 'B1']));
}

const line = (e, no) => e.json(['show', String(no)]).changelog?.[0] ?? null;

test('a verdict with a line remark records card.changelog and no finding; changelog <card> works for the reviewer and the lead; nothing waits for the release because of it', withEnv({}, (e) => {
  const code = reviewed(e);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /is never a finding: write the line as it should read under "changelog" in the verdict/);
  assert.match(brief, /"changelog": \{"1": "fixed: <the line as it should read>"\}/);
  assert.doesNotMatch(brief, /nobody notices, is a finding/);

  const cards = e.events().filter((x) => x.do === 'card.add').length;
  inbox(e, 'V1', { changelog: { 1: 'fixed: A total on an invoice adds up to the cent.' }, findings: [], covered: 'totals.txt' });
  const out = e.ok(['verdict', 'V1', '--code', code]);
  assert.match(out, /^1 changelog: Fixed: A total on an invoice adds up to the cent\.$/m);
  assert.match(out, /^V1 approve: B1/m);
  const edits = e.events().filter((x) => x.do === 'card.changelog');
  assert.equal(edits.length, 1);
  assert.equal(edits[0].by, 'r1');
  assert.deepEqual([line(e, 1).group, line(e, 1).line], ['fixed', 'A total on an invoice adds up to the cent.']);
  const verdict = e.events().find((x) => x.do === 'review.verdict');
  assert.deepEqual(verdict.findings, []);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, cards, 'no card is filed for a remark');
  assert.doesNotMatch(e.ok(['release', '0.3.0', '--date', '2026-12-15']), /wait.? for the release/);
  assert.doesNotMatch(e.ok(['list', 'cards']), /waits for the release/);

  assert.match(e.ok(['changelog', '1', 'fixed: An invoice total adds up to the cent.'], { env: { MINIONS_BY: 'r1' } }), /^1 changelog: Fixed: An invoice total adds up to the cent\.$/m);
  assert.equal(line(e, 1).line, 'An invoice total adds up to the cent.');
  assert.match(e.ok(['changelog', '1', 'fixed: Every invoice total adds up to the cent.']), /^1 changelog: Fixed: Every invoice total adds up to the cent\.$/m);
  assert.equal(line(e, 1).line, 'Every invoice total adds up to the cent.');
}));

test('a finding that reads the changelog is refused with nothing recorded, and the verdict says where the remark goes', withEnv({}, (e) => {
  const code = reviewed(e);
  const before = e.events().length;
  inbox(e, 'V1', { findings: [{ title: 'the line is vague', plain: 'The release notes say little about what changed for you.', why: 'vague', where: 'CHANGELOG.md:3', blocks: false, about: 1, done: ['[see] the line says what changed'] }], covered: 'all' });
  const refused = e.run(['verdict', 'V1', '--code', code]);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /reads CHANGELOG\.md: a remark on a card's changelog line is no finding: write the line as it should read under "changelog" in the verdict/);
  assert.equal(e.events().length, before);

  inbox(e, 'V1', { findings: [{ title: 'the line is vague', plain: 'The release notes say little about what changed for you.', why: 'vague', blocks: false, about: 1, probe: 'grep -q cent CHANGELOG.md', done: ['[run] the line names the cent'] }], covered: 'all' });
  assert.equal(e.run(['verdict', 'V1', '--code', code]).code, 1);
  assert.equal(e.events().length, before);

  inbox(e, 'V1', { changelog: { 7: 'fixed: x' }, covered: 'all' });
  const outside = e.run(['verdict', 'V1', '--code', code]);
  assert.equal(outside.code, 1, outside.all);
  assert.match(outside.err, /"changelog" names card 7, which this review does not cover \(1\); nothing is recorded/);

  inbox(e, 'V1', { changelog: { 1: null }, covered: 'all' });
  assert.match(e.ok(['verdict', 'V1', '--code', code]), /^1 carries no changelog line$/m);
  assert.equal(line(e, 1), null);
}));

test("a verdict whose changelog line still holds the example's placeholder is refused with nothing recorded, and the card keeps its line", withEnv({}, (e) => {
  const code = reviewed(e);
  const example = e.ok(['brief', 'V1']).match(/"changelog": \{"1": "([^"]+)"\}/)[1];
  const before = e.events().length;
  for (const given of [example, 'fixed: <line>', 'added: Totals add up for <who meets the change>.']) {
    inbox(e, 'V1', { changelog: { 1: given }, findings: [], covered: 'totals.txt' });
    const refused = e.run(['verdict', 'V1', '--code', code]);
    assert.equal(refused.code, 1, refused.all);
    assert.match(refused.err, /the changelog line of card 1: the changelog line still holds the placeholder <[^>]+> from an example: write the line itself/);
    assert.equal(e.events().length, before);
    assert.equal(line(e, 1).line, 'Totals are right now.');
  }
  inbox(e, 'V1', { changelog: { 1: 'fixed: The `<details>` block of an invoice shows its total.' }, findings: [], covered: 'totals.txt' });
  assert.match(e.ok(['verdict', 'V1', '--code', code]), /^1 changelog: Fixed: The `<details>` block of an invoice shows its total\.$/m);
}));

test("after a verdict that rewrites a card's changelog line and sends the batch back, the worker's brief shows that line, and a report that leaves it out keeps it", withEnv({}, (e) => {
  const code = reviewed(e);
  const mine = 'A total on an invoice adds up to the cent.';
  inbox(e, 'V1', { changelog: { 1: `fixed: ${mine}` }, findings: [{ title: 'a total is still off by a cent', plain: 'A total on an invoice can still be off by one cent.', why: 'the rounding is unchanged', where: 'totals.txt:1', blocks: true, about: 1, kind: 'defect', difficulty: 'ordinary', done: ['[see] totals add up to the cent'], breaks: { card: 1, quote: 'totals add up' } }], covered: 'totals.txt', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', 'V1', '--code', code]), /V1 changes/);
  const wt = e.json(['show', 'B1']).worktree;
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), new RegExp(`^   changelog line now: Fixed: ${mine.replace(/\./g, '\\.')} \\(a report that leaves "changelog" out of this card keeps it\\)$`, 'm'));
  commitFile(wt, 'totals.txt', 'right to the cent\n', 'totals to the cent');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt' } } }) });
  assert.equal(line(e, 1).line, mine);
}));

test('a verdict gives a card with several lines as a list, and the card carries each line in its group', withEnv({}, (e) => {
  const code = reviewed(e);
  inbox(e, 'V1', { changelog: { 1: ['fixed: A total on an invoice adds up to the cent.', 'added: An invoice shows the cent of its total.'] }, findings: [], covered: 'totals.txt' });
  const out = e.ok(['verdict', 'V1', '--code', code]);
  assert.match(out, /^1 changelog: Fixed: A total on an invoice adds up to the cent\.$/m);
  assert.match(out, /^1 changelog: Added: An invoice shows the cent of its total\.$/m);
  assert.deepEqual(e.json(['show', '1']).changelog.map((x) => [x.group, x.line]), [['fixed', 'A total on an invoice adds up to the cent.'], ['added', 'An invoice shows the cent of its total.']]);
}));
