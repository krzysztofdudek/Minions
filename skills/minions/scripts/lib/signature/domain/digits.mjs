// The twenty digits a person compares by eye before a first key counts. They cover the site and the pages too, or somebody could add a page of his own
// to the entry and the digits would stay the same.
import { canonicalBytes } from './canonical.mjs';
import { faultOf, hex } from './checks.mjs';
import { FORMS, formOf, fromBase64url, text as isText } from './forms.mjs';

const DIGITS = 20;

// entry is the key as it is to stand in people.json, and people the whole of that file -> { word: 'good', digits } with the digits in groups of four, or the word
// that says why it can have none
export function digitsOf({ person, entry, people }, crypto) {
  const word = isText(person) ? faultOf({ person, entry, people }, crypto) : 'unreadable';
  if (word) return { word };
  const text = { form: formOf(FORMS.digits), person, key: entry.id, public: hex(crypto.sha256(fromBase64url(entry.public))), site: entry.site, pages: entry.pages };
  const number = BigInt(`0x${hex(crypto.sha256(canonicalBytes(text)))}`) % 10n ** BigInt(DIGITS);
  return { word: 'good', digits: String(number).padStart(DIGITS, '0').match(/.{4}/g).join(' ') };
}
