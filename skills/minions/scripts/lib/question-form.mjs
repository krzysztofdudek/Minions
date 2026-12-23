import { hasWords } from './util.mjs';

// The one table of limits of a question to the owner: ask, its help and the specification read it. The numbers are those of the form of
// the owner's own page.
export const LIMITS = {
  short: 45, text: 300, context: 12_000, details: 6000, detailsWords: [15, 400], choice: 120, leads: 400, recommended: 400,
  options: [2, 4], pictures: 12, preview: 6, previewText: 79, stands: 400, stands_short: 25, meanwhile: 200, without: 400,
};

const PARTS = ['short', 'details', 'weight', 'stands', 'stands_short', 'meanwhile', 'without', 'permanent', 'by'];
const FIELDS = ['text', 'context', 'options', 'files', 'links', ...PARTS];
const OPTION_FIELDS = ['choice', 'leads', 'recommended', 'preview'];

export const FILE_FORM = JSON.stringify({
  short: 'the matter for the list', text: 'the question?', context: 'what he needs to know', details: 'what an architect would be told',
  options: [{ choice: 'one way', leads: 'what follows', recommended: 'why you advise it (on one option only)', preview: [['left', 'right']] }, { choice: 'another', leads: 'what follows' }],
  files: ['<card>/<exhibit>'], links: ['https://…'], weight: 1, stands: 'what stands still', stands_short: 'the same, short', meanwhile: 'what is done until he answers', without: 'what happens without an answer', by: '2030-01-31T10:00+01:00', permanent: false,
});

export const limitsLine = () => `the limits, in characters a person counts: short ${LIMITS.short}, text ${LIMITS.text}, context ${LIMITS.context}, details ${LIMITS.details} and ${LIMITS.detailsWords[0]} to ${LIMITS.detailsWords[1]} words, ${LIMITS.options[0]} to ${LIMITS.options[1]} options, choice ${LIMITS.choice}, leads ${LIMITS.leads}, recommended ${LIMITS.recommended}, up to ${LIMITS.pictures} pictures, up to ${LIMITS.preview} pairs of preview with texts of ${LIMITS.previewText}, stands ${LIMITS.stands}, stands_short ${LIMITS.stands_short} (only with weight 1 to 3), meanwhile ${LIMITS.meanwhile}, without ${LIMITS.without}`;

const segmenter = new Intl.Segmenter();
export function charCount(text) {
  let n = 0;
  for (const _ of segmenter.segment(text)) n++;
  return n;
}

const wordCount = (text) => (text.match(/[\p{L}\d][^\s]*/gu) ?? []).length;
const isPicture = (look) => !/^(https?:|plan)/i.test(look);

// every part over its limit, each with its length and the limit, so that one rewrite settles all of them
export function overLimits(p) {
  const over = [];
  const check = (part, text, most, is = 'is') => {
    if (typeof text !== 'string') return;
    const n = charCount(text);
    if (n > most) over.push(`${part} ${is} ${n} characters, at most ${most}`);
  };
  const a = p.asked ?? {};
  check('the short name', a.short, LIMITS.short);
  check('the question', p.text, LIMITS.text);
  check('the context', p.context, LIMITS.context);
  check('the details', a.details, LIMITS.details, 'are');
  if (typeof a.details === 'string') {
    const n = wordCount(a.details);
    const [least, most] = LIMITS.detailsWords;
    if (n < least || n > most) over.push(`the details are ${n} words, from ${least} to ${most}`);
  }
  for (const [i, o] of (p.options ?? []).entries()) {
    check(`option ${i + 1}, the choice`, o.choice, LIMITS.choice);
    check(`option ${i + 1}, what it leads to`, o.leads, LIMITS.leads);
    if (o.preview?.length > LIMITS.preview) over.push(`option ${i + 1} has ${o.preview.length} pairs in its preview, at most ${LIMITS.preview}`);
    for (const [j, pair] of (o.preview ?? []).entries()) for (const t of pair) check(`option ${i + 1}, pair ${j + 1} of its preview`, t, LIMITS.previewText);
  }
  check('the reason', p.because, LIMITS.recommended);
  const pictures = (p.look ?? []).filter(isPicture).length;
  if (pictures > LIMITS.pictures) over.push(`the pictures and files are ${pictures}, at most ${LIMITS.pictures}`);
  check('what stands still', a.stands, LIMITS.stands);
  check('what stands still in short', a.stands_short, LIMITS.stands_short);
  check('what is done meanwhile', a.meanwhile, LIMITS.meanwhile);
  check('what happens without an answer', a.without, LIMITS.without);
  return over;
}

const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const string = (x) => typeof x === 'string' && hasWords(x);
const MOMENT = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/;

// The form of a question file. Returns { faults } or { parts }, the parts as the options of the command line give them.
export function readQuestion(data, { now }) {
  if (!isObject(data)) return { faults: ['it is not one object'] };
  const faults = [];
  for (const k of Object.keys(data)) if (!FIELDS.includes(k)) faults.push(`"${k}": there is no such part`);
  const given = (k) => data[k] != null;
  const words = (k, x) => {
    if (string(x)) return x.trim();
    faults.push(`"${k}": it is one string with words in it`);
    return undefined;
  };
  const strings = (k) => {
    if (!given(k)) return [];
    if (Array.isArray(data[k]) && data[k].every(string)) return data[k].map((x) => x.trim());
    faults.push(`"${k}": it is a list of strings`);
    return [];
  };
  const asked = {};
  for (const k of ['short', 'details', 'stands', 'stands_short', 'meanwhile', 'without']) if (given(k)) asked[k] = words(k, data[k]);
  if (given('weight')) {
    if ([0, 1, 2, 3].includes(data.weight)) asked.weight = data.weight;
    else faults.push('"weight": 0 nothing stands still, 1 and 2 something waits, 3 work stands');
  }
  if (given('stands_short') && ![1, 2, 3].includes(data.weight)) faults.push('"stands_short": only with a "weight" of 1 to 3');
  if (given('permanent')) {
    if (typeof data.permanent === 'boolean') asked.permanent = data.permanent;
    else faults.push('"permanent": true or false');
  }
  if (given('by')) {
    const at = typeof data.by === 'string' && MOMENT.test(data.by) ? Date.parse(data.by) : NaN;
    if (at > now) asked.by = data.by;
    else faults.push('"by": a moment still to come, with its hour, such as 2030-01-31T10:00+01:00');
  }
  const options = [];
  let recommend = null;
  let because;
  if (given('options') && !Array.isArray(data.options)) faults.push('"options": a list of two to four');
  for (const [i, o] of (Array.isArray(data.options) ? data.options : []).entries()) {
    const at = `option ${i + 1}`;
    if (!isObject(o)) { faults.push(`"${at}": one object with "choice" and "leads"`); continue; }
    for (const k of Object.keys(o)) if (!OPTION_FIELDS.includes(k)) faults.push(`"${at}, ${k}": there is no such part`);
    const option = { choice: o.choice == null ? '' : words(`${at}, choice`, o.choice) ?? '', leads: o.leads == null ? null : words(`${at}, leads`, o.leads) ?? null };
    if (o.recommended != null) {
      if (recommend != null) faults.push(`"${at}, recommended": option ${recommend} is recommended already; only one is`);
      else [recommend, because] = [i + 1, words(`${at}, recommended`, o.recommended)];
    }
    if (o.preview != null) {
      if (Array.isArray(o.preview) && o.preview.every((x) => Array.isArray(x) && x.length === 2 && x.every(string))) option.preview = o.preview;
      else faults.push(`"${at}, preview": a list of pairs of short texts`);
    }
    options.push(option);
  }
  const text = given('text') ? words('text', data.text) : undefined;
  const context = given('context') ? words('context', data.context) : undefined;
  const look = [...strings('files'), ...strings('links')];
  for (const link of strings('links')) if (!/^https?:\/\/\S+$/i.test(link)) faults.push(`"links": ${link} is no http or https address`);
  return faults.length ? { faults } : { parts: { text, context, options, recommend, because, look, asked: Object.keys(asked).length ? asked : undefined } };
}
