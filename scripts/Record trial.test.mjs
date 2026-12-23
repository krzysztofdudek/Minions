import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import report, { FILE_ITSELF, TESTS, answer, judge, listedOf, outcomesIn } from './Record trial.mjs';
import { AREAS, ASKED, LIST, REASONS } from './Record trial list.mjs';
import { declarations, holdsByVariable } from './Run chosen tests.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = `${TESTS}cards.test.mjs`;
const list = { cards: { 'cards.test.mjs': { 'a card is filed': 'past' } } };
const ran = (name, failed, said = 'broken') => ({ file, name, failed, ...(failed ? { said } : {}) });

test('a test that fails on the new record and is on the list is as it should be, and so is one that passes and is not', () => {
  assert.deepEqual(judge([file], [ran('a card is filed', true), ran('a card is dropped', false)], list), []);
});

test('a test that fails and is not on the list is red, with what it said', () => {
  assert.deepEqual(judge([file], [ran('a card is filed', true), ran('a card is dropped', true, 'no such card')], list), [`fails and is not on the list: ${file} · a card is dropped · no such card`]);
});

test('a test on the list that passes has to come off, and one that did not run is named', () => {
  assert.deepEqual(judge([file], [ran('a card is filed', false)], list), [`passes and is still on the list (cards, past): ${file} · a card is filed`]);
  assert.deepEqual(judge([file], [ran('a card is dropped', false)], list), [`is on the list and did not run (cards, past): ${file} · a card is filed`]);
});

test('a file that ran no test is red, and one that fails as a whole stands under a name of its own', () => {
  assert.deepEqual(judge([file], [], {}), [`did not run: ${file}`]);
  assert.deepEqual(judge([file], [ran(FILE_ITSELF, true)], { cards: { 'cards.test.mjs': { [FILE_ITSELF]: 'past' } } }), []);
  assert.match(judge([file], [ran(FILE_ITSELF, true)], {})[0], /^fails and is not on the list: .* · \(the file itself\) · broken$/);
});

test('the reporter writes one line for each test of the first level, and the answer reads them among other lines', async () => {
  const at = path.resolve(file);
  const events = [
    { type: 'test:pass', data: { name: 'inside', nesting: 1, file: at } },
    { type: 'test:fail', data: { name: 'a card is dropped', nesting: 0, file: at, details: { error: { cause: { message: 'no such card\n\nmore of it' } } } } },
    { type: 'test:pass', data: { name: 'a card is kept', nesting: 0, file: at } },
    { type: 'test:pass', data: { name: at, nesting: 0, file: at } },
    { type: 'test:diagnostic', data: { message: 'tests 2' } },
  ];
  let text = 'a word of the dev container\n';
  for await (const line of report((async function* () { yield* events; })())) text += line;
  assert.deepEqual(outcomesIn(text), [{ file, name: 'a card is dropped', failed: true, said: 'no such card | more of it' }, { file, name: 'a card is kept', failed: false }]);
  const { code, stdout } = answer([file], text);
  assert.equal(code, 1);
  assert.match(stdout, /1 files on the new record: 1 tests pass, 1 fail, 1 not as the list says\n$/);
});

test('every entry of the list names a test its file holds, an area and a reason that are explained, and stands there once', () => {
  assert.deepEqual(Object.keys(LIST).filter((area) => !AREAS[area]), []);
  const seen = new Set();
  const wrong = [];
  for (const name of new Set(Object.values(LIST).flatMap((files) => Object.keys(files)))) {
    const at = path.join(ROOT, TESTS, name);
    if (!fs.existsSync(at)) {
      wrong.push(`no file ${name}`);
      continue;
    }
    const declared = declarations(fs.readFileSync(at, 'utf8'));
    for (const x of listedOf(LIST, `${TESTS}${name}`)) {
      if (seen.has(`${name} ${x.name}`)) wrong.push(`twice: ${name} · ${x.name}`);
      seen.add(`${name} ${x.name}`);
      if (!REASONS[x.reason]) wrong.push(`no reason ${x.reason}: ${name} · ${x.name}`);
      if (x.name !== FILE_ITSELF && !declared.written.includes(x.name) && !declared.built.some((form) => form.test(x.name)) && !holdsByVariable(declared, x.name)) wrong.push(`no test ${x.name} in ${name}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('every test under the word asked, and no other, names the test that asks its question on the new form, and that one is there and is not on the list', () => {
  const under = Object.values(LIST).flatMap((files) => Object.entries(files)).flatMap(([name, tests]) => Object.entries(tests).filter(([, reason]) => reason === 'asked').map(([one]) => `${name} · ${one}`));
  assert.deepEqual(Object.entries(ASKED).flatMap(([name, tests]) => Object.keys(tests).map((one) => `${name} · ${one}`)).sort(), under.sort());
  const wrong = Object.values(ASKED).flatMap((tests) => Object.values(tests)).filter(([name, one]) => {
    const at = path.join(ROOT, TESTS, name);
    return !fs.existsSync(at) || !declarations(fs.readFileSync(at, 'utf8')).written.includes(one) || listedOf(LIST, `${TESTS}${name}`).some((x) => x.name === one);
  });
  assert.deepEqual(wrong, []);
});
