// "Signed examples.json" is the file of the program that signs, whole and unchanged: it was written with the text that gives the form of a signed answer, and every
// program that signs or checks one is held to it. A new form brings a new file; an example is never mended here. "Further signed examples.json" was made with this
// checker, for what the first file does not show: where the text can be read in two ways, or says nothing. Both hold invented people only, and keys that were
// thrown away.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { canonicalText } from '../../lib/signature/domain/canonical.mjs';
import { checkAnswer, checkKey } from '../../lib/signature/domain/checks.mjs';
import { digitsOf } from '../../lib/signature/domain/digits.mjs';
import { nodeCrypto } from '../../lib/signature/adapters/crypto/node.mjs';
import { canonical as canonicalOfPrint } from '../../lib/print.mjs';
import { memoryCrypto } from '../sim/signature/crypto.mjs';

const read = (name) => JSON.parse(fs.readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));
const agreed = read('Signed examples.json');
const further = read('Further signed examples.json');

function canonicalOf(value) {
  try {
    return { word: 'good', canonical: canonicalText(value) };
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return { word: 'unreadable' };
  }
}

const ASKED = {
  answer: ({ text, signed }, people, crypto) => checkAnswer({ text, signed, people }, crypto),
  key: ({ person, entry }, people, crypto) => checkKey({ person, entry, people }, crypto),
  digits: ({ person, entry }, people, crypto) => digitsOf({ person, entry }, crypto),
  canonical: ({ value }) => canonicalOf(value),
};

function wantedOf({ what, expect, strength, page, digits, canonical }) {
  if (expect !== 'good') return { word: expect };
  if (what === 'digits') return { word: expect, digits };
  return what === 'canonical' ? { word: expect, canonical } : { word: expect, strength, page };
}

function holds({ people, examples }) {
  for (const [side, crypto] of Object.entries({ real: nodeCrypto, simulated: memoryCrypto })) {
    for (const example of examples) {
      const got = ASKED[example.what](example, (example.people ?? people).people, crypto);
      assert.deepEqual(got, wantedOf(example), `${example.name}, with the ${side} cryptography`);
    }
  }
}

const named = (name) => agreed.examples.find((example) => example.name === name);
const { people } = agreed.people;
const ask = ({ text, signed }, among = people) => checkAnswer({ text, signed, people: among }, nodeCrypto);

test('every agreed example of a signed answer, of a key another key vouches for and of the digits of a first key gets the word it expects', () => {
  assert.equal(agreed.examples.length, 139);
  holds(agreed);
});

test('what the agreed examples leave open gets one word: a list in place of an object, a key in another spelling, a page no browser would write, empty texts', () => {
  assert.equal(further.examples.length, 30);
  holds(further);
});

test('an answer reads as signed by a person only as long as everything he answered, everything he was shown and his own name are what was signed', () => {
  const changed = {
    board: 'k0000beef', item: 'Q805', kind: 'text', print: `1:${'0'.repeat(64)}`, pick: 3, words: 'Something else.', person: 'Ben Carter', at: '2031-03-10T09:12:42Z',
    files: [{ sha256: '0'.repeat(64), bytes: 1, type: 'text/plain', name: 'a.txt', says: null, goes_out: false }],
  };
  for (const example of [named('a finger'), named('a session')]) {
    assert.equal(ask(example).word, 'good');
    // the form and the key have their own words, which the agreed examples hold
    assert.deepEqual(Object.keys(changed).sort(), Object.keys(example.text).filter((field) => !['form', 'key'].includes(field)).sort());
    for (const [field, value] of Object.entries(changed)) {
      const got = ask({ ...example, text: { ...example.text, [field]: value } });
      assert.notEqual(got.word, 'good', `${example.name}: ${field}`);
      assert.deepEqual(Object.keys(got), ['word'], 'what does not stand names no strength and no page');
    }
  }
});

test('a signature with one byte of any of its parts changed does not stand', () => {
  const turned = (text) => {
    const bytes = Buffer.from(text, 'base64url');
    return [0, bytes.length >> 1, bytes.length - 1].map((at) => Buffer.from(bytes.map((byte, i) => (i === at ? byte ^ 1 : byte))).toString('base64url'));
  };
  const { text, signed } = named('a session');
  for (const [field, value] of Object.entries(signed.proof)) {
    for (const other of turned(value)) assert.notEqual(ask({ text, signed: { ...signed, proof: { ...signed.proof, [field]: other } } }).word, 'good', field);
  }
  for (const field of ['public', 'signature']) {
    for (const other of turned(signed.session[field])) assert.notEqual(ask({ text, signed: { ...signed, session: { ...signed.session, [field]: other } } }).word, 'good', field);
  }
});

test('a field that is empty or of another kind, and a key that is no whole DER, are unreadable wherever they stand', () => {
  const example = named('a session');
  const { text, signed } = example;
  const unreadable = (more, why, among) => assert.deepEqual(ask({ text, signed, ...more }, among), { word: 'unreadable' }, why);
  for (const wrong of ['', true]) {
    for (const field of Object.keys(text)) unreadable({ text: { ...text, [field]: wrong } }, `${field} is ${JSON.stringify(wrong)}`);
    for (const part of ['proof', 'session']) {
      for (const field of Object.keys(signed[part])) unreadable({ signed: { ...signed, [part]: { ...signed[part], [field]: wrong } } }, `${part}.${field} is ${JSON.stringify(wrong)}`);
    }
    unreadable({ signed: { ...signed, key: wrong } }, `key of signed is ${JSON.stringify(wrong)}`);
  }
  unreadable({ text: { ...text, at: '+012031-03-10T09:12:41Z' } }, 'a year of six digits');
  const point = Buffer.from(signed.session.public, 'base64url');
  unreadable({ signed: { ...signed, session: { ...signed.session, public: Buffer.from(point.with(0, 6)).toString('base64url') } } }, 'a point that does not begin with 4');

  const [entry] = people.find(({ name }) => name === text.person).keys;
  const rsaName = '300d06092a864886f70d0101010500';
  for (const der of ['', '30', '3003020100', `3012${rsaName}040100`, `3012${rsaName}030100`, `3013${rsaName}030100`, `3014${rsaName}03010000`, '3006020100030100']) {
    const broken = { ...entry, public: Buffer.from(der, 'hex').toString('base64url') };
    unreadable({}, `the public key ${der}`, [{ name: text.person, keys: [broken] }]);
    assert.deepEqual(digitsOf({ person: text.person, entry: broken }, nodeCrypto), { word: 'unreadable' });
  }
  assert.deepEqual(digitsOf({ person: text.person, entry: { ...entry, pages: [] } }, nodeCrypto), { word: 'unreadable' });

  assert.equal(canonicalText({ bytes: 0 }), '{"bytes":0}');
  assert.throws(() => canonicalText({ says: undefined }), TypeError);
});

test('a key counts only for the person it is handed with, and only while it is handed over', () => {
  const example = named('a finger');
  const without = people.map((one) => ({ ...one, keys: one.keys.filter(({ id }) => id !== example.text.key) }));
  assert.equal(ask(example, without).word, 'unknown-key');
  const lent = without.map((one) => (one.name === 'Ben Carter' ? { ...one, keys: people.find(({ name }) => name === example.text.person).keys } : one));
  assert.equal(ask(example, lent).word, 'unknown-key');
  assert.equal(ask(example, []).word, 'unknown-key');
});

test('the print of an item and a signed text are written in one and the same canonical JSON', () => {
  const values = [...agreed.examples, ...further.examples].filter(({ expect }) => expect === 'good').map(({ value, text, entry }) => value ?? text ?? entry);
  assert.ok(values.length > 20);
  for (const value of values) assert.equal(canonicalText(value), canonicalOfPrint(value));
});
