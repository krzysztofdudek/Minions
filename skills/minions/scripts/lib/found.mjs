import { exempt, holdsMatters, namesRequirements } from './door.mjs';
import { failingTest, given, leavesNamed, notAgreed, brokenAt } from './bring.mjs';
import { hasWords } from './util.mjs';

// What a worker finds outside its cards takes one of two forms on a board that traces its work: a defect that names the criterion the code breaks and the test that shows it, or a proposed requirement. A board with no tree has no requirement to name, so an entry there keeps its own words.

const FORMS = 'an entry either names what the code breaks ("under": "<requirement>.<n>", with "test": "<the failing test that shows it>") or proposes what no requirement says ("title", "plain" and "criteria", with "requirement": <the one it concerns>)';

const TEXT = ['title', 'why', 'plain', 'criteria', 'c', 'doc'];
const ELSEWHERE = ['requirement', 'breaks', 'beyond', 'argues', 'stops'];
const MATTER = ['for', 'result'];
const WORK = ['probe', 'needs', 'priority', 'window', 'done'];

const held = (f, keys) => keys.filter((k) => given(f[k]) && f[k] !== false).map((k) => `"${k}"`);

// the entry as its form makes it, or null for one that keeps the words it came with: one that adds to a card, and any on a board with no tree
export function foundForm(ctx, f, at, { refuse, repo }) {
  const b = ctx.board();
  if (holdsMatters(b) && (given(f.under) || given(f.test) || f.kind === 'requirement')) refuse(`${at} is about a requirement, a promise of a product, and this board names no product: say it in words of its own ("title", "plain" and "criteria"), and it is filed as a matter`);
  if (!namesRequirements(b) || f.adds_to != null) return null;
  if (exempt(f)) refuse(`${at} gives ${held(f, MATTER).join(', ')}: work that does not change the product is no found entry: file it on its own, with ${ctx.cmd('add "<title>" --for owner --plain "…"')} or --result show|record, and leave it out of the report`);
  return given(f.under) || given(f.test) ? defect(ctx, f, at, { refuse, repo }) : proposed(f, at, refuse);
}

function defect(ctx, f, at, { refuse, repo }) {
  const b = ctx.board();
  const text = held(f, TEXT);
  if (text.length) refuse(`${at} gives ${text.join(', ')} beside the criterion it breaks: a defect holds no text of its own and reads as the criterion and the test it names; ${FORMS}`);
  const other = held(f, ELSEWHERE);
  if (other.length) refuse(`${at} gives ${other.join(', ')}: a defect names what it breaks in "under" alone`);
  if (f.kind != null && f.kind !== 'defect') refuse(`${at} names a criterion the code breaks, so its kind is defect, got ${JSON.stringify(f.kind)}`);
  // a number in JSON loses a trailing zero: criterion 12.10 would arrive as 12.1
  if (![f.under ?? []].flat().every((x) => typeof x === 'string')) refuse(`${at}: "under" is one string, "<requirement>.<n>", or a list of them`);
  if (!given(f.under)) refuse(`${at} names a failing test and no criterion it shows broken: give it "under": "<requirement>.<n>"`);
  if (typeof f.test !== 'string' || !hasWords(f.test)) refuse(`${at} names no failing test: give it "test": "<the failing test that shows it, by its exact name>", as one string`);
  const brings = leavesNamed(ctx, f.under, { where: `${at}: `, fix: () => `do: fix "under" in the report, then ${ctx.retry()}` });
  for (const x of brings) {
    const req = b.cards.get(x.ref);
    if (!x.criteria.length) refuse(`${at} names requirement ${req.no} and none of its criteria: give it "under": "${req.no}.<n>"`);
    const why = given(f.pruned) && b.prunedBy(req).length ? null : notAgreed(b, req);
    if (why) refuse(`${at}: requirement ${req.no} ${why}, so the code breaks nothing agreed there; ${FORMS}`);
  }
  const redTest = failingTest(ctx, f.test, brings, { repo, where: `${at}: ` });
  const reads = b.readsAs({ kind: 'defect', redTest }, brings);
  return { kind: 'defect', title: reads.title, plain: reads.plain, criteria: [], brings, redTest, breaks: brokenAt(b, brings) };
}

function proposed(f, at, refuse) {
  if (given(f.breaks)) refuse(`${at} says what it breaks in "breaks": name the criterion and the test that shows it, "under": "<requirement>.<n>" with "test": "<the failing test>"; ${FORMS}`);
  if (f.kind != null && f.kind !== 'requirement') refuse(`${at} is of kind ${JSON.stringify(f.kind)} and names no criterion with its failing test: ${FORMS}`);
  if (typeof f.title !== 'string' || !hasWords(f.title)) refuse(`${at} names neither a criterion with its failing test nor a proposed requirement: ${FORMS}`);
  if (f.argues?.card != null) refuse(`${at}: a proposed requirement argues with a requirement or with the owner's words, not with a card`);
  const work = held(f, WORK);
  if (work.length) refuse(`${at} gives ${work.join(', ')}: a proposed requirement is no work, so it takes none`);
  return { kind: 'requirement', beyond: f.argues == null };
}
