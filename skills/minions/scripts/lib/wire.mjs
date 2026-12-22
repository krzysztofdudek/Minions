import zlib from 'node:zlib';

const ORDER = ['br', 'gzip'];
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
