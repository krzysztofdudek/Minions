import { cut, hasWords } from './util.mjs';

// The form of a verdict, checked before anything of it is read. A verdict decides whether work lands, so what the tool does not understand in it (a field
// that is missing, misspelt, unknown or of another type) refuses it: read as absent, it would turn a blocking finding into an approval.

const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const got = (x) => cut(x === undefined ? 'nothing' : JSON.stringify(x), 60);

const words = (what) => (x) => (typeof x === 'string' && hasWords(x) ? null : `is ${what}, as one string with words in it`);
const flag = (x) => (typeof x === 'boolean' ? null : 'is true or false');
const number = (x) => (Number.isInteger(x) || (typeof x === 'string' && /\S/.test(x)) ? null : 'is a number or a label');
const list = (of) => (x) => (Array.isArray(x) ? null : `is a list of ${of}`);
const lines = (x) => ([x].flat().length && [x].flat().every((y) => typeof y === 'string' && hasWords(y)) ? null : 'is a list of criteria, each one string that starts with [run] or [see]');
const names = (x) => ([x].flat().every((y) => typeof y === 'string') ? null : 'is a list of names');
const object = (x) => (isObject(x) ? null : 'is one object');
const read = () => null;

const VERDICT = { findings: list('findings, [] when there is none'), covered: words('what you read and tried'), not_covered: words('what you did not look at'), drift: list('entries'), flags: list('judgments'), changelog: read };
const FINDING = {
  title: words('the title of the finding'), blocks: flag, plain: read, why: words('what a user hits'), where: words('the place, file:line'), test: words('the exact name of a result'), check: words('the name of a check'),
  probe: words('one command'), cmd: words('one command'), seen: words('what was seen'), about: number, kind: words('one kind'), difficulty: words('one difficulty'), done: lines, breaks: object, argues: object, beyond: flag, stops: number, adds_to: number, pruned: words('the label of a pruning'),
  for: words('owner'), needs: names, result: words('merge, show or record'), on: words('the name of a branch'),
};
const QUOTED = { card: number, requirement: number, owner: words('the label of a decision or a question'), test: words('the exact name of a test'), criterion: (x) => (Number.isInteger(x) ? null : 'is the number of a criterion'), quote: words('the words it breaks') };
// what a drift entry says of waiting is refused further on, in words of its own
const UNSAID = new Set(['changelog', 'meanwhile', 'nothing_waits']);
const DRIFT = { question: read, context: read, options: list('two to four options'), recommend: number, because: read, meanwhile: read, nothing_waits: read, blocks: read };
const FLAG = { flag: words('the label of a change'), clear: words('why the change is right'), doubt: words('one plain line for the lead') };

const MEANT = { criteria: 'done', command: 'probe', blocking: 'blocks', blocker: 'blocks', card: 'about', description: 'plain', finding: 'findings' };

function apart(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}

function meant(key, fields) {
  const low = key.toLowerCase().replace(/[\s-]+/g, '_');
  const near = Object.keys(fields).map((f) => [apart(low, f), f]).sort((x, y) => x[0] - y[0])[0];
  if (near[0] <= (near[1].length > 4 ? 2 : 1)) return near[1];
  return Object.hasOwn(fields, MEANT[low] ?? '') ? MEANT[low] : null;
}

// a field given as null is a field left out; every other value is of the field's type
function fieldProblem(x, fields, needed = []) {
  for (const key of Object.keys(x)) {
    if (Object.hasOwn(fields, key)) continue;
    const near = meant(key, fields);
    return `has a field the tool does not know, "${cut(key, 40)}"${near ? `: did you mean "${near}"?` : `; it takes ${Object.keys(fields).filter((f) => !UNSAID.has(f)).join(', ')}`}`;
  }
  for (const key of needed) if (x[key] == null) return `lacks "${key}", which ${fields[key](undefined)}`;
  for (const [key, value] of Object.entries(x)) {
    const problem = value == null ? null : fields[key](value);
    if (problem) return `gives "${key}" as ${got(value)}: it ${problem}`;
  }
  return null;
}

function findingProblem(raw) {
  if (!isObject(raw)) return `is ${got(raw)}, not one object with a title`;
  const problem = fieldProblem(raw, FINDING, ['title', 'blocks']);
  if (problem) return problem;
  for (const key of ['breaks', 'argues']) {
    const inner = raw[key] == null ? null : fieldProblem(raw[key], QUOTED);
    if (inner) return `${inner} (in "${key}")`;
    if (raw[key]?.test != null && raw[key].quote != null) return `gives a quote beside a test: a test is named and not quoted (in "${key}")`;
    if (raw[key]?.criterion != null && raw[key].card == null && raw[key].requirement == null) return `gives a criterion that belongs to nothing: "criterion" goes with "card" or "requirement" (in "${key}")`;
  }
  if (raw.check != null && raw.test == null && raw.breaks?.test == null) return 'gives "check" with no "test": it names the check whose result "test" is';
  return null;
}

// JSON.parse keeps the last of two fields of one name and says nothing of the first
export function fieldGivenTwice(text) {
  const open = [];
  let key = null;
  for (const [token] of String(text).matchAll(/"(?:\\.|[^"\\])*"|[{}[\]:]/g)) {
    if (token === '{') open.push(new Set());
    else if (token === '[') open.push(null);
    else if (token === '}' || token === ']') open.pop();
    else if (token !== ':') key = token;
    else {
      const names = open.at(-1);
      const name = JSON.parse(key);
      if (names?.has(name)) return name;
      names?.add(name);
    }
  }
  return null;
}

const titled = (raw) => (typeof raw?.title === 'string' && hasWords(raw.title) ? ` ("${cut(raw.title, 50)}")` : '');

// what the tool does not understand in a verdict, named by its place, or null
export function verdictProblem(data, text = '') {
  const twice = fieldGivenTwice(text);
  if (twice != null) return `the verdict gives "${cut(twice, 40)}" twice in one object, and only one of them would be read`;
  if (!isObject(data)) return `the verdict is ${got(data)}, not one object with "findings"`;
  if (data.changelog != null) return null;
  const top = fieldProblem(data, VERDICT, ['findings']);
  if (top) return `the verdict ${top}`;
  for (const [i, raw] of data.findings.entries()) {
    const problem = findingProblem(raw);
    if (problem) return `finding ${i + 1}${titled(raw)} ${problem}`;
  }
  for (const [name, of, fields] of [['drift entry', data.drift, DRIFT], ['flag entry', data.flags, FLAG]]) {
    for (const [i, raw] of (of ?? []).entries()) {
      // a drift entry of plain text is told, further on, each part a question to the owner needs
      if (name === 'drift entry' && typeof raw === 'string') continue;
      const problem = isObject(raw) ? fieldProblem(raw, fields) : `is ${got(raw)}, not one object`;
      if (problem) return `${name} ${i + 1} ${problem}`;
    }
  }
  return null;
}
