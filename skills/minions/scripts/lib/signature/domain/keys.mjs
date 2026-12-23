// The kinds of keys that count. A key names no algorithm: its kind decides how a signature of it is checked. What kind a key is, is read from its own bytes
// and not asked of the cryptography, which knows more kinds in one version than in another: the word for a key has to be the same everywhere.
const P256 = '301306072a8648ce3d020106082a8648ce3d030107';
const RSA = /^30..06092a864886f70d010101/;
const POINT_AFTER = Buffer.from(`3059${P256}034200`, 'hex');
const P256_BYTES = 91;
const LEAST_RSA_BITS = 2048;

const SEQUENCE = 0x30;
const BIT_STRING = 0x03;

// one value of DER, its tag and its length read: where it starts and ends, or null when it does not lie whole in bytes
function partAt(bytes, start) {
  let [length, at] = [bytes[start + 1], start + 2];
  if (length > 0x80) {
    const count = length - 0x80;
    length = bytes.subarray(at, at + count).reduce((sum, byte) => sum * 256 + byte, 0);
    at += count;
  }
  const end = at + length;
  return end <= bytes.length ? { tag: bytes[start], from: at, end } : null;
}

// the algorithm a SubjectPublicKeyInfo names, in hex, or null for bytes that are none
function algorithmIn(der) {
  const whole = partAt(der, 0);
  if (whole?.tag !== SEQUENCE || whole.end !== der.length) return null;
  const algorithm = partAt(der, whole.from);
  const key = algorithm && partAt(der, algorithm.end);
  if (algorithm?.tag !== SEQUENCE || key?.tag !== BIT_STRING || key.end !== der.length) return null;
  return der.subarray(whole.from, algorithm.end).toString('hex');
}

// the bytes of a passkey's public key -> { way }, how its signatures are checked, or { word }, why the key does not count
export function wayOf(der, crypto) {
  const algorithm = algorithmIn(der);
  if (algorithm === null) return { word: 'unreadable' };
  if (algorithm === P256) return der.length === P256_BYTES && crypto.keyOf(der) ? { way: 'p256-der' } : { word: 'unreadable' };
  if (!RSA.test(algorithm)) return { word: 'refused-algorithm' };
  const key = crypto.keyOf(der);
  if (!key) return { word: 'unreadable' };
  return key.bits >= LEAST_RSA_BITS ? { way: 'rsa' } : { word: 'refused-algorithm' };
}

// A session gives only the point of its key, 65 bytes. null when they are no point of the curve.
export function sessionKeyOf(point, crypto) {
  const der = Buffer.concat([POINT_AFTER, point]);
  return crypto.keyOf(der) ? der : null;
}
