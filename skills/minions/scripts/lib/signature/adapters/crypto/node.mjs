import { createHash, createPublicKey, verify } from 'node:crypto';

const WAYS = { 'p256-der': { type: 'ec', dsaEncoding: 'der' }, 'p256-raw': { type: 'ec', dsaEncoding: 'ieee-p1363' }, rsa: { type: 'rsa' } };

// OpenSSL also reads a key with bytes after it, a point in its short form and a curve that is written out, and gives the last two back as they were
const P256_BYTES = 91;

function publicKey(der) {
  try {
    const key = createPublicKey({ key: Buffer.from(der), format: 'der', type: 'spki' });
    return key.export({ format: 'der', type: 'spki' }).equals(der) ? key : null;
  } catch {
    return null;
  }
}

export const nodeCrypto = {
  sha256: (bytes) => createHash('sha256').update(bytes).digest(),
  keyOf(der) {
    const key = publicKey(der);
    const { namedCurve, modulusLength } = key?.asymmetricKeyDetails ?? {};
    if (key?.asymmetricKeyType === 'ec' && namedCurve === 'prime256v1' && der.length === P256_BYTES) return { kind: 'p256' };
    if (key?.asymmetricKeyType === 'rsa') return { kind: 'rsa', bits: modulusLength };
    return null;
  },
  verifies({ way, key: der, bytes, signature }) {
    const { type, ...options } = WAYS[way];
    const key = publicKey(der);
    return key?.asymmetricKeyType === type && verify('sha256', bytes, { key, ...options }, signature);
  },
};
