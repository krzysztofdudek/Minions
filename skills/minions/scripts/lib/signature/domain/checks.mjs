// Whether a signature stands, and if not, the word that says why. The checks go in a set order and the first that fails gives the word, the same in every
// program that checks. They know no clock, no network and no file, and not which keys count. people is a list as in people.json, [{ name, keys }]. For an answer it
// holds only the keys that count; for a new key, its digits and who ended a key the whole file, with the keys that have ended, or nobody sees that an id is taken;
// for the end of a key both, the second as counting. crypto is the port of this area.
import { canonicalBytes } from './canonical.mjs';
import { FORMS, formOf, fromBase64url, isAnswer, isEnding, isEntry, isNewer, isObject, isSigned, isWordOfEnd, secondsOf, toBase64url } from './forms.mjs';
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

// whether the session beside a signature, where there is one, has a point of the curve, which only the cryptography can judge
const hasPoint = ({ session }, crypto) => !session || sessionKeyOf(fromBase64url(session.public), crypto) !== null;

const isWhole = (entry, crypto) => isEntry(entry) && (!entry.vouched || hasPoint(entry.vouched.signed, crypto));

const holdersOf = (people, id) => people.flatMap(({ name, keys }) => keys.filter((one) => one?.id === id).map((one) => ({ name, one })));

// the entry of this person with this id, or the word for there being none; a name or an id that stands twice leaves open which one is meant
function entryOf({ person, id, people }) {
  const named = people.filter(({ name }) => name === person);
  if (named.length > 1 || holdersOf(people, id).length > 1) return no('unreadable');
  const entry = named[0]?.keys.find((one) => one?.id === id);
  return entry ? { entry } : no('unknown-key');
}

function signerOf(asked, crypto) {
  const { entry, word } = entryOf(asked);
  if (word) return no(word);
  return isWhole(entry, crypto) ? { entry } : no('unreadable');
}

// the finger of this person on this text, by the key with this id
function finger({ text, person, id, proof, people }, crypto) {
  const { entry, word: missing } = signerOf({ person, id, people }, crypto);
  if (missing) return no(missing);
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
  const holders = holdersOf(people, entry.id);
  const isAnew = ({ name, one }) => name === person && one.public === entry.public && (one.until === null || one.until === entry.until);
  return holders.length > 1 || !holders.every(isAnew);
}

// what is wrong with the entry of a new key before anybody vouches for it, or null
export function faultOf({ person, entry, people }, crypto) {
  if (!isWhole(entry, crypto)) return 'unreadable';
  return wayOf(fromBase64url(entry.public), crypto).word ?? (isTaken({ person, entry, people }) ? 'id-taken' : null);
}

// A new key of this person, as it is to stand in people.json. 'not-vouched' is a first key: it waits for its digits. The key that vouches is looked for in
// counting; without it in the whole list, and whether it counts is then for the caller to ask.
export function checkKey({ person, entry, people, counting = people }, crypto) {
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
  return finger({ text, person, id: text.by, proof: signed.proof, people: counting }, crypto);
}

// The end of a key of this person, end being the text with signed beside its fields. people is the whole list, counting the same with only the keys that count.
export function checkEnd({ person, end, people, counting }, crypto) {
  if (isNewer(end?.form, FORMS.end)) return no('unknown-form');
  if (!isEnding(end) || !hasPoint(end.signed, crypto)) return no('unreadable');
  const { signed, ...text } = end;
  if (text.person !== person || text.by !== signed.key) return no('mismatch');
  // no more than until is looked at, so that a key vouched for in a newer form can be ended too
  const { entry, word } = entryOf({ person, id: text.key, people });
  if (word) return no(word);
  if (!Object.hasOwn(entry, 'until')) return no('unreadable');
  if (entry.until !== null) return no('already-ended');
  if (signed.session) return no('finger-needed');
  const signer = signerOf({ person, id: text.by, people: counting }, crypto);
  if (signer.word) return no(signer.word);
  if (!counting.some(({ name, keys }) => name === person && keys.some((one) => one?.id !== text.key))) return no('last-key');
  return finger({ text, person, id: text.by, proof: signed.proof, people: counting }, crypto);
}

// Who ended a key that has ended, from what stands in its entry. The key has ended whatever the word is. 'not-signed': the person said so, or nobody wrote who did.
export function checkEnded({ person, entry, people }, crypto) {
  if (!isWhole(entry, crypto) || (entry.until === null && Object.hasOwn(entry, 'ended'))) return no('unreadable');
  const { ended } = entry;
  if (isNewer(ended?.form, FORMS.end)) return no('unknown-form');
  if (!Object.hasOwn(entry, 'ended') || isWordOfEnd(ended)) return no('not-signed');
  if (!isEnding(ended) || !hasPoint(ended.signed, crypto)) return no('unreadable');
  const { signed, ...text } = ended;
  if (text.person !== person || text.key !== entry.id || text.by !== signed.key) return no('mismatch');
  if (signed.session) return no('finger-needed');
  return finger({ text, person, id: text.by, proof: signed.proof, people }, crypto);
}
