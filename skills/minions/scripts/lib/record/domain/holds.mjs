// What kind of value each field of a file of the record holds. A shape says it beside the form it gives, for its file and, where it keeps one, for a line.
// A kind is s (text), n (number), b (yes or no), a (list), o (object), as and ao (a list of texts or of objects); "s n" takes either.
export const holding = (byKind) => Object.freeze(Object.fromEntries(Object.entries(byKind).flatMap(([kinds, names]) => names.split(/, ?| /).map((name) => [name, kinds]))));

export const MADE_HOLDS = holding({ s: 'id at by words via', 'n s': 'no first', n: 'n', 'a s n o b': 'alias dup numbered' });

export const kindFor = (value) => (value === null || value === undefined ? null : Array.isArray(value) || value instanceof Set ? 'a' : { string: 's', number: 'n', boolean: 'b', object: 'o' }[typeof value]);

// what JSON cannot say, a fact of one machine among it, is spelled as an object of its own; what holds one reads only once it is put back
const isSpelled = (value) => value !== null && typeof value === 'object' && JSON.stringify(value).includes('"~":');

export function fits(kinds, value) {
  if (value === null) return true;
  const own = kindFor(value);
  return kinds.split(' ').some((kind) => kind === own || (own === 'a' && kind[0] === 'a' && kind.length === 2 && value.every((one) => kindFor(one) === kind[1]))) || isSpelled(value);
}

export function merged(tables) {
  const all = {};
  for (const table of tables) for (const [name, kinds] of Object.entries(table ?? {})) all[name] = all[name] ? `${all[name]} ${kinds}` : kinds;
  return all;
}
