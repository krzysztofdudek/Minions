// The cryptography of a signature in memory, worked out from the definitions with whole numbers: slow, open to whoever measures its time, and for tests only.
const bytesOf = (hex) => Buffer.from(hex, 'hex');
const numberOf = (bytes) => BigInt(`0x${Buffer.from(bytes).toString('hex') || '0'}`);
const mod = (a, m) => ((a % m) + m) % m;

function power(base, exponent, m) {
  let result = 1n;
  for (let [b, e] = [mod(base, m), exponent]; e > 0n; [b, e] = [(b * b) % m, e >> 1n]) if (e & 1n) result = (result * b) % m;
  return result;
}

// SHA-256, FIPS 180-4: its constants are the first 32 bits of the fractions of the roots of the first primes
const primes = [];
for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
const fraction = (root) => Math.floor((root % 1) * 2 ** 32);
const START = primes.slice(0, 8).map((p) => fraction(Math.sqrt(p)));
const K = primes.map((p) => fraction(Math.cbrt(p)));
const turn = (x, n) => (x >>> n) | (x << (32 - n));

function sha256(bytes) {
  const padded = Buffer.alloc(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  padded.writeBigUInt64BE(BigInt(bytes.length) * 8n, padded.length - 8);
  let state = START;
  for (let block = 0; block < padded.length; block += 64) {
    const w = Array.from({ length: 16 }, (_, i) => padded.readUInt32BE(block + i * 4));
    for (let i = 16; i < 64; i++) {
      const [x, y] = [w[i - 15], w[i - 2]];
      w[i] = (w[i - 16] + (turn(x, 7) ^ turn(x, 18) ^ (x >>> 3)) + w[i - 7] + (turn(y, 17) ^ turn(y, 19) ^ (y >>> 10))) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i++) {
      const one = (h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      [a, b, c, d, e, f, g, h] = [(one + two) >>> 0, a, b, c, (d + one) >>> 0, e, f, g];
    }
    state = [a, b, c, d, e, f, g, h].map((x, i) => (x + state[i]) >>> 0);
  }
  return bytesOf(state.map((x) => x.toString(16).padStart(8, '0')).join(''));
}

// P-256, FIPS 186: y² = x³ - 3x + B over whole numbers modulo P, with N points. A point is [x, y], and null is the one at infinity.
const P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
const G = [0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n];

function inverse(a, m) {
  let [r, s, x, y] = [m, mod(a, m), 0n, 1n];
  while (s > 0n) [r, s, x, y] = [s, r % s, y, x - (r / s) * y];
  return mod(x, m);
}

function add(a, b) {
  if (!a || !b) return a ?? b;
  if (a[0] === b[0] && mod(a[1] + b[1], P) === 0n) return null;
  const slope = a[0] === b[0] ? (3n * a[0] * a[0] - 3n) * inverse(2n * a[1], P) : (b[1] - a[1]) * inverse(b[0] - a[0], P);
  const x = mod(slope * slope - a[0] - b[0], P);
  return [x, mod(slope * (a[0] - x) - a[1], P)];
}

function times(point, k) {
  let sum = null;
  for (let [p, e] = [point, k]; e > 0n; [p, e] = [add(p, p), e >> 1n]) if (e & 1n) sum = add(sum, p);
  return sum;
}

function ecdsa([x, y], bytes, r, s) {
  if (r <= 0n || r >= N || s <= 0n || s >= N) return false;
  const back = inverse(s, N);
  const point = add(times(G, mod(numberOf(sha256(bytes)) * back, N)), times([x, y], mod(r * back, N)));
  return point !== null && mod(point[0], N) === r;
}

// DER as an encoder writes it
const sized = (tag, content) => {
  const size = content.length < 0x80 ? '' : content.length.toString(16);
  const length = size === '' ? [content.length] : [0x80 + Math.ceil(size.length / 2), ...bytesOf(size.padStart(Math.ceil(size.length / 2) * 2, '0'))];
  return Buffer.concat([Buffer.from([tag, ...length]), content]);
};
const integer = (n) => {
  const hex = n.toString(16);
  const bytes = bytesOf(hex.padStart(hex.length + (hex.length % 2), '0'));
  return sized(2, bytes[0] & 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes);
};
const pair = (a, b) => sized(0x30, Buffer.concat([integer(a), integer(b)]));

// the two whole numbers in such bytes, or null when an encoder would write the same two in another way
function pairIn(bytes) {
  const numbers = [];
  let at = bytes[1] > 0x80 ? 2 + (bytes[1] - 0x80) : 2;
  while (at < bytes.length && numbers.length < 2) {
    let [length, from] = [bytes[at + 1], at + 2];
    if (length > 0x80) {
      from += length - 0x80;
      length = Number(numberOf(bytes.subarray(at + 2, from)));
    }
    numbers.push(numberOf(bytes.subarray(from, from + length)));
    at = from + length;
  }
  return numbers.length === 2 && pair(...numbers).equals(bytes) ? numbers : null;
}

const POINT_AFTER = bytesOf('3059301306072a8648ce3d020106082a8648ce3d030107034200');
const RSA = bytesOf('300d06092a864886f70d0101010500');
const SUM_AFTER = bytesOf('3031300d060960864801650304020105000420');

function read(der) {
  const bytes = Buffer.from(der);
  if (bytes.length === 91 && bytes.subarray(0, 26).equals(POINT_AFTER) && bytes[26] === 4) {
    const [x, y] = [numberOf(bytes.subarray(27, 59)), numberOf(bytes.subarray(59))];
    return x < P && y < P && mod(y * y - x * x * x + 3n * x - B, P) === 0n ? { kind: 'p256', point: [x, y] } : null;
  }
  const at = bytes.indexOf(RSA);
  if (at < 0) return null;
  const start = bytes.indexOf(0x30, at + RSA.length);
  const numbers = start < 0 ? null : pairIn(bytes.subarray(start));
  if (!numbers || !sized(0x30, Buffer.concat([RSA, sized(3, Buffer.concat([Buffer.from([0]), pair(...numbers)]))])).equals(bytes)) return null;
  return { kind: 'rsa', n: numbers[0], e: numbers[1], bits: numbers[0].toString(2).length };
}

function rsa({ n, e, bits }, bytes, signature) {
  const size = Math.ceil(bits / 8);
  if (signature.length !== size || numberOf(signature) >= n) return false;
  const end = Buffer.concat([Buffer.from([0]), SUM_AFTER, sha256(bytes)]);
  const wanted = Buffer.concat([Buffer.from([0, 1]), Buffer.alloc(size - 2 - end.length, 0xff), end]);
  return power(numberOf(signature), e, n) === numberOf(wanted);
}

export const memoryCrypto = {
  sha256,
  keyOf(der) {
    const key = read(der);
    if (key?.kind === 'p256') return { kind: 'p256' };
    return key && { kind: 'rsa', bits: key.bits };
  },
  verifies({ way, key: der, bytes, signature }) {
    const key = read(der);
    if (key?.kind !== (way === 'rsa' ? 'rsa' : 'p256')) return false;
    if (way === 'rsa') return rsa(key, bytes, signature);
    if (way === 'p256-raw') return signature.length === 64 && ecdsa(key.point, bytes, numberOf(signature.subarray(0, 32)), numberOf(signature.subarray(32)));
    const numbers = pairIn(Buffer.from(signature));
    return numbers !== null && ecdsa(key.point, bytes, ...numbers);
  },
};
