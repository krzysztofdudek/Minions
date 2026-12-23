// The page of a person and the passkeys on their devices, made in the test with keys of its own: what a browser would hand over for a list of keys.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { canonicalBytes } from '../lib/signature/domain/canonical.mjs';
import { digitsOf } from '../lib/signature/domain/digits.mjs';
import { nodeCrypto } from '../lib/signature/adapters/crypto/node.mjs';

export const PAGE = 'https://desk.example.com:8443';
const SITE = 'desk.example.com';
const AT = '2026-01-02T10:31:07Z';
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest();
const base64url = (bytes) => Buffer.from(bytes).toString('base64url');

export function passkey() {
  const pair = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const der = pair.publicKey.export({ type: 'spki', format: 'der' });
  // the first byte is set, or one id in many would begin with a dash and be read as an option
  return { id: base64url(Buffer.concat([Buffer.from([1]), sha256(der)])), public: base64url(der), hash: sha256(der).toString('hex'), private: pair.privateKey };
}

// what the page gives for a finger of this key on this text
function finger(key, text) {
  const authenticator = Buffer.concat([sha256(SITE), Buffer.from([5, 0, 0, 0, 1])]);
  const client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: base64url(sha256(canonicalBytes(text))), origin: PAGE, crossOrigin: false }));
  const signature = crypto.sign('sha256', Buffer.concat([authenticator, sha256(client)]), key.private);
  return { ...text, signed: { key: key.id, proof: { authenticatorData: base64url(authenticator), clientDataJSON: base64url(client), signature: base64url(signature) }, session: null } };
}

export const entryOf = (key, more = {}) => ({ id: key.id, public: key.public, site: SITE, pages: [PAGE], from: AT, until: null, ...more });

export function vouchedBy(by, person, key, more = {}) {
  const entry = entryOf(key, more);
  return { ...entry, vouched: finger(by, { form: 'minions key 1', person, key: key.id, public: key.hash, site: entry.site, pages: entry.pages, by: by.id, at: AT }) };
}

export const endBy = (by, person, key) => finger(by, { form: 'minions end 1', person, key: key.id, by: by.id, at: AT });

// the twenty digits the page of this person shows for this entry
export const shownFor = (person, entry) => digitsOf({ person, entry, people: [] }, nodeCrypto).digits;

// The commands of the list as another program calls them, on one clone and one computer: run(args) runs the tool there, base is a folder for the files handed over.
export function pageOn(run, base) {
  let files = 0;
  const handed = (value) => {
    const file = path.join(base, `handed ${files += 1}.json`);
    fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
    return file;
  };
  const told = (args) => {
    const r = run(['people', ...args, '--json']);
    const lines = r.out.split('\n').filter(Boolean);
    if (lines.length !== 1) throw new Error(`people ${args.join(' ')} printed ${lines.length} lines on standard output\n${r.all}`);
    return { exit: r.code, ...JSON.parse(lines[0]) };
  };
  const page = {
    told, handed,
    add: (person, entry) => told(['add', '--file', handed({ person, entry })]),
    digits: (person, digits) => told(['digits', person, digits]),
    compare: (person, entry) => page.digits(person, shownFor(person, entry)),
    end: (key, end) => told(['end', key.id, '--signed', handed(end)]),
    endOn: (key, words) => told(['end', key.id, '--words', words]),
    list: () => told([]),
    // why each key of the list does not count, by its id, null for one that counts
    why: () => Object.fromEntries(page.list().people.flatMap(({ keys }) => keys.map(({ entry, why }) => [entry.id, why]))),
  };
  return page;
}
