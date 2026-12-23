// The twenty digits a person compares by eye before a first key counts. They cover the site and the pages too, or somebody could add a page of his own
// to the entry and the digits would stay the same.
import { canonicalBytes } from './canonical.mjs';
import { hex } from './checks.mjs';
import { FORMS, formOf, fromBase64url } from './forms.mjs';

const DIGITS = 20;

// in groups of four, for an entry whose form was checked
export function digitsOf({ person, entry }, crypto) {
  const text = { form: formOf(FORMS.digits), person, key: entry.id, public: hex(crypto.sha256(fromBase64url(entry.public))), site: entry.site, pages: entry.pages };
  const number = BigInt(`0x${hex(crypto.sha256(canonicalBytes(text)))}`) % 10n ** BigInt(DIGITS);
  return String(number).padStart(DIGITS, '0').match(/.{4}/g).join(' ');
}
