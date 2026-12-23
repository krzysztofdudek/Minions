// The twenty digits a person compares by eye before a first key counts. They cover the site and the pages too, or somebody could add a page of his own
// to the entry and the digits would stay the same.
import { canonicalBytes } from './canonical.mjs';
import { hex } from './checks.mjs';
import { FORMS, formOf, fromBase64url, isEntry } from './forms.mjs';
import { wayOf } from './keys.mjs';

const DIGITS = 20;

// entry is the key as it stands in people.json -> { word: 'good', digits } with the digits in groups of four, or the word that says why it can have none
export function digitsOf({ person, entry }, crypto) {
  if (!isEntry(entry)) return { word: 'unreadable' };
  const key = fromBase64url(entry.public);
  const { word } = wayOf(key, crypto);
  if (word) return { word };
  const text = { form: formOf(FORMS.digits), person, key: entry.id, public: hex(crypto.sha256(key)), site: entry.site, pages: entry.pages };
  const number = BigInt(`0x${hex(crypto.sha256(canonicalBytes(text)))}`) % 10n ** BigInt(DIGITS);
  return { word: 'good', digits: String(number).padStart(DIGITS, '0').match(/.{4}/g).join(' ') };
}
