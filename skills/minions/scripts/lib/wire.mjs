import crypto from 'node:crypto';
import zlib from 'node:zlib';

const ORDER = ['br', 'gzip'];
const STILL = { br: 9, gzip: 9 };
export const MOVING = { br: 4, gzip: 6 };

export function encodingOf(header, order = ORDER) {
  const q = new Map();
  for (const part of String(header ?? '').toLowerCase().split(',')) {
    const [name, ...params] = part.split(';').map((x) => x.trim());
    const weight = params.find((x) => x.startsWith('q='));
    if (name) q.set(name, weight ? Number(weight.slice(2)) : 1);
  }
  const of = (name) => q.get(name) ?? q.get('*') ?? 0;
  return order.filter((name) => of(name) > 0).sort((x, y) => of(y) - of(x))[0] ?? null;
}

export function packed(data, encoding, level) {
  if (encoding === 'br') return zlib.brotliCompressSync(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: level.br, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length } });
  return zlib.gzipSync(data, { level: level.gzip });
}

const assets = new Map();

export function asset(name, data) {
  const hash = crypto.createHash('sha256').update(data).digest('base64url').slice(0, 24);
  const known = assets.get(name);
  if (known?.hash === hash) return known;
  const made = { hash, data, packs: new Map() };
  assets.set(name, made);
  return made;
}

function matches(header, etag) {
  return String(header ?? '').split(',').map((x) => x.trim().replace(/^W\//, '')).some((x) => x === etag || x === '*');
}

export function sendAsset(res, entry, type, extra) {
  const encoding = encodingOf(res.req.headers['accept-encoding']);
  const etag = `"${entry.hash}${encoding ? `-${encoding}` : ''}"`;
  const headers = { 'content-type': type, 'cache-control': 'private, no-cache', etag, vary: 'accept-encoding', 'x-content-type-options': 'nosniff', ...extra };
  if (matches(res.req.headers['if-none-match'], etag)) {
    res.writeHead(304, headers);
    return res.end();
  }
  let body = entry.data;
  if (encoding) {
    if (!entry.packs.has(encoding)) entry.packs.set(encoding, packed(entry.data, encoding, STILL));
    body = entry.packs.get(encoding);
    headers['content-encoding'] = encoding;
  }
  headers['content-length'] = body.length;
  res.writeHead(200, headers);
  res.end(body);
}
