import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';

const PERSON = 'Alice Smith';
const AT = '2026-01-02T10:00:00Z';
const words = ['--words', 'ok'];
const waits = (e, item) => e.json(['owner']).waits.find((w) => w.item === item);
const listed = (e) => e.json(['owner']).waits.map((w) => w.item);
const pickOf = (w, code) => w.shown.options.findIndex((o) => o.code === code) + 1;
const say = (e, w, code, print = w.print, who = ['--person', PERSON, '--at', AT]) => {
  const r = e.run(['say', w.item, '--print', print, '--pick', String(pickOf(w, code)), ...who, '--json']);
  return { exit: r.code, ...JSON.parse(r.out) };
};
const written = (e, name, value) => {
  const file = path.join(e.dir, name);
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  return file;
};

const STEPS = [
  { text: 'Open the page of the bank.', link: 'https://bank.example/login' },
  { text: 'Run the export.', copy: 'bank export --all' },
  { text: 'Keep the file.' },
];

test('a task only the owner can do is shown to him with its steps, up to 20, each with a command to copy or an address to open where it has one', withEnv({ git: false }, (e) => {
  e.board('g');
  const file = written(e, 'parts.json', { context: 'Only you can sign in.', steps: STEPS, leads: 'The rate is checked today.', weight: 2, stands: 'The price list waits.', by: '2999-01-01T10:00+01:00', permanent: false });
  const task = e.matter('call the bank', ['--for', 'owner', '--plain', 'Only you have the number.', '--parts', file, '--c', '[owner] the rate is agreed']);
  const item = String(task);
  const shown = waits(e, item).shown;
  assert.deepEqual(shown.steps, [
    { text: STEPS[0].text, copy: null, link: STEPS[0].link },
    { text: STEPS[1].text, copy: STEPS[1].copy, link: null },
    { text: STEPS[2].text, copy: null, link: null },
  ]);
  assert.deepEqual([shown.context, shown.weight, shown.stands, shown.by, shown.permanent], ['Only you can sign in.', 2, 'The price list waits.', '2999-01-01T10:00+01:00', false]);
  assert.equal(shown.options[pickOf(waits(e, item), 'done') - 1].leads, 'The rate is checked today.');
  for (const text of [e.ok(['owner']), e.ok(['show', item])]) {
    assert.match(text, /step 1: Open the page of the bank\.\n\s+to open: https:\/\/bank\.example\/login/);
    assert.match(text, /step 2: Run the export\.\n\s+to copy: bank export --all/);
  }
  assert.equal(e.json(['show', item]).parts.steps.length, 3);

  const refused = (parts, what) => {
    const r = written(e, 'bad.json', parts);
    let out;
    assert.equal(e.wrote(() => { out = e.run(['edit', item, '--parts', r, ...words]); }), false);
    assert.notEqual(out.code, 0);
    assert.match(out.err, what);
  };
  refused({ steps: Array.from({ length: 21 }, () => ({ text: 'x' })), context: 'a'.repeat(12_001) }, /there are 21, at most 20.*|12001 characters, at most 12000/);
  refused({ steps: [{ text: 'a'.repeat(601), copy: 'b'.repeat(2001), link: 'http://plain.example' }] }, /601 characters, at most 600.*2001 characters, at most 2000|no https address/);
  refused({ leads: 'a'.repeat(201) }, /201 characters, at most 200/);
  refused({ files: [{ file: '1/a.png', goes_out: true }] }, /leaves with no text/);

  const w = waits(e, item);
  const first = say(e, w, 'done');
  assert.deepEqual([first.exit, first.said.person, first.said.at, first.said.pick], [0, PERSON, AT, pickOf(w, 'done')]);
  assert.ok(!listed(e).includes(item));
  assert.equal(e.json(['show', item]).column, 'done');
  let again;
  assert.equal(e.wrote(() => { again = say(e, w, 'done'); }), false);
  assert.deepEqual([again.code, again.said.pick], ['answered', pickOf(w, 'done')]);
}));

test('a text that waits for the owner\'s yes stands on owner whole with its place and addressee, and his yes through say or in the chat holds for exactly that text and the files that go with it', withEnv({ git: false }, (e) => {
  e.board('g');
  const matter = e.matter('tell the supplier', ['--plain', 'The supplier learns the price.', '--c', '[see] the letter is clear']);
  for (const [name, body] of [['offer.pdf', 'offer'], ['offer v2.pdf', 'newer offer'], ['chart.png', 'chart']]) e.ok(['exhibit', String(matter), written(e, name, body), '--caption', name]);
  const parts = written(e, 'parts.json', { context: 'The price rose.', details: 'word '.repeat(20), files: [{ file: `${matter}/offer.pdf`, goes_out: true }, `${matter}/chart.png`], weight: 1, stands_short: 'the price', leads: 'The letter goes out.' });
  e.ok(['duty', 'add', String(matter), 'Dear Anna, the price is 12.50.', '--place', 'e-mail', '--to', 'Anna Nowak', '--parts', parts]);
  const first = waits(e, 'O1');
  assert.deepEqual(first.shown.agree, { text: 'Dear Anna, the price is 12.50.', place: 'e-mail', to: 'Anna Nowak' });
  assert.deepEqual(first.shown.files.map((f) => [f.name, f.goes_out]), [['offer.pdf', true], ['chart.png', false]]);
  assert.deepEqual([first.shown.context, first.shown.weight, first.shown.stands_short], ['The price rose.', 1, 'the price']);
  assert.match(e.ok(['owner']), /file \d+\/offer\.pdf \(offer\.pdf\): goes out with the text/);
  assert.match(e.ok(['show', 'O1']), /file \d+\/chart\.png \(chart\.png\): only to look at/);
  assert.equal(e.json(['show', 'O1']).parts.files.length, 2);

  const yes = say(e, first, 'approve');
  assert.deepEqual([yes.exit, yes.said.person, yes.said.at, yes.said.pick], [0, PERSON, AT, pickOf(first, 'approve')]);
  assert.equal(e.json(['show', 'O1']).stage, 'agreed');
  assert.ok(!listed(e).includes('O1'));
  assert.equal(say(e, first, 'approve').code, 'answered');

  // only a file that is looked at, and the context, leave the yes; a file that goes out takes it back
  e.ok(['duty', 'edit', 'O1', '--parts', written(e, 'p2.json', { context: 'Said otherwise.', files: [{ file: `${matter}/offer.pdf`, goes_out: true }] })]);
  assert.equal(e.json(['show', 'O1']).stage, 'agreed');
  e.ok(['duty', 'edit', 'O1', '--parts', written(e, 'p3.json', { files: [{ file: `${matter}/offer v2.pdf`, goes_out: true }] })]);
  assert.equal(e.json(['show', 'O1']).stage, 'waits');
  const second = waits(e, 'O1');
  assert.equal(say(e, second, 'approve', first.print).code, 'changed');
  e.ok(['duty', 'agree', 'O1', '--read', e.json(['show', 'O1']).read, ...words]);
  assert.equal(e.json(['show', 'O1']).stage, 'agreed');
  assert.equal(say(e, second, 'approve').code, 'answered');
  e.ok(['duty', 'edit', 'O1', 'Dear Anna, the price is 13.']);
  assert.equal(e.json(['show', 'O1']).stage, 'waits');
  e.ok(['duty', 'edit', 'O1', '--parts', written(e, 'p4.json', { files: [`${matter}/offer v2.pdf`] })]);
  assert.equal(say(e, waits(e, 'O1'), 'drop').exit, 0);
  assert.equal(e.json(['show', 'O1']).stage, 'dropped');
}));
