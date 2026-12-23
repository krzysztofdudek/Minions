import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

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
