import { hasWords } from './util.mjs';

// The one table of limits of a question to the owner: ask, its help and the specification read it. The numbers are those of the form of
// the owner's own page.
export const LIMITS = {
  short: 45, text: 300, context: 12_000, details: 6000, detailsWords: [15, 400], choice: 120, leads: 400, recommended: 400,
  options: [2, 4], pictures: 12, preview: 6, previewText: 79, stands: 400, stands_short: 25, meanwhile: 200, without: 400,
  ownLeads: 200, steps: 20, stepText: 600, stepCopy: 2000,
};

const PARTS = ['short', 'details', 'weight', 'stands', 'stands_short', 'meanwhile', 'without', 'permanent', 'by'];
const FIELDS = ['text', 'context', 'options', 'files', 'links', ...PARTS];
const OPTION_FIELDS = ['choice', 'leads', 'recommended', 'preview'];
// which parts a kind of thing that waits takes; a question takes its own five and the options, a text to agree and a task of his own what only their asker can write
const KIND_FIELDS = { question: FIELDS, text: ['text', 'context', 'files', 'links', 'leads', ...PARTS], task: ['text', 'context', 'files', 'links', 'leads', 'steps', ...PARTS] };
const STEP_FIELDS = ['text', 'copy', 'link'];

export const FILE_FORM = JSON.stringify({
  short: 'the matter for the list', text: 'the question?', context: 'what he needs to know', details: 'what an architect would be told',
  options: [{ choice: 'one way', leads: 'what follows', recommended: 'why you advise it (on one option only)', preview: [['left', 'right']] }, { choice: 'another', leads: 'what follows' }],
  files: ['<card>/<exhibit>'], links: ['https://…'], weight: 1, stands: 'what stands still', stands_short: 'the same, short', meanwhile: 'what is done until he answers', without: 'what happens without an answer', by: '2030-01-31T10:00+01:00', permanent: false,
});

export const limitsLine = () => `the limits, in characters a person counts: short ${LIMITS.short}, text ${LIMITS.text}, context ${LIMITS.context}, details ${LIMITS.details} and ${LIMITS.detailsWords[0]} to ${LIMITS.detailsWords[1]} words, ${LIMITS.options[0]} to ${LIMITS.options[1]} options, choice ${LIMITS.choice}, leads ${LIMITS.leads}, recommended ${LIMITS.recommended}, up to ${LIMITS.pictures} pictures, up to ${LIMITS.preview} pairs of preview with texts of ${LIMITS.previewText}, stands ${LIMITS.stands}, stands_short ${LIMITS.stands_short} (only with weight 1 to 3), meanwhile ${LIMITS.meanwhile}, without ${LIMITS.without}`;

export const PARTS_FILE_FORM = JSON.stringify({
  short: 'the matter for the list', text: 'what to do', context: 'what he needs to know', details: 'what an architect would be told',
  leads: 'what follows his answer', steps: [{ text: 'what he does', copy: 'a command to copy', link: 'https://…' }], files: ['<card>/<exhibit>', { file: '<card>/<exhibit>', goes_out: true }], links: ['https://…'],
  weight: 1, stands: 'what stands still', stands_short: 'the same, short', meanwhile: 'what is done until he answers', without: 'what happens without an answer', by: '2030-01-31T10:00+01:00', permanent: false,
});

export const partsLimitsLine = () => `the limits are those of a question, with leads ${LIMITS.ownLeads}, up to ${LIMITS.steps} steps (only for his own task), a step's text ${LIMITS.stepText}, its command to copy ${LIMITS.stepCopy}, its address an https one; goes_out stands only on a file of a text that goes out`;

const segmenter = new Intl.Segmenter();
function charCount(text) {
  let n = 0;
  for (const _ of segmenter.segment(text)) n++;
  return n;
}

const wordCount = (text) => (text.match(/[\p{L}\d][^\s]*/gu) ?? []).length;
const isPicture = (look) => !/^(https?:|plan)/i.test(look);

// every part over its limit, each with its length and the limit, so that one rewrite settles all of them
export function overLimits(p) {
  const over = [];
  const add = (part, problem) => over.push({ part, problem });
  const check = (part, text, most, is = 'it is') => {
    if (typeof text !== 'string') return;
    const n = charCount(text);
    if (n > most) add(part, `${is} ${n} characters, at most ${most}`);
  };
  const a = p.asked ?? {};
  check('the short name', a.short, LIMITS.short);
  check('the question', p.text, LIMITS.text);
  check('the context', p.context, LIMITS.context);
  check('the details', a.details, LIMITS.details, 'they are');
  if (typeof a.details === 'string') {
    const n = wordCount(a.details);
    const [least, most] = LIMITS.detailsWords;
    if (n < least || n > most) add('the details', `they are ${n} words, from ${least} to ${most}`);
  }
  const options = p.options ?? [];
  if (options.length > LIMITS.options[1]) add('the number of options', `there are ${options.length}: give two to four`);
  for (const [i, o] of options.entries()) {
    const at = `option ${i + 1}`;
    check(at, o.choice, LIMITS.choice, 'its choice is');
    check(at, o.leads, LIMITS.leads, 'what it leads to is');
    if (o.preview?.length > LIMITS.preview) add(at, `its preview has ${o.preview.length} pairs, at most ${LIMITS.preview}`);
    for (const [j, pair] of (o.preview ?? []).entries()) for (const t of pair) check(at, t, LIMITS.previewText, `pair ${j + 1} of its preview is`);
  }
  check('the reason', p.because, LIMITS.recommended);
  const pictures = (p.look ?? []).filter(isPicture).length;
  if (pictures > LIMITS.pictures) add('the pictures and files', `they are ${pictures}, at most ${LIMITS.pictures}`);
  check('what stands still', a.stands, LIMITS.stands);
  check('what stands still in short', a.stands_short, LIMITS.stands_short);
  check('what is done meanwhile', a.meanwhile, LIMITS.meanwhile);
  check('what happens without an answer', a.without, LIMITS.without);
  check('what follows', a.leads, LIMITS.ownLeads);
  if (a.steps?.length > LIMITS.steps) add('the steps', `there are ${a.steps.length}, at most ${LIMITS.steps}`);
  for (const [i, step] of (a.steps ?? []).entries()) {
    check(`step ${i + 1}`, step.text, LIMITS.stepText, 'its text is');
    check(`step ${i + 1}`, step.copy, LIMITS.stepCopy, 'what there is to copy is');
  }
  return over;
}

const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const string = (x) => typeof x === 'string' && hasWords(x);
const MOMENT = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/;

// A moment with its hour. One written without a zone is the time of this computer, and is written down with its zone.
export function momentOf(x) {
  const m = typeof x === 'string' ? MOMENT.exec(x) : null;
  if (!m) return null;
  const [y, month, day, hour, minute, second] = m.slice(1, 7).map((n) => Number(n ?? 0));
  const days = new Date(Date.UTC(y, month, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > days || hour > 23 || minute > 59 || second > 59) return null;
  if (m[7]) return x;
  const east = -new Date(y, month - 1, day, hour, minute, second).getTimezoneOffset();
  const two = (n) => String(n).padStart(2, '0');
  return `${x}${east < 0 ? '-' : '+'}${two(Math.floor(Math.abs(east) / 60))}:${two(Math.abs(east) % 60)}`;
}

const NAMES = { short: 'the short name', text: 'the question', context: 'the context', details: 'the details', stands: 'what stands still', stands_short: 'what stands still in short', meanwhile: 'what is done meanwhile', without: 'what happens without an answer' };

function stepsOf(list, fault, words) {
  if (!Array.isArray(list)) {
    fault('the steps', '"steps" is a list');
    return undefined;
  }
  return list.map((s, i) => {
    const at = `step ${i + 1}`;
    if (!isObject(s)) {
      fault(at, 'it is one object with "text" and, where it has one, "copy" or "link"');
      return { text: '', copy: null, link: null };
    }
    for (const k of Object.keys(s)) if (!STEP_FIELDS.includes(k)) fault(at, `there is no such part as "${k}"`);
    const step = { text: words(at, s.text, 'its text'), copy: s.copy == null ? null : words(at, s.copy, 'what there is to copy') ?? null, link: s.link == null ? null : words(at, s.link, 'its address') ?? null };
    if (step.link && !/^https:\/\/\S+$/i.test(step.link)) fault(at, `${step.link} is no https address`);
    return step;
  });
}

// The form of a question file: { faults, parts }, the parts as the options of the command line give them, those that do not stand left
// out. There are no parts when the file is not one object.
export function readQuestion(data, { now, kind = 'question' }) {
  const faults = [];
  const fault = (part, problem, field) => faults.push({ part, problem, ...(field ? { field } : {}) });
  if (!isObject(data)) return { faults: [{ part: 'the file', problem: 'it is not one object' }] };
  for (const k of Object.keys(data)) if (!KIND_FIELDS[kind].includes(k)) fault(`"${k}"`, 'there is no such part');
  const given = (k) => data[k] != null;
  const words = (part, x, what = 'it', field) => {
    if (string(x)) return x.trim();
    fault(part, `${what} is one string with words in it`, field);
    return undefined;
  };
  const strings = (k) => {
    if (!given(k)) return [];
    if (Array.isArray(data[k]) && data[k].every(string)) return data[k].map((x) => x.trim());
    fault('what there is to look at', `"${k}" is a list of strings`);
    return [];
  };
  const asked = {};
  for (const k of ['short', 'details', 'stands', 'stands_short', 'meanwhile', 'without']) if (given(k)) asked[k] = words(NAMES[k], data[k]);
  if (given('weight')) {
    if ([0, 1, 2, 3].includes(data.weight)) asked.weight = data.weight;
    else fault('the weight', '"weight" is 0 when nothing stands still, 1 or 2 when something waits, 3 when work stands');
  }
  if (given('stands_short') && ![1, 2, 3].includes(data.weight)) fault(NAMES.stands_short, 'it goes only with a "weight" of 1 to 3');
  if (given('permanent')) {
    if (typeof data.permanent === 'boolean') asked.permanent = data.permanent;
    else fault('"permanent"', 'it is true or false');
  }
  if (given('by')) {
    const at = momentOf(data.by);
    if (at && Date.parse(at) > now) asked.by = at;
    else fault('"by"', 'it is a moment still to come on a day that exists, with its hour, such as 2030-01-31T10:00+01:00');
  }
  const options = [];
  let recommend = null;
  let because;
  if (given('options') && !Array.isArray(data.options)) fault('the number of options', '"options" is a list of two to four');
  for (const [i, o] of (Array.isArray(data.options) ? data.options : []).entries()) {
    const at = `option ${i + 1}`;
    if (!isObject(o)) {
      fault(at, 'it is one object with "choice" and "leads"');
      options.push({ choice: '', leads: null });
      continue;
    }
    for (const k of Object.keys(o)) if (!OPTION_FIELDS.includes(k)) fault(at, `there is no such part as "${k}"`, k);
    const option = { choice: o.choice == null ? '' : words(at, o.choice, 'its choice', 'choice') ?? '', leads: o.leads == null ? null : words(at, o.leads, 'what it leads to', 'leads') ?? null };
    if (o.recommended != null) {
      if (recommend != null) fault('the recommendation', `option ${recommend} is recommended already; only one is`);
      else [recommend, because] = [i + 1, words('the reason', o.recommended)];
    }
    if (o.preview != null) {
      if (Array.isArray(o.preview) && o.preview.every((x) => Array.isArray(x) && x.length === 2 && x.every((t) => typeof t === 'string'))) option.preview = o.preview;
      else fault(at, 'its preview is a list of pairs of short texts', 'preview');
    }
    options.push(option);
  }
  const text = given('text') ? words(NAMES.text, data.text) : undefined;
  const context = given('context') ? words(NAMES.context, data.context) : undefined;
  const links = strings('links');
  for (const link of links) if (!/^https?:\/\/\S+$/i.test(link)) fault('what there is to look at', `${link} is no http or https address`);
  if (kind !== 'question') {
    const files = [];
    if (given('files') && !Array.isArray(data.files)) fault('what there is to look at', '"files" is a list');
    for (const f of Array.isArray(data.files) ? data.files : []) {
      const file = typeof f === 'string' ? f : f?.file;
      const goes = isObject(f) ? f.goes_out : false;
      if (!string(file) || (isObject(f) && Object.keys(f).some((k) => !['file', 'goes_out'].includes(k))) || typeof (goes ?? false) !== 'boolean') fault('what there is to look at', 'a file is "<card>/<exhibit>" or {"file": "<card>/<exhibit>", "goes_out": true}');
      else if (goes && kind !== 'text') fault('what there is to look at', `${file} leaves with no text: "goes_out" stands only on a file of a text that goes out`);
      else files.push({ file: file.trim(), goes_out: goes ?? false });
    }
    const leads = given('leads') ? words('what follows', data.leads) : undefined;
    const steps = given('steps') ? stepsOf(data.steps, fault, words) : undefined;
    return { faults, parts: { text, context, files, links, leads, steps, asked } };
  }
  const look = [...strings('files'), ...links];
  return { faults, parts: { text, context, options, recommend, because, look, asked: Object.keys(asked).length ? asked : undefined } };
}
