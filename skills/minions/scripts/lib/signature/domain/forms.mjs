// The form of what is signed and of what stands beside it: every field there, none more, each spelled in the one way another program spells it.
export const FORMS = { answer: 'minions says', opening: 'minions opens', key: 'minions key', digits: 'minions digits', end: 'minions end' };
export const formOf = (name) => `${name} 1`;

// a form of the right name with a number this program does not know: a newer page wrote it
export const isNewer = (form, name) => typeof form === 'string' && form.startsWith(`${name} `) && /^[1-9][0-9]*$/.test(form.slice(name.length + 1)) && form !== formOf(name);

export const toBase64url = (bytes) => Buffer.from(bytes).toString('base64url');

// null for a text that is not base64url as an encoder writes it
export function fromBase64url(text) {
  if (typeof text !== 'string') return null;
  const bytes = Buffer.from(text, 'base64url');
  return toBase64url(bytes) === text ? bytes : null;
}

export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const text = (value) => typeof value === 'string' && value !== '' && value.isWellFormed();
const whole = (least) => (value) => Number.isSafeInteger(value) && value >= least && !Object.is(value, -0);
const orNull = (is) => (value) => value === null || is(value);
const exactly = (wanted) => (value) => value === wanted;
const matches = (pattern) => (value) => typeof value === 'string' && pattern.test(value);
const listOf = (is) => (value) => Array.isArray(value) && value.every(is);
const encoded = (fits = () => true) => (value) => {
  const bytes = fromBase64url(value);
  return bytes !== null && bytes.length > 0 && fits(bytes);
};
const fields = (wanted) => (value) => isObject(value) && Object.keys(value).length === Object.keys(wanted).length
  && Object.entries(wanted).every(([name, is]) => Object.hasOwn(value, name) && is(value[name]));

const hash = matches(/^[0-9a-f]{64}$/);
const id = encoded();

// the day has to exist, and Date moves one that does not on to the next month
function moment(value) {
  if (!matches(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/)(value)) return false;
  const at = new Date(value);
  return !Number.isNaN(at.getTime()) && at.toISOString() === value.replace('Z', '.000Z');
}
export const secondsOf = (value) => Date.parse(value) / 1000;

function urlOf(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}
const site = (value) => text(value) && urlOf(`https://${value}`)?.hostname === value;
const page = (value) => text(value) && urlOf(value)?.origin === value;
const pages = (value) => listOf(page)(value) && value.length > 0;

const proof = fields({
  authenticatorData: encoded((bytes) => bytes.length >= 37),
  clientDataJSON: encoded(),
  signature: encoded(),
});

export const isSigned = fields({
  key: id,
  proof,
  session: orNull(fields({
    public: encoded((bytes) => bytes.length === 65 && bytes[0] === 4),
    from: moment,
    until: moment,
    signature: encoded((bytes) => bytes.length === 64),
  })),
});

const hasAnswerFields = fields({
  form: exactly(formOf(FORMS.answer)),
  board: text,
  item: text,
  kind: text,
  print: matches(/^1:[0-9a-f]{64}$/),
  pick: orNull(whole(1)),
  words: orNull(text),
  files: listOf(fields({ sha256: hash, bytes: whole(0), type: text, name: text, says: orNull(text), goes_out: exactly(false) })),
  person: text,
  key: id,
  at: moment,
});

// one with no option, no words and no file says nothing
export const isAnswer = (value) => hasAnswerFields(value) && (value.pick !== null || value.words !== null || value.files.length > 0);

const isVouched = fields({
  form: exactly(formOf(FORMS.key)), person: text, key: id, public: hash, site, pages, by: id, at: moment, signed: isSigned,
});

export const isEnding = fields({ form: exactly(formOf(FORMS.end)), person: text, key: id, by: id, at: moment, signed: isSigned });
// the person's word that ended a key: it has no form and no signed, so nobody takes it for a signature
export const isWordOfEnd = fields({ words: text, at: moment, on: text });

const ENTRY = { id, public: encoded(), site, pages, from: moment, until: orNull(text) };
const isFirst = fields(ENTRY);
const isVouchedFor = fields({ ...ENTRY, vouched: isVouched });
// Who ended a key is asked apart: until alone ends it, so nothing that stands in ended makes an entry unreadable.
export function isEntry(value) {
  if (!isObject(value)) return false;
  const { ended, ...rest } = value;
  return isFirst(rest) || isVouchedFor(rest);
}
