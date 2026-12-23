// The kinds of keys that count. A key names no algorithm: its kind decides how a signature of it is checked. What kind a key is, is read from its own bytes
// and not asked of the cryptography, which knows more kinds in one version than in another: the word for a key has to be the same everywhere.
const EC = '2a8648ce3d0201';
const RSA = '2a864886f70d010101';
const P256 = '2a8648ce3d030107';
const POINT_AFTER = Buffer.from(`3059301306072a8648ce3d02010608${P256}034200`, 'hex');
const LEAST_RSA_BITS = 2048;

const SEQUENCE = 0x30;
const BIT_STRING = 0x03;
const NAME = 0x06;

// one value of DER that begins at start and ends by limit: its tag, and where what it holds begins and ends. null when there is none, or when its length
// is not in the shortest form, the only one DER has.
function partAt(bytes, start, limit) {
  if (start + 2 > limit) return null;
  let [length, from] = [bytes[start + 1], start + 2];
  if (length >= 0x80) {
    const size = bytes.subarray(from, Math.min(from + length - 0x80, limit));
    from += length - 0x80;
    length = size.reduce((sum, byte) => sum * 256 + byte, 0);
    if (length < 0x80 || size[0] === 0) return null;
  }
  return from + length <= limit ? { tag: bytes[start], from, end: from + length } : null;
}

const holds = (bytes, part) => bytes.subarray(part.from, part.end).toString('hex');

// the kind of key a SubjectPublicKeyInfo names, with the curve when the kind is a curve, or null for bytes that are none
function kindIn(der) {
  const whole = partAt(der, 0, der.length);
  if (whole?.tag !== SEQUENCE || whole.end !== der.length) return null;
  const algorithm = partAt(der, whole.from, whole.end);
  if (algorithm?.tag !== SEQUENCE) return null;
  const [name, key] = [partAt(der, algorithm.from, algorithm.end), partAt(der, algorithm.end, whole.end)];
  if (name?.tag !== NAME || key?.tag !== BIT_STRING || key.end !== whole.end) return null;
  const kind = holds(der, name);
  if (kind !== EC) return { kind };
  // a curve can also be written out in numbers, and then it has no name
  const curve = partAt(der, name.end, algorithm.end);
  return curve?.tag === NAME && curve.end === algorithm.end ? { kind, curve: holds(der, curve) } : null;
}

// the bytes of a passkey's public key -> { way }, how its signatures are checked, or { word }, why the key does not count
export function wayOf(der, crypto) {
  const named = kindIn(der);
  if (!named) return { word: 'unreadable' };
  if (named.kind !== RSA && named.curve !== P256) return { word: 'refused-algorithm' };
  const key = crypto.keyOf(der);
  if (!key) return { word: 'unreadable' };
  if (key.kind === 'p256') return { way: 'p256-der' };
  return key.bits >= LEAST_RSA_BITS ? { way: 'rsa' } : { word: 'refused-algorithm' };
}

// A session gives only the point of its key, 65 bytes. null when they are no point of the curve.
export function sessionKeyOf(point, crypto) {
  const der = Buffer.concat([POINT_AFTER, point]);
  return crypto.keyOf(der) ? der : null;
}
