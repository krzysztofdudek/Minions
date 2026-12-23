// Canonical JSON: RFC 8785 cut down to what a signed text holds. Another program signs the same text and has to come to the same bytes, so what the two
// could write in two ways is refused: a number that is not whole or lies outside 0 to 9007199254740991, minus nought, half of a surrogate pair, anything JSON does not know.
const refuse = (what) => { throw new TypeError(`no canonical JSON holds ${what}`); };

function spelled(text) {
  if (!text.isWellFormed()) refuse('half of a surrogate pair');
  return JSON.stringify(text);
}

export function canonicalText(value) {
  if (value === null || typeof value === 'boolean') return String(value);
  if (typeof value === 'string') return spelled(value);
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0) ? String(value) : refuse(`the number ${Object.is(value, -0) ? '-0' : value}`);
  if (Array.isArray(value)) return `[${Array.from(value, canonicalText).join()}]`;
  if (typeof value !== 'object') return refuse(`a value of the type ${typeof value}`);
  return `{${Object.keys(value).sort().map((name) => `${spelled(name)}:${canonicalText(value[name])}`).join()}}`;
}

export const canonicalBytes = (value) => new TextEncoder().encode(canonicalText(value));
