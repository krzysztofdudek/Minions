// The door of the signature: the one file here that a module of the tool may use. It hands over the checks with the cryptography of Node.
import { nodeCrypto } from './adapters/crypto/node.mjs';
import * as checks from './domain/checks.mjs';
import * as digits from './domain/digits.mjs';
import * as keys from './domain/standing.mjs';

export { text as isText } from './domain/forms.mjs';
export { LIST_FORM, countingOf, endedBefore, peopleIn } from './domain/standing.mjs';

export const checkKey = (asked) => checks.checkKey(asked, nodeCrypto);
export const checkEnd = (asked) => checks.checkEnd(asked, nodeCrypto);
export const checkEnded = (asked) => checks.checkEnded(asked, nodeCrypto);
export const digitsOf = (asked) => digits.digitsOf(asked, nodeCrypto);
export const standing = (asked) => keys.standing(asked, nodeCrypto);
