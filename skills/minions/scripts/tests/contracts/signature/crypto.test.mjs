// The keys and the signatures are made here by Node, for both sides alike: a side only reads and checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { constants, createHash, generateKeyPairSync, sign } from 'node:crypto';
import { CRYPTO } from '../../../lib/signature/ports/crypto.mjs';
import { nodeCrypto } from '../../../lib/signature/adapters/crypto/node.mjs';
import { memoryCrypto } from '../../sim/signature/crypto.mjs';

const keyPair = (type, options) => {
  const { privateKey, publicKey } = generateKeyPairSync(type, options);
  return { privateKey, der: publicKey.export({ format: 'der', type: 'spki' }) };
};
const p256 = keyPair('ec', { namedCurve: 'P-256' });
const otherP256 = keyPair('ec', { namedCurve: 'P-256' });
const rsa = keyPair('rsa', { modulusLength: 2048 });
const otherRsa = keyPair('rsa', { modulusLength: 2048 });
const smallRsa = keyPair('rsa', { modulusLength: 1024 });
const REFUSED = {
  Ed25519: keyPair('ed25519').der,
  'P-384': keyPair('ec', { namedCurve: 'P-384' }).der,
  secp256k1: keyPair('ec', { namedCurve: 'secp256k1' }).der,
  'RSA that signs with PSS only': keyPair('rsa-pss', { modulusLength: 2048 }).der,
  'P-256 with its curve written out': keyPair('ec', { namedCurve: 'P-256', paramEncoding: 'explicit' }).der,
};

const shortPoint = Buffer.concat([Buffer.from('3039301306072a8648ce3d020106082a8648ce3d030107032200', 'hex'), Buffer.from([2 + (p256.der[90] & 1)]), p256.der.subarray(27, 59)]);
const mixedPoint = Buffer.from(p256.der.with(26, 6 + (p256.der[90] & 1)));

const flipped = (bytes, at) => Buffer.from(bytes.map((byte, i) => (i === (at + bytes.length) % bytes.length ? byte ^ 1 : byte)));
const longer = (bytes) => Buffer.concat([bytes, Buffer.from([0])]);
const said = Buffer.from('what was said');

const WAYS = {
  'p256-der': { key: p256, other: otherP256, make: ({ privateKey }, bytes) => sign('sha256', bytes, privateKey) },
  'p256-raw': { key: p256, other: otherP256, make: ({ privateKey }, bytes) => sign('sha256', bytes, { key: privateKey, dsaEncoding: 'ieee-p1363' }) },
  rsa: { key: rsa, other: otherRsa, make: ({ privateKey }, bytes) => sign('sha256', bytes, privateKey) },
};

function contract(side, crypto) {
  test(`${side}: it has the operations of the port and no others`, () => {
    assert.deepEqual(Object.keys(crypto).sort(), [...CRYPTO].sort());
  });

  test(`${side}: a sum is the SHA-256 of the bytes, at every length around its blocks`, () => {
    for (let length = 0; length <= 130; length++) {
      const bytes = Buffer.alloc(length, length);
      assert.deepEqual(Buffer.from(crypto.sha256(bytes)), createHash('sha256').update(bytes).digest(), `${length} bytes`);
    }
  });

  test(`${side}: a key is told by its bytes, and what is no key of the two kinds, or not exactly one, is null`, () => {
    assert.deepEqual(crypto.keyOf(p256.der), { kind: 'p256' });
    assert.deepEqual(crypto.keyOf(rsa.der), { kind: 'rsa', bits: 2048 });
    assert.deepEqual(crypto.keyOf(smallRsa.der), { kind: 'rsa', bits: 1024 });
    for (const [name, der] of Object.entries(REFUSED)) assert.equal(crypto.keyOf(der), null, name);
    for (const [name, { der }] of Object.entries({ p256, rsa })) {
      assert.equal(crypto.keyOf(longer(der)), null, `${name} with a byte after it`);
      assert.equal(crypto.keyOf(der.subarray(0, -1)), null, `${name} without its last byte`);
    }
    assert.equal(crypto.keyOf(shortPoint), null, 'a point in its short form');
    assert.equal(crypto.keyOf(mixedPoint), null, 'a point in its mixed form');
    assert.equal(crypto.keyOf(flipped(p256.der, -1)), null, 'a point beside the curve');
    assert.equal(crypto.keyOf(Buffer.alloc(0)), null);
    assert.equal(crypto.keyOf(Buffer.from('no key at all')), null);
  });

  for (const [way, { key, other, make }] of Object.entries(WAYS)) {
    test(`${side}: a signature ${way} holds for its key and its bytes and for nothing else`, () => {
      const signature = make(key, said);
      const verifies = (more = {}) => crypto.verifies({ way, key: key.der, bytes: said, signature, ...more });
      assert.equal(verifies(), true);
      assert.equal(verifies({ bytes: flipped(said, 0) }), false, 'other bytes');
      assert.equal(verifies({ key: other.der }), false, 'another key');
      assert.equal(verifies({ key: (way === 'rsa' ? p256 : rsa).der }), false, 'a key of the other kind');
      assert.equal(verifies({ key: Buffer.from('no key at all') }), false, 'no key');
      for (const [name, bad] of Object.entries({ 'its last bit': flipped(signature, -1), 'a byte more': longer(signature), 'a byte less': signature.subarray(0, -1), nothing: Buffer.alloc(0), 'bytes of no form': said, noughts: Buffer.alloc(signature.length) })) {
        assert.equal(verifies({ signature: bad }), false, name);
      }
    });
  }

  test(`${side}: a signature of one form is none of another`, () => {
    const [der, raw] = [WAYS['p256-der'], WAYS['p256-raw']].map(({ key, make }) => make(key, said));
    const ask = (way, key, signature) => crypto.verifies({ way, key: key.der, bytes: said, signature });
    assert.equal(ask('p256-raw', p256, der), false);
    assert.equal(ask('p256-der', p256, raw), false);
    const pss = sign('sha256', said, { key: rsa.privateKey, padding: constants.RSA_PKCS1_PSS_PADDING });
    assert.equal(ask('rsa', rsa, pss), false);
    assert.equal(ask('rsa', rsa, sign('sha384', said, rsa.privateKey)), false);
  });
}

contract('simulated', memoryCrypto);
contract('real', nodeCrypto);
