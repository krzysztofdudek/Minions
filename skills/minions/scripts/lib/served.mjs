import { git } from './git.mjs';
import { unescaped } from './util.mjs';
import { nearestRequirements } from './door.mjs';
import { tenseOf } from './tree.mjs';
import { canBack } from './backing.mjs';
import { changeWaits, namesCriterion } from './state.mjs';
import { earlierOf, earlierText } from './rewording.mjs';
import { sameCriterion } from './rebase.mjs';
import { breaksAt } from './proofs.mjs';

// What a landing serves and what it brings to the tree. Each card serves the requirements it stands under and the changes on their way it builds,
// each read at the version of its text then. The tests a branch adds, removes or edits are read from its diff: a test file's declarations by name,
// and a named test by its name in the files the branch changed. Nothing here reads a commit's subject.

const TEST_FILE = /(^|\/)(tests?|specs?|__tests__|e2e)\/|(^|\/)([^/]*(\.(test|spec)|_(test|spec))\.[^/.]+|test_[^/]*\.py)$/i;
const DECLARATIONS = [
  /\b(?:test|it)(?:\.only)?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])+)\1/g,
  /^\s*(?:async\s+)?def\s+(test_\w+)/g,
  /^\s*func\s+(Test\w+)\s*\(/g,
];

export const isTestFile = (file) => TEST_FILE.test(file);

function declared(line) {
  const out = [];
  for (const re of DECLARATIONS) {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) out.push(unescaped(m[2] ?? m[1]));
  }
  return out;
}

// the last part of a name a report writes after its suite or class ("board > pin"), as the files hold it
const ownName = (name) => name.split(' > ').at(-1);

const criterionKey = (card, index) => `${card.no}.${index + 1}`;

function servedOf(b, card) {
  const requirements = nearestRequirements(b, card).filter((r) => canBack(b, r)).map((r) => ({ requirement: r.id, text: r.textN ?? r.agreed?.n ?? r.n, tense: tenseOf(b, card, r) ?? null }));
  const changes = [...b.travelling].map((id) => b.changes.get(id)).filter((ch) => ch && !ch.dropped && !ch.inForce && ch.cards.includes(card.id)).map((ch) => ({ change: ch.id, text: ch.rewrites?.at(-1)?.n ?? ch.n }));
  return { requirements, changes };
}

const runCriteria = (card) => card.criteria.map((c, i) => ({ c, i })).filter((x) => x.c.by === 'run');

// a requirement the card builds is brought by the landing after which each of its criteria is named by a card in the product or met on the target, and no other
// card that names one is still to land
function endsWith(b, card, r, along) {
  for (const w of b.onItsWay(r)) {
    if (!w.ch.cards.includes(card.id)) continue;
    if (w.part?.what !== 'new') return false;
    const waits = changeWaits(b, w.ch, new Set([...along, card.id]));
    return !waits.open.length && !waits.lacking.length;
  }
  const cards = b.requirementState(r).cut.filter((c) => c.kind !== 'requirement');
  const inNow = (c) => c.id === card.id || along.has(c.id) || !!(c.landed || c.done);
  if (cards.some((c) => !inNow(c) && r.criteria.some((x) => namesCriterion(c, r, x)))) return false;
  const met = b.criteriaMet(r);
  return r.criteria.every((x, i) => met[i].met || cards.some((c) => inNow(c) && namesCriterion(c, r, x)));
}

const hasTest = (b, owner, index) => !!(b.namedTests(owner, index) || b.testsOf(owner, index).length);

// the [run] criteria a card brings: those of each requirement it builds, when its landing is the one that brings the requirement into force
function broughtCriteria(b, card, along = new Set()) {
  const out = [];
  for (const r of nearestRequirements(b, card)) {
    if (!canBack(b, r) || tenseOf(b, card, r) !== 'builds' || !endsWith(b, card, r, along)) continue;
    for (const { i } of runCriteria(r)) out.push({ owner: r, index: i });
  }
  return out;
}

// another card of the same change, not in yet, that brings the same criterion: the last of them names its test
function othersBring(b, card, index, along) {
  const from = card.whence?.[index];
  const siblings = new Set([...b.travelling].map((id) => b.changes.get(id)).filter((ch) => ch && !ch.dropped && !ch.inForce && ch.cards.includes(card.id)).flatMap((ch) => ch.cards));
  return b.cardsOf([...siblings]).some((c) => c.id !== card.id && !along.has(c.id) && c.mark !== 'dropped' && !c.landed && !c.done
    && (c.whence ?? []).some((x, k) => x.ref === from?.ref && sameCriterion(c.criteria[k], card.criteria[index])));
}

// the [run] criteria a test the card adds can stand on: those of the requirements it serves, the criterion it breaks, and its own; one a card names is the requirement's, under either number
export function servedCriteria(b, card) {
  const out = [];
  const add = (owner, index) => {
    if (!out.some((x) => x.owner.id === owner.id && x.index === index)) out.push({ owner, index });
  };
  for (const r of nearestRequirements(b, card)) if (canBack(b, r)) for (const { i } of runCriteria(r)) add(r, i);
  for (const { req, index } of breaksAt(b, card)) if (req.criteria[index].by === 'run') add(req, index);
  for (const { i } of runCriteria(card)) {
    const at = b.leafAt(card, i);
    if (at) add(at.req, at.index);
    else add(card, i);
  }
  return out;
}

function diffLines(dir, from, to, files) {
  if (!files.length) return '';
  return git(dir, ['diff', '--no-renames', '--no-color', '-U0', from, to, '--', ...files], { allowFail: true }).out;
}

function changedFiles(dir, from, to) {
  return git(dir, ['diff', '--no-renames', '--name-only', from, to], { allowFail: true }).out.split('\n').filter(Boolean);
}

// the tests a branch declares that were not declared in the lines it took away
function addedTests(dir, from, to) {
  const files = changedFiles(dir, from, to).filter(isTestFile);
  const plus = new Set();
  const minus = new Set();
  for (const line of diffLines(dir, from, to, files).split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) for (const n of declared(line.slice(1))) plus.add(n);
    if (line.startsWith('-')) for (const n of declared(line.slice(1))) minus.add(n);
  }
  return [...plus].filter((n) => !minus.has(n));
}

function found(dir, rev, names, files = null) {
  if (!names.length || (files && !files.length)) return new Set();
  const where = [rev, ...(files ? ['--', ...files] : [])];
  const r = git(dir, ['grep', '-F', '-o', '-h', '-f', '-', ...where], { allowFail: true, input: `${names.join('\n')}\n` });
  const out = new Set(r.out.split('\n').filter(Boolean));
  // a title is written in a string, so a quote or a letter of it can stand as an escape there
  const left = names.filter((n) => !out.has(n));
  if (!left.length) return out;
  const written = git(dir, ['grep', '-h', '-F', '-e', '\\', ...where], { allowFail: true }).out.split('\n').map(unescaped).join('\n');
  for (const name of left) if (written.includes(name)) out.add(name);
  return out;
}

// every test a criterion names, with the card and criterion that name it; the result of a check itself is no test a file holds
export function namedTestsOf(b, repo = null) {
  const out = [];
  for (const c of b.cards.values()) {
    if (!c.named || !b.sameRepo(c.repo, repo) || c.mark === 'dropped') continue;
    for (const [k, n] of Object.entries(c.named)) for (const test of (n.tests ?? []).filter((t) => t !== n.check)) out.push({ owner: c, index: Number(k), test, check: n.check });
  }
  return out;
}

// the named tests the branch takes out: held by a test file it changed before, held by no file after
function goneNamed(b, dir, from, to, repo = null) {
  const named = namedTestsOf(b, repo);
  const files = changedFiles(dir, from, to).filter(isTestFile);
  const names = [...new Set(named.map((x) => ownName(x.test)))];
  const before = found(dir, from, names, files);
  const after = found(dir, to, [...before]);
  return named.filter((x) => before.has(ownName(x.test)) && !after.has(ownName(x.test)));
}

export function heldAt(dir, rev, name) {
  return found(dir, rev, [ownName(name)]).size > 0;
}

function spans(text, name) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => unescaped(l).includes(name));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (declared(lines[i]).length) {
    end = i;
    break;
  }
  return { start: start + 1, end: end + 1 };
}

// the named tests whose lines the branch changes: a hunk of a file that held the name before falls between its line and the next test's
function editedNamed(b, dir, from, to, repo = null) {
  const named = namedTestsOf(b, repo).filter((x) => x.owner.kind === 'requirement');
  if (!named.length) return [];
  const files = changedFiles(dir, from, to).filter(isTestFile);
  const holds = found(dir, from, [...new Set(named.map((x) => ownName(x.test)))], files);
  const out = [];
  for (const file of files) {
    const mine = named.filter((x) => holds.has(ownName(x.test)));
    if (!mine.length) continue;
    const text = git(dir, ['show', `${from}:${file}`], { allowFail: true });
    if (!text.ok) continue;
    const hunks = [...diffLines(dir, from, to, [file]).matchAll(/^@@ -(\d+)(?:,(\d+))? /gm)].map((m) => ({ at: Number(m[1]), n: m[2] == null ? 1 : Number(m[2]) }));
    for (const x of mine) {
      const s = spans(text.out, ownName(x.test));
      if (!s) continue;
      const touched = hunks.some((h) => (h.n === 0 ? h.at >= s.start && h.at < s.end : h.at < s.end && h.at + h.n > s.start));
      if (touched && !out.includes(x)) out.push(x);
    }
  }
  return out;
}

// the check whose runs prove a criterion's tests by name: its own, when that check reads each test's outcome, else the landing check or the first that does
function namingCheck(b, owner, index) {
  const crit = owner.criteria[index];
  if (crit.check) return b.config.check(crit.check)?.outcomes ? crit.check : null;
  const land = b.config.landCheck();
  if (land && b.config.check(land)?.outcomes) return land;
  return b.config.checks().find((c) => c.outcomes)?.name ?? null;
}

// the check a report names itself, in place of one of its tests
const checkItself = (b, crit, tests) => tests.find((t) => b.config.check(t) && tests.length === 1 && (crit.check ?? t) === t) ?? null;

const keysText = (pool) => pool.map((x) => criterionKey(x.owner, x.index)).join(', ');

const namedByText = (text) => ownName(String(text ?? '').replace(/^\s*test:\s*/i, '').trim());

function addPool(pool, more, card) {
  for (const x of more) if (!pool.some((y) => y.owner.id === x.owner.id && y.index === x.index)) pool.push({ ...x, card });
  return pool;
}

// each test a report names on a criterion: its name, or {"test", "why"} for one named on the criterion's earlier text that still covers it
function testsGiven(v) {
  if (!Array.isArray(v) || !v.length) return null;
  const out = v.map((x) => (typeof x === 'string' ? { test: x.trim(), why: null } : { test: typeof x?.test === 'string' ? x.test.trim() : '', why: typeof x?.why === 'string' && x.why.trim() ? x.why.trim() : null }));
  return out.every((x) => x.test) ? out : null;
}

function accountsOf(raw, refuse) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) refuse('"test_accounts" is a list: {"test": "<its name>", "renamed": "<its new name>"} or {"test": "<its name>", "gone": "<the part that retires or changes its criterion>"}');
  return raw.map((x, i) => {
    const at = `test account ${i + 1}`;
    if (!x || typeof x !== 'object' || typeof x.test !== 'string' || !x.test.trim()) refuse(`${at} names no test: {"test": "<its name>", …}`);
    const renamed = typeof x.renamed === 'string' && x.renamed.trim() ? x.renamed.trim() : null;
    const gone = typeof x.gone === 'string' && x.gone.trim() ? x.gone.trim() : null;
    if (!renamed === !gone) refuse(`${at} ("${x.test}") says one thing: "renamed": "<its new name>", or "gone": "<the part that retires or changes its criterion>"`);
    return { test: x.test.trim(), renamed, gone };
  });
}

// a named test may go only with a part of a change this batch builds that retires or changes its criterion, or with a card of the batch whose own criterion it is
function mayGo(b, g, done) {
  if (done.some((c) => c.id === g.owner.id)) return true;
  if (g.owner.kind !== 'requirement') return false;
  return b.onItsWay(g.owner).some((w) => done.some((c) => w.ch.cards.includes(c.id)) && (w.part?.what === 'retire' || (w.part?.set && 'criteria' in w.part.set)));
}

// The report of a batch against what its cards serve: a test it adds stands on the criterion the report names for it, one whose text names it exactly,
// and no other: a test the report names on no criterion stands on nothing, and nothing is recorded or refused for it. Every [run] criterion a card brings names its tests, a named test the branch takes out is accounted for, and a named test of a requirement the batch
// does not serve that it edits is listed for a review. What it returns is written with the report.
export function checkReport(b, batch, { data, cards, dir, from, tip, refuse }) {
  const done = Object.entries(cards).filter(([, v]) => v.state === 'done').map(([id]) => b.cards.get(id)).filter(Boolean);
  const along = new Set(done.map((c) => c.id));
  const raws = data?.cards && typeof data.cards === 'object' ? data.cards : {};
  const rawOf = (card) => raws[card.no] ?? raws[String(card.no)] ?? raws[card.id] ?? null;
  const placed = [];
  const pool = [];
  for (const card of done) {
    const own = addPool(addPool([], broughtCriteria(b, card, along), card), servedCriteria(b, card), card);
    addPool(pool, own, card);
    const raw = rawOf(card);
    const given = raw && typeof raw === 'object' ? raw.tests : null;
    if (given == null) continue;
    if (Array.isArray(given)) {
      const list = testsGiven(given);
      if (!list) refuse(`card ${card.no}: "tests" lists test names, each one string or {"test": "<its name>", "why": "<why it still covers the changed text>"}`);
      if (own.length !== 1) refuse(`card ${card.no}: "tests" as a list stands on its one [run] criterion, and it serves ${own.length ? `${own.length}: ${keysText(own)}` : 'none'}; ${own.length ? 'say which: "tests": {"<criterion>": ["<test>", …]}' : 'leave "tests" out: a test named on no criterion is not refused'}`);
      placed.push({ card, owner: own[0].owner, index: own[0].index, tests: list.map((t) => t.test), whys: list });
      continue;
    }
    if (typeof given !== 'object') refuse(`card ${card.no}: "tests" is a list of test names, or {"<criterion>": ["<test>", …]}`);
    for (const [key, list] of Object.entries(given)) {
      const at = key.startsWith(`${card.no}.`) ? b.leafAt(card, Number(key.slice(String(card.no).length + 1)) - 1) : null;
      const hit = own.find((x) => (at ? x.owner.id === at.req.id && x.index === at.index : criterionKey(x.owner, x.index) === key || (x.owner.id === card.id && key === String(x.index + 1))));
      if (!hit) refuse(`card ${card.no}: "tests" names ${key}, which is no [run] criterion it serves${own.length ? `: it serves ${keysText(own)}` : ''}`);
      const named = testsGiven(list);
      if (!named) refuse(`card ${card.no}: "tests" of ${key} lists test names, each one string or {"test": "<its name>", "why": "<why it still covers the changed text>"}`);
      placed.push({ card, owner: hit.owner, index: hit.index, tests: named.map((t) => t.test), whys: named });
    }
  }
  const accounts = accountsOf(data?.test_accounts, refuse);
  const named = namedTestsOf(b, batch.repo ?? null);
  const renames = [];
  for (const g of goneNamed(b, dir, from, tip, batch.repo ?? null)) {
    const key = criterionKey(g.owner, g.index);
    const a = accounts.find((x) => ownName(x.test) === ownName(g.test));
    if (!a) refuse(`the test "${g.test}", which ${g.owner.kind === 'requirement' ? 'requirement' : 'card'} ${g.owner.no} names on criterion ${g.index + 1}, is gone from the branch: say what became of it under "test_accounts": {"test": "${g.test}", "renamed": "<its new name>"}, or {"test": "${g.test}", "gone": "<the part that retires or changes criterion ${key}>"}`);
    if (a.renamed) {
      if (!heldAt(dir, tip, a.renamed)) refuse(`"test_accounts" says "${g.test}" is renamed "${a.renamed}", and no file of the branch holds that name`);
      renames.push({ card: g.owner.id, criterion: g.index, from: g.test, to: a.renamed });
      continue;
    }
    if (!mayGo(b, g, done)) refuse(`"test_accounts" says "${g.test}" is gone, and no change this batch builds retires or changes criterion ${key} that names it: put the test back, or say what it was renamed`);
  }
  const added = addedTests(dir, from, tip);
  const renamedTo = new Set(accounts.filter((a) => a.renamed).map((a) => ownName(a.renamed)));
  const placedNames = new Set(placed.flatMap((p) => p.tests.map(ownName)));
  for (const n of added) {
    if (placedNames.has(n) || renamedTo.has(n) || named.some((x) => ownName(x.test) === n)) continue;
    const hits = pool.filter((x) => !b.namedTests(x.owner, x.index)?.every && namedByText(x.owner.criteria[x.index]?.text) === n);
    if (!hits.length) continue;
    for (const x of hits) placed.push({ card: x.card, owner: x.owner, index: x.index, tests: [n] });
    placedNames.add(n);
  }
  for (const card of done) {
    for (const { i } of runCriteria(card)) {
      const at = b.leafAt(card, i);
      const owner = at?.req ?? card;
      const index = at?.index ?? i;
      if (hasTest(b, owner, index) || placed.some((p) => p.owner.id === owner.id && p.index === index) || !namingCheck(b, owner, index) || othersBring(b, card, i, along)) continue;
      const earlier = earlierOf(b, card, i);
      if (!earlier.tests.length && !earlier.probes.length) continue;
      const key = criterionKey(card, i);
      refuse(`card ${card.no}: the text of criterion ${key} ("${card.criteria[i].text.slice(0, 80)}") changed, and ${earlierText(earlier)}, named on the earlier text, no longer ${earlier.tests.length + earlier.probes.length > 1 ? 'prove' : 'proves'} it: name a test on the text as it reads now under card ${card.no}'s "tests": {"${key}": ["<test>"]}, or the same one with why it still covers it: {"${key}": [{"test": "<test>", "why": "…"}]}`);
    }
  }
  for (const card of done) {
    for (const x of broughtCriteria(b, card, along)) {
      // no check reads the outcome of each test, so no name could prove it: a test by command does
      if (hasTest(b, x.owner, x.index) || placed.some((p) => p.owner.id === x.owner.id && p.index === x.index) || !namingCheck(b, x.owner, x.index)) continue;
      const key = criterionKey(x.owner, x.index);
      refuse(`card ${card.no} brings [run] ${x.index + 1} of requirement ${x.owner.no} ("${x.owner.criteria[x.index].text.slice(0, 80)}"), and no test is named on it: name the tests that prove it under card ${card.no}'s "tests": {"${key}": ["<test>", …]}`);
    }
  }
  const served = new Set(done.flatMap((c) => servedOf(b, c).requirements.map((x) => x.requirement)));
  const edits = editedNamed(b, dir, from, tip, batch.repo ?? null).filter((x) => !served.has(x.owner.id)).map((x) => ({ card: x.owner.id, criterion: x.index, test: x.test }));
  const naming = [];
  for (const p of placed) {
    const check = checkItself(b, p.owner.criteria[p.index], p.tests) ?? namingCheck(b, p.owner, p.index);
    if (!check) continue;
    const before = b.namedTests(p.owner, p.index);
    if (before?.every) refuse(`criterion ${criterionKey(p.owner, p.index)} is measured by check ${before.check} over every item of its scope, so no single test stands on it: leave ${p.tests.map((t) => `"${t}"`).join(', ')} out of "tests"`);
    const tests = [...new Set([...(before?.check === check ? before.tests : []), ...p.tests])];
    if (before?.check === check && tests.length === before.tests.length) continue;
    const earlier = earlierOf(b, p.owner, p.index).tests.filter((t) => !before?.tests.includes(t));
    const again = (p.whys ?? []).filter((x) => earlier.includes(x.test));
    const bare = again.find((x) => !x.why);
    if (bare) refuse(`card ${p.card.no}: the test "${bare.test}" was named on the earlier text of criterion ${criterionKey(p.owner, p.index)}, which reads otherwise now: give it with why it still covers it, "tests": {"${criterionKey(p.owner, p.index)}": [{"test": "${bare.test}", "why": "…"}]}, or name another`);
    naming.push({ do: 'criterion.tests', card: p.owner.id, criterion: p.index, check, tests, ...(again.length ? { why: again.map((x) => x.why).join('; ') } : {}), batch: batch.id });
  }
  return {
    placed: placed.map((p) => ({ card: p.card.id, owner: p.owner.id, criterion: p.index, tests: p.tests })),
    accounts, renames, edits, naming,
  };
}

// what a landing records for each card: what it served with the version of its text, its commits, and the tests named on each criterion it brought
export function servedRecord(b, batch, account) {
  const rep = batch.reports.at(-1) ?? null;
  const commitsOf = (id) => [...new Set([...(account.stood?.[id] ?? []), ...(account.commits?.[id] ?? [])])];
  const along = new Set(batch.active);
  const renames = rep?.renames ?? [];
  const after = (owner, index, tests) => tests.map((t) => renames.find((r) => r.card === owner && r.criterion === index && r.from === t)?.to ?? t);
  const out = {};
  for (const id of batch.active) {
    const card = b.cards.get(id);
    if (!card) continue;
    const items = new Map();
    const put = (owner, index, tests) => {
      const k = `${owner}:${index}`;
      const was = items.get(k) ?? { card: owner, criterion: index, tests: [] };
      was.tests = [...new Set([...was.tests, ...after(owner, index, tests)])];
      items.set(k, was);
    };
    for (const x of broughtCriteria(b, card, along)) put(x.owner.id, x.index, b.namedTests(x.owner, x.index)?.tests ?? []);
    for (const p of rep?.placed ?? []) if (p.card === id) put(p.owner, p.criterion, [...(b.namedTests(b.cards.get(p.owner) ?? { named: null }, p.criterion)?.tests ?? []), ...p.tests]);
    out[id] = { ...servedOf(b, card), commits: commitsOf(id), tests: [...items.values()] };
  }
  return out;
}
