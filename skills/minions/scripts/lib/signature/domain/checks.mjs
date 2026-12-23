// Whether a signature stands, and if not, the word that says why. The checks go in a set order and the first that fails gives the word, the same in every
// program that checks. They know no clock, no network and no file, and not which keys count. people is a list as in people.json, [{ name, keys }]. For an answer it
// holds only the keys that count; for a new key and its digits the whole file, with the keys that have ended, or nobody sees that an id is taken, and whether the key
// that vouches counts is then for the caller to ask. crypto is the port of this area.
import { canonicalBytes } from './canonical.mjs';
import { FORMS, formOf, fromBase64url, isAnswer, isEntry, isNewer, isObject, isSigned, secondsOf, toBase64url } from './forms.mjs';
import { sessionKeyOf, wayOf } from './keys.mjs';

const LONGEST_SESSION = 7200;
const PRESENT = 1;
const VERIFIED = 4;

export const hex = (bytes) => Buffer.from(bytes).toString('hex');
const same = (a, b) => Buffer.compare(a, b) === 0;
const no = (word) => ({ word });

function objectIn(bytes) {
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

// whether an entry has its form, with the point of a session that vouched, which only the cryptography can judge
function isWhole(entry, crypto) {
  if (!isEntry(entry)) return false;
  const session = entry.vouched?.signed.session;
  return !session || sessionKeyOf(fromBase64url(session.public), crypto) !== null;
}

// the finger of this person on this text, by the key with this id
function finger({ text, person, id, proof, people }, crypto) {
  const named = people.filter(({ name }) => name === person);
  // a name or an id that stands twice leaves open which one is meant
  if (named.length > 1 || people.flatMap(({ keys }) => keys).filter((one) => one?.id === id).length > 1) return no('unreadable');
  const entry = named[0]?.keys.find((one) => one?.id === id);
  if (!entry) return no('unknown-key');
  if (!isWhole(entry, crypto)) return no('unreadable');
  const key = fromBase64url(entry.public);
  const { way, word } = wayOf(key, crypto);
  if (word) return no(word);

  const [authenticator, client, signature] = [proof.authenticatorData, proof.clientDataJSON, proof.signature].map(fromBase64url);
  const said = objectIn(client);
  if (!said) return no('unreadable');
  if (said.type !== 'webauthn.get') return no('wrong-kind');
  if (said.challenge !== toBase64url(crypto.sha256(canonicalBytes(text)))) return no('other-text');
  if (!entry.pages.includes(said.origin) || (Object.hasOwn(said, 'crossOrigin') && said.crossOrigin !== false)) return no('wrong-page');
  if (!same(authenticator.subarray(0, 32), crypto.sha256(new TextEncoder().encode(entry.site)))) return no('wrong-site');
  if (!(authenticator[32] & PRESENT) || !(authenticator[32] & VERIFIED)) return no('not-verified');
  if (!crypto.verifies({ way, key, bytes: Buffer.concat([authenticator, crypto.sha256(client)]), signature })) return no('wrong-signature');
  return { word: 'good', strength: 'finger', page: said.origin };
}

// text is the answer as it was signed, signed what stands beside it -> { word }, and for 'good' also strength, 'finger' or 'session', and page
export function checkAnswer({ text, signed, people }, crypto) {
  if (isNewer(text?.form, FORMS.answer)) return no('unknown-form');
  if (!isAnswer(text) || !isSigned(signed)) return no('unreadable');
  const { proof, session } = signed;
  const sessionKey = session && sessionKeyOf(fromBase64url(session.public), crypto);
  if (session && !sessionKey) return no('unreadable');
  if (text.key !== signed.key) return no('mismatch');

  const { person, at } = text;
  if (!session) return finger({ text, person, id: signed.key, proof, people }, crypto);

  const { public: point, from, until } = session;
  const opening = { form: formOf(FORMS.opening), person, key: signed.key, session: point, from, until };
  const opened = finger({ text: opening, person, id: signed.key, proof, people }, crypto);
  if (opened.word !== 'good') return opened;
  if (secondsOf(until) - secondsOf(from) > LONGEST_SESSION) return no('session-too-long');
  if (secondsOf(at) < secondsOf(from) || secondsOf(at) > secondsOf(until)) return no('outside-session');
  if (!crypto.verifies({ way: 'p256-raw', key: sessionKey, bytes: canonicalBytes(text), signature: fromBase64url(session.signature) })) return no('wrong-session-signature');
  return { ...opened, strength: 'session' };
}

const samePages = (a, b) => a.length === b.length && a.every((page, i) => page === b[i]);

// An id stands in one entry only. The one entry that may hold it already is this one written anew, as with a new address: the same person and public key, and
// ended as it was if it had ended, or the key of a lost phone would come back.
function isTaken({ person, entry, people }) {
  const holders = people.flatMap(({ name, keys }) => keys.filter((one) => one?.id === entry.id).map((one) => ({ name, one })));
  const isAnew = ({ name, one }) => name === person && one.public === entry.public && (one.until === null || one.until === entry.until);
  return holders.length > 1 || !holders.every(isAnew);
}

// what is wrong with the entry of a new key before anybody vouches for it, or null
export function faultOf({ person, entry, people }, crypto) {
  if (!isWhole(entry, crypto)) return 'unreadable';
  return wayOf(fromBase64url(entry.public), crypto).word ?? (isTaken({ person, entry, people }) ? 'id-taken' : null);
}

// A new key of this person, as it is to stand in people.json. 'not-vouched' is a first key: it waits for its digits.
export function checkKey({ person, entry, people }, crypto) {
  if (isNewer(entry?.vouched?.form, FORMS.key)) return no('unknown-form');
  const fault = faultOf({ person, entry, people }, crypto);
  if (fault) return no(fault);
  if (!entry.vouched) return no('not-vouched');

  const { signed, ...text } = entry.vouched;
  const fits = text.person === person && text.key === entry.id && text.public === hex(crypto.sha256(fromBase64url(entry.public)))
    && text.site === entry.site && samePages(text.pages, entry.pages) && text.by === signed.key;
  if (!fits) return no('mismatch');
  if (text.by === entry.id) return no('unknown-key');
  if (signed.session) return no('finger-needed');
  return finger({ text, person, id: text.by, proof: signed.proof, people }, crypto);
}
