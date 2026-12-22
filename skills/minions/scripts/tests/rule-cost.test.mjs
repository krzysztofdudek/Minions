import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, parts } from './helpers.mjs';
import { nowIso } from '../lib/util.mjs';

const DAY = 24 * 3600 * 1000;

// A command reads the real clock, also when a separate process runs it, so the days of this test are written into the record instead:
// the events a command wrote since the last stamp take the day given.
function dayStamper(e, base) {
  const dir = path.join(e.dir, '.minions', 'events');
  const newest = () => Math.max(0, ...e.events().map((x) => x.n));
  let seen = newest();
  return (days) => {
    const at = nowIso(new Date(base + days * DAY));
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
      const file = path.join(dir, f);
      const lines = fs.readFileSync(file, 'utf8').split('\n').map((line) => {
        const ev = line.trim() ? JSON.parse(line) : null;
        return ev && ev.n > seen ? JSON.stringify({ ...ev, at }) : line;
      });
      fs.writeFileSync(file, lines.join('\n'));
    }
    seen = newest();
  };
}

test('health shows what the requirement rule costs against the week before: questions to the owner per day, the time from a finding to Ready, and texts the intake adds beside those his words agree', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices are built', '--c', '[see] an invoice shows', '--words', 'build invoices']);
  const dayOf = dayStamper(e, Date.now());

  e.ok(['ask', '--scope', 'once', 'which colour?', ...parts({ options: ['gold', 'bone'], meanwhile: 'gold' })]);
  e.ok(['ask', '--scope', 'once', 'which size?', ...parts({ options: ['small', 'large'], meanwhile: 'small' })]);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] the tax shows', '--words', 'they must show the tax']);
  e.ok(['add', 'the total is wrong', '--kind', 'defect', '--caused-by', '1', '--plain', 'The owner would see a wrong total.']);
  dayOf(-10);
  e.ok(['accept', '3', '--words', 'fix it']);
  dayOf(-9);

  e.ok(['ask', '--scope', 'once', 'which font?', ...parts({ options: ['serif', 'sans'], meanwhile: 'serif' })]);
  e.ok(['add', 'the date is wrong', '--kind', 'defect', '--caused-by', '1', '--plain', 'The owner would see a wrong date.']);
  dayOf(-3);
  e.ok(['accept', '4', '--words', 'fix that too']);
  dayOf(-1);

  const h = e.json(['health']).rule_cost;
  assert.equal(h.since, null, 'with no moment the rule took hold, the last week is read beside the week before it');
  assert.equal(h.now.questions, 1);
  assert.equal(h.before.questions, 2);
  assert.equal(h.now.questionsPerDay, 0.1);
  assert.equal(h.before.questionsPerDay, 0.3);
  assert.equal(h.now.findingToReadyHours, 48, 'a finding filed and taken into Ready two days later');
  assert.equal(h.before.findingToReadyHours, 24);
  assert.equal(h.before.perWeek.words, 1, 'the requirement his words agreed counts beside the intake');
  assert.equal(h.now.perWeek.words, 0);
  assert.equal(h.now.perWeek.intake, 0);
  assert.equal(h.now.perWeek.session, 0, 'texts written to close a listed entry are counted apart');
  assert.deepEqual(h.rose, ['finding to Ready'], 'a measure that rose against the week before is named');

  const text = e.ok(['health']);
  assert.match(text, /^what the requirement rule costs: questions 0\.1\/day \(0\.3\) · finding to Ready 2 days \(24 h\) · intake 0\/week beside his words 0\/week \(0 and 1\) · closing listed entries 0\/week \(0\), against the week before the last · rose against the week before: finding to Ready {3}→ .* health rule-cost$/m);
  const detail = e.json(['health', 'rule-cost']).items.map((x) => x.text);
  assert.deepEqual(detail, [
    'questions to the owner per day: 0.1 in the last week · 0.3 the week before',
    'time from a finding to Ready (median): 2 days · 24 h the week before',
    'added per week by the intake: 0 (the week before 0) · agreed by his words: 0 (1) · written from what the product does, to close a listed entry: 0 (0)',
  ]);
}));
