import { createHash } from 'node:crypto';

// Canonical JSON of RFC 8785: a page on another computer counts the same print from the same values.
export function canonical(x) {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canonical(x[k])}`).join(',')}}`;
  return JSON.stringify(x);
}

export const printOf = (key, item, kind, since, shown) => `1:${createHash('sha256').update(canonical([key, item, kind, since, shown])).digest('hex')}`;

// which wording of a text is meant: the first eight digits of its hash
export const markOf = (text) => createHash('sha256').update(canonical(text)).digest('hex').slice(0, 8);
