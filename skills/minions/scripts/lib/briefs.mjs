import { isAbout } from './about.mjs';
import { notedBack } from './tally.mjs';
import fs from 'node:fs';
import { ruleless, rulelessLines, stoppedOn } from './news.mjs';
import { git, dirtyFiles, revParse, isAncestor, topLevel, deadlineOf } from './git.mjs';
import { reviewCheckout } from './reviews.mjs';
import { breaksText } from './breaks.mjs';
import { targetOf, criteriaChanged, wordingChanged, mergeInLine, orphanText, resultFrom, leftCommits, goneCards, catchUpOf, catchUpText, deliversPr } from './batches.mjs';
import { runLine, substitute, verdictWord, probeBox, probeContainer, commandInContainer } from './runs.mjs';
import { showsFault } from './probes.mjs';
import { findingText, batchFindingTexts, checkoutOfBatch } from './faultshown.mjs';
import { ownProbes, twinLines } from './twins.mjs';
import { backReason } from './moves.mjs';
import { decisionLine } from './views.mjs';
import { tagArg } from './tags.mjs';
import { changesOfCard, partText } from './changes.mjs';
import { changeParts, partBase, readAgainText, leafText } from './state.mjs';
import { textOf, leaves, alters, sameCriterion } from './rebase.mjs';
import { cut, cutTail, short, plural, Refusal, quote, samePath, personAt, runName } from './util.mjs';
import { copyIn, thisCopy, shown } from './copies.mjs';
import { resourcesOf } from './resources.mjs';
import { inboxPath } from './input.mjs';
import { CHANGELOG, hasChangelog, releasedIn } from './changelog.mjs';
import { guardedDescription } from './description.mjs';
import { plainHowLine, strangerHow, NO_TRACE } from './plain.mjs';
import { clearsGround, flagLines } from './flags.mjs';
import { ageText, lookText, mergeByText, mergeByKey, blindSince, blindText } from './care.mjs';
import { knownRedLines } from './gates.mjs';
import { BREAKS_HOW, LEAF_HOW, SHOWS_HOW } from './breaks.mjs';
import { branchText } from './requirements.mjs';
import { holdsMatters, changesProduct } from './door.mjs';
import { matterBatch } from './ownfolder.mjs';
import { servedCriteria, namedTestsOf } from './served.mjs';
import { briefCodeLines, LINES_WAIT_MS } from './lines.mjs';
import { criterionText } from './input.mjs';

const DECIDE = "Decide within the owner's rules: the ones below and the general rules of the person you run for count the same. Where neither settles it, or two settle it differently, ";
export const DECIDE_STUCK = `${DECIDE}report the card stuck with the question, and go on with the rest of the batch.`;
export const DECIDE_VERDICT = `${DECIDE}put the question into your verdict as a finding with "blocks": false and "beyond": true, and judge the rest.`;
export const DECIDE_FINDING = `${DECIDE}say "stands" and put the question into "because".`;
const DECIDE_VISIT = `${DECIDE}ask it as step 4 says, and go on.`;
// an agent the board starts runs without a person at its side, so a skill written for a chat with one would stop it at a question nobody reads
const NO_USER = 'Nobody reads this chat: a question goes into what you hand in.';

const DIFFICULTY_HOW = 'how hard the work is: mechanical (one obvious way), ordinary (usual work), hard (design or find a cause), hardest (a miss costs the most to find)';

// the rules and prunings a change these cards build brings with it: its own worker builds to them as they will be, while every other card reads them as they stand
function comingRules(b, cards) {
  const out = [];
  const seen = new Set();
  for (const c of cards) {
    for (const ch of changesOfCard(b, c)) {
      if (seen.has(ch.id)) continue;
      seen.add(ch.id);
      for (const p of changeParts(ch).filter((x) => ['rule', 'prune'].includes(x.what))) out.push(`- C${ch.no}, which cards ${ch.cards.map((id) => b.cards.get(id)?.no).join(' ')} build: ${partText(b, p)}. Build to it as it will be; it holds for every other card only once C${ch.no} comes into force`);
    }
  }
  return out;
}

function textLines(t, pad) {
  return [`${pad}title: ${t.title}`, ...(t.plain ? [`${pad}for the owner: ${t.plain}`] : []), ...t.criteria.map((c, i) => `${pad}${i + 1}. [${c.by}${c.by === 'run' && c.check ? `:${c.check}` : ''}] ${c.text}`), ...(t.doc ? [`${pad}and its document (${t.doc.split('\n').length} lines)`] : [])];
}

function altersText(base, set) {
  const a = alters(base, set);
  const added = (set.criteria ?? []).filter((c) => !(base.criteria ?? []).some((x) => x.text === c.text && x.by === c.by && (x.check ?? null) === (c.check ?? null)));
  const names = { title: 'the title', plain: 'the plain line', doc: 'the document' };
  return [...a.keys.map((k) => `changes ${names[k]}`), ...a.criteria.map((c) => `takes away or rewrites "${cut(c.text, 80)}"`), ...added.map((c) => `adds "${cut(c.text, 80)}"`)].join('; ') || 'changes nothing of the text';
}

// A worker whose card builds a change is told three texts of each requirement it changes: the one in force, which reviewers, proofs and findings read
// until the change comes into force; the changes on their way ahead of its own; and the text its own leaves.
function changeTexts(b, cards) {
  const out = [];
  const seen = new Set();
  for (const c of cards) {
    for (const ch of changesOfCard(b, c)) {
      if (seen.has(ch.id)) continue;
      seen.add(ch.id);
      const nos = ch.cards.map((id) => b.cards.get(id)?.no).join(' ');
      // a card that names requirements is told of those alone; its change may hold many others
      const named = !!c.brings;
      for (const p of changeParts(ch).filter((x) => x.what === 'edit' || x.what === 'new')) {
        const req = b.cards.get(p.on);
        if (!req || (named && !cards.some((x) => (x.brings ?? []).some((y) => y.ref === p.on)))) continue;
        out.push(`- requirement ${req.no} · ${req.title}: C${ch.no}, which cards ${nos} build, ${p.what === 'new' ? 'brings it' : 'changes it'}${ch.readAgain?.length ? `. It is to be read again: ${readAgainText(ch)}` : ''}.`);
        if (p.what === 'new') {
          out.push('  In force now: nothing, it is a new requirement.', '  Changes on their way ahead of yours: none.', '  Yours leaves:', ...textLines(textOf(req), '    '));
          continue;
        }
        const base = partBase(req, p) ?? textOf(req);
        out.push('  In force now, and what reviewers, proofs and findings read until your change comes into force:', ...textLines(textOf(req), '    '));
        const ahead = b.onItsWay(req).filter((w) => w.ch.id !== ch.id && w.ch.no < ch.no && (w.part.what === 'edit' || w.part.what === 'retire'));
        if (!ahead.length) out.push('  Changes on their way ahead of yours: none.');
        else out.push('  Changes on their way ahead of yours:', ...ahead.map((w) => {
          if (w.part.what === 'retire') return `    C${w.ch.no} retires it.`;
          const wb = partBase(req, w.part) ?? textOf(req);
          const how = p.after === w.ch.id ? 'yours is written onto the text it leaves, and comes into force after it' : 'it changes other parts than yours: whichever comes into force first, the other is rewritten on its text';
          return `    C${w.ch.no} ${altersText(wb, w.part.set ?? {})}; ${how}.`;
        }));
        out.push(`  Yours leaves${p.after ? `, written onto the text C${b.changes.get(p.after)?.no} leaves` : ''}:`, ...textLines(leaves(base, p.set ?? {}), '    '));
      }
    }
  }
  return out;
}

function section(out, title, lines) {
  if (!lines.length) return;
  out.push('', `## ${title}`, ...lines);
}

// an agent runs the landing checks and what its cards name; a check that reads the CI result runs on the CI, never on this machine
function agentChecks(b, cards) {
  const land = b.config.landCheck();
  const named = new Set([...b.config.landChecks(), ...cards.flatMap((c) => c.criteria.filter((cr) => cr.by === 'run').map((cr) => cr.check || land))]);
  return b.config.checks().filter((c) => named.has(c.name) && !c.ci);
}

function neededResources(ctx, cards) {
  const all = resourcesOf(ctx.env);
  return [...new Set(cards.flatMap((c) => c.needs ?? []))].filter((n) => Object.hasOwn(all, n)).sort().map((name) => ({ name, what: all[name] }));
}

function useLine(ctx, name, dir) {
  const box = probeBox(ctx.root, dir, { container: true });
  return ctx.cmd(`use ${name} -- ${box ? `devcontainer exec --workspace-folder ${quote(box.top)} <command>` : '<command>'}`);
}

function resourceLines(ctx, cards, dir, { workers = false } = {}) {
  return neededResources(ctx, cards).flatMap(({ name, what }) => [
    `This machine's ${name} is shared with every other board that uses it. What loads it: ${/[.!?]$/.test(what) ? what : `${what}.`}`,
    `Run every command that loads ${name} as: \`${useLine(ctx, name, dir)}\``,
    ...(workers ? [`It waits while another command uses ${name}, runs yours, and frees ${name} when yours ends. Put only the command that loads ${name} under it: no build, no test that leaves it alone, nothing of your own between two commands. It may wait long, so start it in the background and wait for it to end. A command you ran bare that loaded ${name} goes into \`found\`.`] : []),
  ]);
}

// a criterion that holds over a whole scope asks a card only for the items it is about
function scopeLines(b, card) {
  return card.criteria.flatMap((c, i) => {
    const whole = c.by === 'run' ? b.leafAt(card, i)?.req.named?.[b.leafAt(card, i).index] : null;
    if (!whole?.every) return [];
    const mine = b.namedTests(card, i);
    return [`   criterion ${i + 1} holds over a scope, and check ${whole.check} gives one result for each item of it: this card is done when ${mine.every ? 'every one of them passes' : `${mine.tests.map((t) => `"${t}"`).join(', ')} ${mine.tests.length > 1 ? 'pass' : 'passes'}`}`];
  });
}

function critText(b, c) {
  if (c.by === 'run') return `[run:${c.check || b.config.landCheck() || 'none'}] ${c.text}`;
  return `[${c.by}] ${c.text}`;
}

function cardHead(b, c, withTags = true) {
  const bits = [c.class, c.area ? `area ${c.area}` : null, withTags && c.tags.length ? c.tags.join(' ') : null].filter(Boolean);
  return `${c.no} · ${c.title}   [${bits.join(' · ')}]`;
}

function finishedText(b, c) {
  const x = c.landed ? b.batches.get(c.landed.batch) : null;
  if (!c.landed) return c.done ? `finished by ${c.done.by} ${ageText(c.done.at)}, not by a landing` : 'not finished now';
  return `${c.landed.result === 'record' ? 'recorded' : c.landed.result === 'report' ? 'finished by its report' : 'landed'} ${ageText(c.landed.at)}${x ? ` (B${x.no})` : ''}`;
}

function lookLines(b, batches, looks) {
  const waiting = [...batches.flatMap((x) => b.cardsOf(x.active)), ...looks].filter((c) => b.waitsForLook(c));
  if (!waiting.length) return [];
  return [
    'Each card here waits for a look. This review gives it, unless a confirmed blocking finding is about the card: then the card waits for the card filed for that finding.',
    ...waiting.map((c) => `${cardHead(b, c, false)}   ${c.criteria.filter((cr) => cr.by === 'see').map((cr) => critText(b, cr)).join(' · ') || 'the result it shows'} · ${finishedText(b, c)}`),
  ];
}

const BRIEF_DOCS = 8000;
const DOC_PART = 600;

// one that does not fit in what is left of the brief's budget is given as its first part and the command that shows the rest
function documentLines(ctx, doc, budget, shows) {
  const ind = (t) => t.split('\n').map((l) => `   ${l}`.trimEnd());
  if (doc.length <= budget.left) {
    budget.left -= doc.length;
    return ['   document:', ...ind(doc)];
  }
  let part = doc.slice(0, DOC_PART);
  const nl = part.lastIndexOf('\n');
  if (nl > DOC_PART / 2) part = part.slice(0, nl);
  part = part.trimEnd();
  budget.left = Math.max(0, budget.left - part.length);
  return ['   document, its first part:', ...ind(part), `   … ${plural(doc.length - part.length, 'more character')}: ${ctx.cmd(shows)}`];
}

function docLines(ctx, c, budget) {
  // a card that names requirements has no document but theirs, which are printed with them
  return !c.doc || c.brings ? [] : documentLines(ctx, c.doc, budget, `show ${c.no} --doc`);
}

const namedReqs = (b, c) => [...new Map((c.brings ?? []).map((x) => [x.ref, b.cards.get(x.ref)])).values()].filter(Boolean);

// a document a change on its way brings is printed by that change: the requirement shows the one in force until it lands
function documentShownBy(b, c, r, doc) {
  const ch = doc === r.doc ? null : changesOfCard(b, c).find((x) => changeParts(x).some((p) => p.on === r.id));
  return ch ? `show C${ch.no}` : `show ${r.no} --doc`;
}

function leafLines(ctx, c, budget, shown) {
  const b = ctx.board();
  return namedReqs(b, c).flatMap((r) => {
    const { text } = leafText(b, c, r);
    // the head line of a card with one requirement holds its title already
    const head = `   requirement ${r.no}${namedReqs(b, c).length > 1 ? ` · ${text.title ?? r.title}` : ''}${b.suspended(r) ? ` · stale: suspended until ${b.suspendedUntil(r)}: do not build toward it` : ''}`;
    if (shown.has(r.id)) return [`${head} (above)`];
    shown.add(r.id);
    return [head, ...(text.doc ? documentLines(ctx, text.doc, budget, documentShownBy(b, c, r, text.doc)) : [])];
  });
}

// where a criterion of the card stands: the requirement and its number, the tests named on it
function fromLeaf(b, c, i) {
  const from = c.whence?.[i];
  const req = from?.ref ? b.cards.get(from.ref) : null;
  if (!req) return '';
  const at = leafText(b, c, req).text.criteria.findIndex((x) => sameCriterion(x, c.criteria[i]));
  return at < 0 ? ` — requirement ${req.no}` : ` — requirement ${req.no} criterion ${at + 1}`;
}

// one criterion may name hundreds of tests: past a few, the card's own view lists them
const NAMED_LISTED = 10;

function testsToPass(ctx, c, i) {
  const named = ctx.board().namedTests(c, i);
  if (!named || named.every) return '';
  // the test a defect shows broken is named by its own criterion
  const tests = c.redTest && c.whence?.[i]?.ref ? named.tests.filter((t) => t !== c.redTest.test) : c.redTest ? [] : named.tests;
  if (!tests.length) return '';
  const listed = tests.length > NAMED_LISTED ? `${tests.length} tests, listed by ${ctx.cmd(`show ${c.no}`)}` : tests.map((t) => `"${t}"`).join(', ');
  return ` · tests of check ${named.check}: ${listed}`;
}

// a requirement measured over a scope written in words holds for every card whose work is in that scope
function scopedLines(b, cards) {
  const named = new Set(cards.flatMap((c) => namedReqs(b, c).map((r) => r.id)));
  return [...b.cards.values()]
    .filter((r) => r.kind === 'requirement' && !named.has(r.id) && r.accepted && r.mark !== 'dropped' && !b.suspended(r) && !b.prunedBy(r).length
      && cards.some((c) => b.sameRepo(c.repo, r.repo)) && Object.values(r.named ?? {}).some((n) => n.every))
    .sort((x, y) => x.no - y.no)
    .flatMap((r) => r.criteria.map((cr, i) => (r.named?.[i]?.every ? `- requirement ${r.no} criterion ${i + 1}, measured by check ${r.named[i].check}: ${cr.text}` : null)).filter(Boolean));
}

function exhibitLines(ctx, c) {
  const last = new Map(c.exhibits.map((x) => [x.file, x]));
  if (!last.size) return [];
  const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();
  return ['   exhibits, look at each:', ...[...last.values()].map((x) => {
    const file = ctx.local('exhibits', ...x.file.split('/'));
    return `   - ${file}${x.caption ? ` (${oneLine(x.caption)})` : ''}${fs.existsSync(file) ? '' : ' · not on this machine'}`;
  })];
}

function requirementLines(ctx, c, budget, shown) {
  const b = ctx.board();
  const out = [];
  for (const r of b.requirementsOf(c)) {
    const head = `   came from the requirement ${r.no} · ${r.title}${b.suspended(r) ? ` · stale: suspended until ${b.suspendedUntil(r)}: do not build toward it; your card's own criteria are what you deliver` : ''}`;
    if (shown.has(r.id)) {
      out.push(`${head} (above)`);
      continue;
    }
    shown.add(r.id);
    const body = r.doc ? ['   its document:', ...r.doc.split('\n').map((l) => `   ${l}`.trimEnd())] : [];
    const size = body.reduce((n, l) => n + l.length + 1, 0);
    if (size <= budget.left) {
      budget.left -= size;
      out.push(head, ...body);
    } else out.push(`${head}: its document does not fit here: ${ctx.cmd(`show ${r.no}`)}`);
  }
  return out;
}

function suspendedOver(b, cards) {
  const seen = new Map();
  for (const c of cards) for (const r of b.boundaryOf(c).requirements) if (r.kind === 'requirement' && b.suspended(r)) seen.set(r.id, r);
  return [...seen.values()].sort((x, y) => x.no - y.no);
}

function suspendedLines(b, cards) {
  return suspendedOver(b, cards).map((r) => {
    const above = b.staleAbove(r);
    const why = [...(above.length ? [`agreed under the earlier text of ${above.map((x) => `requirement ${x.no}`).join(', ')}`] : []), ...(b.staleQuotes(r).length ? ['its source changed'] : [])].join(', and ');
    return `- requirement ${r.no} · ${r.title}: stale, ${why}. Suspended until ${b.suspendedUntil(r)}: no finding names it as what it breaks, and nothing goes back because of it.`;
  });
}

const RULES_ORDER = 'A rule hangs on the ground in brackets, a tag with the tags above it, an area or a card; one without brackets holds on the whole board. They stand widest first: of two rules here that contradict each other, the lower one holds, and a boundary always holds, over any rule.';

function decisions(b, role, cards) {
  const d = b.decisionsFor(role, cards);
  const among = new Set([...d.boundaries, ...d.rules].map((x) => x.id));
  const rules = d.rules.map((x) => `- ${decisionLine(b, x, among)}`);
  return { boundaries: d.boundaries.map((x) => `- ${decisionLine(b, x, among)}`), rules: rules.length ? [...rules, RULES_ORDER] : [] };
}

const GROUND_ROLES = ['lead', 'worker', 'reviewer'];

function groundCard(kind, value) {
  return kind === 'tag'
    ? { id: `ground tag:${value}`, tags: [value], area: null, from_cards: [], refs: [] }
    : { id: `ground area:${value}`, tags: [], area: value, from_cards: [], refs: [] };
}

// the tree's rules for tests matter to a batch whose cards serve a requirement's [run] criterion, or in a repository where criteria name tests
const treeTouched = (b, cards, repo) => cards.some((c) => servedCriteria(b, c).some((x) => x.owner.id !== c.id)) || namedTestsOf(b, repo).length > 0;

const TREE_HOW = '   Tests: one you add stands on the [run] criterion you name for it on the card: "tests": {"<card>.<n>": ["<test>"]}, or on the one whose text is its exact name. A [run] criterion of a requirement your card brings into force needs its tests named so. A criterion whose text changed since a test was named on it needs one named again; a test that stood on the earlier text covers the new one only with a word why: {"test": "<test>", "why": "…"} in place of its name. A named test you rename or remove goes under "test_accounts": {"test": "…", "renamed": "…"} or {"test": "…", "gone": "<the part that retires or changes its criterion>"}. A test about nothing your cards serve stands on no criterion, and nothing asks for it.';

// the criteria the worker was sent with that read otherwise now: the first change since its last report holds them
function readThen(b, batch, id) {
  const was = batch.tally.criteria.get(id)?.was;
  if (!was) return '';
  const now = b.cards.get(id).criteria.map(criterionText);
  const then = was.map(criterionText);
  const gone = then.filter((t) => !now.includes(t));
  const came = now.filter((t) => !then.includes(t));
  if (!gone.length && !came.length) return '';
  const said = (list) => (list.length ? list.map((t) => `"${t}"`).join(', ') : 'none');
  return ` As you were sent it: ${said(gone)}. As it reads now: ${said(came)}.`;
}

export function cmdRules(ctx) {
  const word = String(ctx.args.pos[0] ?? '').trim();
  if (!word) throw new Refusal(`rules takes a card, tag:<t>, area:<a> or a role: ${GROUND_ROLES.join(', ')}`, ctx.cmd('list decisions'));
  const b = ctx.board();
  let cards;
  let roles;
  let heading;
  if (GROUND_ROLES.includes(word)) {
    heading = `Rules in force for the ${word}`;
  } else if (word.startsWith('tag:')) {
    const tag = tagArg(ctx, word.slice(4));
    cards = [groundCard('tag', tag)];
    roles = GROUND_ROLES;
    heading = `Rules on tag ${tag} and above it`;
  } else if (word.startsWith('area:')) {
    const area = word.slice(5);
    cards = [groundCard('area', area)];
    roles = GROUND_ROLES;
    heading = `Rules on area ${area} and above it`;
  } else {
    const c = b.cards.get(ctx.resolve(word, ['card']).id);
    const batch = b.inOpenBatch(c) ? b.batchOf(c) : null;
    cards = batch ? b.cardsOf(batch.active) : [c];
    roles = 'worker';
    heading = 'Rules in force for you';
  }
  const d = cards ? b.decisionsFor(roles, cards) : b.rulesOfRole(word);
  if (ctx.json) return { rules: [...d.boundaries, ...d.rules].map((x) => ({ label: `D${x.no}`, text: x.text, by: x.by, boundary: !!x.boundary, reach: b.decisionReach(x) })) };
  const among = new Set([...d.boundaries, ...d.rules].map((x) => x.id));
  const boundaries = d.boundaries.map((x) => `- ${decisionLine(b, x, among)}`);
  const rules = d.rules.map((x) => `- ${decisionLine(b, x, among)}`);
  const out = [];
  if (boundaries.length) out.push('## Boundaries', ...boundaries);
  if (rules.length) out.push(...(out.length ? [''] : []), `## ${heading}`, ...rules, RULES_ORDER);
  if (!out.length) out.push(`no rules hold for ${word}`);
  out.forEach((line) => ctx.out(line));
}

function inboxFile(ctx, lbl) {
  return inboxPath(ctx, lbl);
}

function standsOnLines(ctx, batch) {
  const b = ctx.board();
  const x = batch.on ? b.batches.get(batch.on) : null;
  if (!x) return [];
  const cards = b.cardsOf(x.active).map((c) => c.no).join(' ');
  if (x.landed) return [mergeInLine(ctx, batch, x)];
  const orphan = orphanText(ctx, batch);
  if (orphan) return [`B${x.no} (cards ${cards}), which this batch started on, was ${x.state}: ${orphan.text}. The tool takes no report of this batch now: stop, and end with this line; the console cancels it and its cards start again from ${targetOf(b, batch.repo ?? null).name}.`];
  if (!b.isOpenBatch(x)) return [];
  const pr = x.pr ? `its pull request ${x.pr.url}` : 'its pull request';
  const lines = [`B${x.no} (cards ${cards}) waits in ${pr}, not merged yet. This batch starts from its branch ${x.branch} at ${short(x.tip)}: branch from there and leave B${x.no}'s work as it is; what it needs goes into found.`];
  if ((batch.result ?? 'merge') === 'merge') lines.push(`This batch's pull request goes into ${x.branch}, not into ${b.branchOf(batch.repo ?? null)}, so it shows only this batch's change; it is recorded with ${ctx.cmd(`pr B${batch.no} <address> --base ${x.branch}`)}. ${x.pr ? `${x.pr.url} is merged first.` : ''}`.trim());
  const moved = b.belowMoved(batch);
  if (moved) lines.push(`B${x.no} was reported again at ${short(x.tip)} since this batch stood on it at ${short(batch.onTip)}: merge ${x.branch} into yours (git merge ${x.branch}), commit, report again; the tool takes no report that does not hold ${short(x.tip)}.`);
  else if (x.state === 'back') lines.push(`B${x.no} came back to its worker: its branch will change, and when it is reported again, merge ${x.branch} into yours.`);
  return lines;
}

// a question the text above already quotes with its answer is not printed twice
function answeredSection(out, b, cards) {
  const said = out.join('\n');
  const qs = ruleless(b, cards).filter((q) => !said.includes(`stopped on Q${q.no}: `));
  section(out, 'Answered questions about your cards', rulelessLines(b, cards, qs));
}

function runningChoices(out, b, cards) {
  section(out, 'Choices that run until the owner answers', b.defaultsFor(cards).map((q) => `- Q${q.no}: ${cut(q.text, 200)} → ${q.default}`));
}

function leftLines(b, batch) {
  const gone = goneCards(b, batch);
  if (!gone.length) return [];
  const still = batch.here || !batch.worktree ? [] : leftCommits(b, batch, batch.worktree, 'HEAD');
  return gone.map((l) => {
    const c = l.card;
    const s = still.find((x) => x.card.id === c.id);
    const line = `- ${c.no} · ${c.title}: ${l.to ? `went to ${b.label(l.to)}` : 'came back to Ready'}${l.why ? ` after it was reported ${l.why} here` : ''}. It does not land with this batch: leave it out of your work and your report.`;
    return s ? `${line} Its work is still on your branch: ${s.commits.map((x) => `${short(x.sha)} ${cut(x.subject, 60)}`).join(', ')}. Take it out with git revert --no-edit ${s.commits.map((x) => short(x.sha)).join(' ')}, then report again.` : line;
  });
}

function answeredLines(b, batch, f) {
  const cards = b.cardsOf(batch.active);
  const asked = stoppedOn(b, f.questions ?? []);
  const first = Math.min(...asked.map(({ q }) => q.n), f.n);
  const later = [...b.questions.values()].filter((q) => q.n >= first && !asked.some((x) => x.q === q)).map((q) => ({ on: b, q }));
  const qs = [...asked, ...later].map(({ on, q }) => ({ q, about: cards.filter((c) => isAbout(on, q, c)) })).filter((x) => x.about.length).sort((x, y) => x.q.n - y.q.n);
  const lines = qs.map(({ q, about }) => `- card ${about.map((c) => c.no).join(' ')} stopped on Q${q.no}: "${cut(q.text, 300)}" ${q.answer ? `Answer${personAt(q.answer) ? ` from ${personAt(q.answer).name}` : ''}: "${q.answer.text}"` : 'Not answered yet.'}`);
  for (const c of cards) {
    if (c.kind === 'defect' && qs.some(({ q, about }) => q.answer && about.includes(c))) lines.push(`- card ${c.no} is a defect: if the answer rules to land its work with the card back in Ready, report it stuck with "reproduced": false and say in its note what the answer ruled; the commits made before the question then land, and the card waits in Ready`);
  }
  lines.push(...landedWaitLines(b, batch, cards.filter((c) => qs.some(({ about }) => about.includes(c)))));
  if (committedBeyondTarget(b, batch)) lines.push('- the work committed before the question is on your branch: continue from it, commit, report every card again');
  return lines;
}

// the returned batch's branch holds commits beyond its target: only then is there earlier work to continue from
function committedBeyondTarget(b, batch) {
  if (!batch.worktree || !fs.existsSync(batch.worktree)) return false;
  const t = targetOf(b, batch.repo ?? null);
  const from = revParse(batch.worktree, t.ref) ? t.ref : batch.base;
  if (!from) return false;
  const r = git(batch.worktree, ['rev-list', '--count', `${from}..HEAD`], { allowFail: true });
  return r.ok && Number(r.out.trim()) > 0;
}

// a card a stopped card waited for has landed in the target since this checkout was made: the checkout lacks its work, which the stopped card needs
function landedWaitLines(b, batch, stopped) {
  if (!batch.worktree || batch.here || (batch.result ?? 'merge') !== 'merge' || !fs.existsSync(batch.worktree)) return [];
  const head = revParse(batch.worktree, 'HEAD');
  if (!head) return [];
  const t = targetOf(b, batch.repo ?? null);
  const lines = [];
  const seen = new Set();
  for (const c of stopped) {
    for (const id of c.after ?? []) {
      const w = b.cards.get(id);
      if (!w || seen.has(id) || batch.active.includes(id) || !b.sameRepo(w.repo, batch.repo)) continue;
      seen.add(id);
      if (b.column(w) !== 'done' || !w.landed?.commit || isAncestor(batch.worktree, w.landed.commit, head)) continue;
      lines.push(`- card ${w.no} landed in ${t.name}, and this checkout does not hold its work yet: ${t.remote ? `git fetch ${t.remote}, then ` : ''}merge ${t.name} into your branch (git merge ${t.name}), then go on with card ${c.no}`);
    }
  }
  return lines;
}

// a worker the pause stopped left its work in this checkout as it was: the next one is told what is there, so it goes on instead of starting over
function pausedLines(ctx, batch) {
  const b = ctx.board();
  const ended = [...b.agents.values()].filter((a) => a.ref === batch.id && a.role === 'worker' && a.state !== 'running').sort((x, y) => x.n - y.n);
  const last = ended.at(-1);
  if (!last || last.state !== 'paused' || batch.reports.some((r) => r.n > last.n) || !batch.worktree || batch.here) return [];
  const lines = [`${b.label(last)} worked on this batch until the board was paused (${last.endAt}). It did not finish; the pause used up no attempt, and its work stays in this checkout as it left it.`];
  const tip = git(batch.worktree, ['log', '-1', '--format=%h %s', ...(batch.base ? [`${batch.base}..HEAD`] : [])], { allowFail: true });
  lines.push(tip.ok && tip.out ? `Its last commit here: ${tip.out}` : 'It made no commit here.');
  const dirty = dirtyFiles(batch.worktree, [ctx.rec]);
  if (dirty.length) lines.push(`Uncommitted changes it left: ${dirty.slice(0, 20).join(', ')}${dirty.length > 20 ? ` and ${dirty.length - 20} more` : ''}`);
  lines.push('Go on from there: read what it left before you change anything, keep what is right, and do not start over.');
  return lines;
}

function waitingItems(b, batch, cards) {
  return cards.filter((c) => b.outsideWaits(batch, c).length).map((c) => {
    const open = b.outsideWaits(batch, c);
    return `Card ${c.no} waits for ${open.length > 1 ? 'cards' : 'card'} ${open.map((x) => x.no).join(' ')}, as its record says. Report it "waiting", with no question: it goes back to Ready and waits there, and its committed work goes on with this batch.`;
  });
}

const CODE_LINES_CHARS = 1784;

function codeLines(ctx, b, cards) {
  const reqs = [...new Map(cards.flatMap((c) => b.requirementsOf(c)).map((r) => [r.id, r])).values()].sort((x, y) => x.no - y.no);
  const dl = deadlineOf(LINES_WAIT_MS);
  const budget = { left: CODE_LINES_CHARS };
  const out = [];
  for (const r of reqs) {
    const titled = !cards.some((c) => namedReqs(b, c).length === 1 && namedReqs(b, c)[0].id === r.id);
    const lines = briefCodeLines(ctx, r, dl).map((l, i) => (i || titled ? l : l.replace(` · ${cut(r.title, 80)}`, '')));
    const size = lines.reduce((n, l) => n + l.length + 1, 0);
    if (size <= budget.left) {
      budget.left -= size;
      out.push(...lines);
    } else out.push(`requirement ${r.no}${titled ? ` · ${cut(r.title, 80)}` : ''}: its lines: ${ctx.cmd(`impact ${r.no} --lines`)}`);
  }
  return out;
}

// what a card sent back starts from: why it came back, and the work it landed that is still in the code
function returnedLines(b, card) {
  const back = card.returns.at(-1);
  if (!back) return [];
  const landed = [...b.batches.values()].filter((x) => x.landed && !x.reverted && x.active.includes(card.id) && x.landed.n < back.n && !b.broughtNothing(x));
  const stays = landed.map((x) => `B${x.no} at ${short(x.landed.commit)}`).join(' and ');
  return [`   sent back ${back.by === 'owner' || back.words ? 'by the owner' : 'by the lead'}: "${back.words ?? back.why}"${stays ? ` · the work it landed (${stays}) stays in the code: change it from there` : ''}`];
}

export function workerBrief(ctx, batch) {
  const b = ctx.board();
  const cards = b.cardsOf(batch.active);
  const goal = cut(b.goal ?? '', 120);
  const matter = matterBatch(batch);
  const plainOwn = matter || (batch.own && !(batch.worktree && topLevel(batch.worktree)));
  const out = [`# Worker brief · batch B${batch.no}`];
  const from = resultFrom(b, batch);
  let where = batch.branch ? `Work only in ${batch.worktree}, on branch ${batch.branch}.` : `Work only in ${batch.worktree}, a copy of ${from} as it stands.`;
  if (matter) where = `Work in ${batch.worktree}, the board's folder. This is a matter: it changes no product, so you get no copy of the product and no branch, nothing you do there is committed or landed, and what you write there lies there at once. Change no file of a product.${holdsMatters(b) ? '' : ' A change the product needs is a proposal to the requirements, which waits for the owner: put it under "found".'}${batch.copyOf ? ` The card names the branch ${batch.copyOf}: read it with git, and check nothing out.` : ''}`;
  else if (batch.own) where = `Work in ${batch.worktree} as it stands: the board names no code repository, so nothing you do there lands anywhere, and your report finishes the cards.`;
  else if (batch.here) where = `Work in ${batch.worktree}, on the branch that is checked out.`;
  out.push(`You carry batch B${batch.no} on the board "${goal}". ${where} Your work is the criteria named below and nothing else.`, NO_USER, DECIDE_STUCK);
  if (batch.result === 'show') out.push(`Result: show: someone who is not you looks at what you made. Hand in at least one exhibit, or an address to look at in "links".`);
  else if (batch.result === 'record') out.push(`Result: record only. Hand in a document ("doc" of a card in the report, markdown), an exhibit or a found card, or write the result in the folder and name it in "proof".`);
  const catchUp = catchUpOf(ctx, batch);
  section(out, 'Catch up first', catchUp ? [catchUpText(ctx, batch, catchUp)] : []);
  const dec = decisions(b, 'worker', cards);
  section(out, 'Boundaries', dec.boundaries);
  const cl = [];
  const budget = { left: BRIEF_DOCS };
  const reqShown = new Set();
  for (const c of cards) {
    cl.push(c.redTest && c.brings ? cardHead(b, c).replace(`: the test "${c.redTest.test}" `, ': a test ') : cardHead(b, c));
    if (c.why) cl.push(`   why: ${c.why}`);
    if (c.unreproduced) cl.push(`   not reproduced by the worker of ${b.label(c.unreproduced.batch)}: ${c.unreproduced.note ?? 'it left no note'}`);
    if (c.seen) cl.push(`   seen broken: ${c.seen}`);
    cl.push(...returnedLines(b, c));
    if (c.unshownWork) cl.push(`   no command shows its fault: the lead took it into work on "${c.unshownWork.note}"`);
    cl.push(...docLines(ctx, c, budget));
    cl.push(...(c.brings ? leafLines(ctx, c, budget, reqShown) : requirementLines(ctx, c, budget, reqShown)));
    cl.push(...exhibitLines(ctx, c));
    cl.push(...addedLines(b, c));
    const items = c.criteria.map((x, i) => `${critText(b, x)}${fromLeaf(b, c, i)}${testsToPass(ctx, c, i)}`);
    const vars = { dir: batch.worktree ?? ctx.repoDir(batch.repo ?? null, { quiet: true }) };
    for (const p of [...c.probes.map((id) => b.probes.get(id)), ...c.criteria.flatMap((_, i) => b.leafTests(c, i))]) {
      if (p && !p.retired) {
        const box = probeBox(ctx.root, vars.dir, { container: probeContainer(ctx) });
        items.push(`probe P${p.no} ${box ? 'passes in the dev container of its checkout' : 'passes'}: \`${box ? commandInContainer(box, p.cmd) : substitute(p.cmd, vars)}\` (fails now; if it cannot pass as written, replace it as the rules above say)${c.kind === 'defect' && p.card === c.id ? '; your report names under "tests" a result that fails before your fix and passes on it, or says under "no_test" why there can be none' : ''}`);
      }
    }
    if (items.length) {
      cl.push('   done when:');
      items.forEach((t, i) => cl.push(`   ${i + 1}. ${t}`));
      cl.push(...scopeLines(b, c));
    }
  }
  section(out, 'Cards', cl);
  section(out, 'Requirements that hold over a scope: your work answers to each where it falls inside', scopedLines(b, cards));
  section(out, 'Where the previous worker stopped', pausedLines(ctx, batch));
  const takenFromMarkers = batch.state === 'open' && b.markersWaiting(batch);
  if ((batch.state === 'back' || batch.state === 'open') && batch.lastBack) {
    const since = batch.reports.at(-1)?.n ?? 0;
    const f = notedBack(batch.lastBack.kind) ? batch.tally.said : batch.lastBack;
    const back = [];
    if (f?.kind === 'changes') {
      // those this verdict gave, and every one that has ended since the batch first had it
      for (const x of batchFindingTexts(ctx, b, batch)) {
        if (x.end) back.push(`- ${x.text}`);
        else if (f.v?.findings.includes(x.finding)) back.push(`- V${x.no} finding: ${x.text}`);
      }
    } else if (f) {
      const run = f.ran;
      const tail = run?.tail ? `: ${cutTail(run.tail, 600)}` : '';
      if (f.kind === 'red') back.push(`- landing check red (R${run?.no})${tail}`);
      else if (f.kind === 'guard') back.push(`- a standing probe turned red after the merge (R${run?.no}): ${f.detail} failed after this change${tail}`);
      else if (f.kind === 'probe') back.push(`- ${f.detail} still fails (R${run?.no}); when the probe itself is faulty or cannot pass as written, rule 2 says how to replace it${tail}`);
      else if (f.kind === 'tests') back.push(`- ${f.detail} (R${run?.no}): make them pass on your branch, commit, report again${tail}`);
      else if (f.kind === 'ruling') back.push(`- ${f.detail}: the rules${ruleless(b, cards).length ? ' and answers' : ''} below say what holds now; change what you built under the old one, commit, report again. If nothing you built depends on it, report without a new commit and say why under "ruling"`);
      else if (f.kind === 'conflict') back.push(`- conflict with ${targetOf(b, batch.repo ?? null).name} in ${f.detail}: merge ${targetOf(b, batch.repo ?? null).name} into your branch, resolve, commit, report again`);
      else if (f.kind === 'changelog') back.push(`- it edits ${f.detail}: take that change out (git checkout ${targetOf(b, batch.repo ?? null).name} -- ${f.detail}, then commit), report again`);
      else if (f.kind === 'description') back.push(`- it edits ${f.detail}, the product's description, which the release writes from the requirement tree: take that change out (git checkout ${targetOf(b, batch.repo ?? null).name} -- ${f.detail}, then commit), report again; a requirement whose text should change is a finding in the report`);
      else if (f.kind === 'question') back.push(...answeredLines(b, batch, f));
      else if (takenFromMarkers) back.push(`- conflict markers in ${f.detail}: remove the leftovers, commit, report again`);
      else back.push(`- ${backReason(b, batch)}`);
    }
    for (const c of criteriaChanged(batch).values()) back.push(`- ${c.detail}: its criteria under Cards are what holds now.${readThen(b, batch, c.card)} Build what they ask, commit, and report the card with "criteria": how the work meets each of them now, also when nothing new had to be built`);
    for (const x of batch.tally.readAgain.filter((y) => batch.active.includes(y.card))) back.push(`- ${x.detail}. Its text under "Texts of the requirements your change changes" may change once it is written again: build what your card's own criteria ask, say in the report what depends on that text, and report as usual`);
    for (const w of wordingChanged(batch).values()) back.push(`- ${w.detail}. Build what its title and why ask under Cards, commit, and report the card with "wording": how the work meets them now, also when nothing new had to be built`);
    section(out, 'What came back', back);
  }
  const told = batch.lastBack?.kind === 'changes' && batch.state !== 'reported' ? batch.lastBack.review : null;
  const stands = b.standingFindings(batch).filter((x) => x.key.slice(0, x.key.lastIndexOf(':')) !== told);
  section(out, 'Findings that stand', stands.length ? ['Each keeps this batch out while what shows it fails, or, with nothing that shows it, until a review speaks of it; leaving its card out ends none. When one is itself wrong, say why in the report: "disputes": [{"finding": "V<n>.<n>", "why": "…"}].', ...stands.map((x) => `- V${x.no} finding: ${findingText(ctx, b, x.finding, checkoutOfBatch(ctx, batch))}${b.upheld(batch, x.key) ? ` ${b.label(b.upheld(batch, x.key))} judged the finding and it stands: ${b.upheld(batch, x.key).verdict.because}` : ''}`)] : []);
  const held = batch.active.length ? twinLines(b, [batch]) : [];
  section(out, 'Probe twins this batch holds', held.length ? ['An earlier report named these. Each later report keeps one until it withdraws it: list its probe under "withdraw_twins" as ["P<n>"] in the report, and the probe then stays as it was.', ...held] : []);
  section(out, 'Cards that left this batch', leftLines(b, batch));
  section(out, 'What it stands on', standsOnLines(ctx, batch));
  answeredSection(out, b, cards);
  section(out, 'Rules in force for you', dec.rules);
  section(out, 'Rules as your change will make them', comingRules(b, cards));
  section(out, 'Texts of the requirements your change changes', changeTexts(b, cards));
  section(out, 'Where the code of your requirements is today', codeLines(ctx, b, cards));
  pruningSection(out, b, cards);
  runningChoices(out, b, cards);
  const known = knownAlready(b, cards);
  section(out, 'Known already', known.map((c) => `${c.no} · ${c.title}   [${b.column(c)}${c.area ? ` · area ${c.area}` : ''}]`));
  section(out, 'Red on the target, known and being fixed', knownRedLines(b, cards, batch.repo ?? null));
  if (!batch.here && batch.base && batch.worktree) {
    const log = git(batch.worktree, ['log', '--oneline', '-n', '20', `${batch.base}..HEAD`], { allowFail: true });
    if (log.ok && log.out) section(out, 'Already done here', log.out.split('\n'));
  }
  if (!matter) section(out, 'Checks', agentChecks(b, b.cardsOf(batch.active)).map((c) => `${c.name}: ${c.cmd}${c.heavy ? ' (heavy: do not run it)' : ''}`));
  section(out, 'Resources your cards need', resourceLines(ctx, cards, batch.worktree ?? ctx.repoDir(batch.repo ?? null, { quiet: true }), { workers: true }));
  const n1 = cards[0]?.no ?? 1;
  const docPart = batch.result === 'record' ? ', "doc": "…"' : '';
  const logged = !batch.own && (batch.result ?? 'merge') === 'merge' && hasChangelog(batch.worktree ?? ctx.repoDir(batch.repo ?? null, { quiet: true }));
  const example = cards.length > 1 ? `{"${n1}": {"state": "done", "proof": "…"${docPart}}, "${cards[1].no}": "done"}` : `{"${n1}": {"state": "done", "proof": "…"${docPart}}}`;
  const inGit = !!ctx.repoDir(batch.repo ?? null, { quiet: true });
  const landsCommit = inGit && (batch.result ?? 'merge') === 'merge' && !batch.here && !deliversPr(b, batch.repo ?? null) && b.config.joinOf(batch.repo ?? null) !== 'ff';
  const several = inGit && cards.length > 1;
  const own = ownProbes(b, batch);
  const twinHow = `write its twin, one command that exits 1 at a commit before the fix it guards and green on your tip, whole, as text: it names only files of the checkout it runs in, and a longer check is a program written inside it (node -e "…"), with no file beside it; {dir} in it becomes the path of the checkout, inside a program too, and {root} names no place for it. List it under "probe_twins" as {replaces: "P<n>", cmd, at: <that commit>, why}; the tool retires the old one when the batch lands.`;
  const seeing = batch.result === 'show' || cards.some((c) => c.criteria.some((cr) => cr.by === 'see'));
  const described = (batch.result ?? 'merge') === 'merge' && !releasedIn(b, batch) ? guardedDescription(b) : null;
  let k = 3;
  out.push('', '## How you work',
    ...(plainOwn ? ['1. Work in the folder as it is: nothing you do there lands anywhere.'] : [`1. Commit as you go, each message by the repository's own rules. Never use \`git stash\`.`, `   ${NO_TRACE}`]),
    matter ? '2. A matter runs no check of the product: your report is the proof of its [run] criteria, so say in "proof" how each one is met.' : `2. Prove through the tool. \`${ctx.cmd(`run ${b.config.landCheck() ?? 'fast'}`)}\` runs the check and records its output. A red run: fix the cause. Never weaken, skip or delete a test or a check to get green, except a test that asserts behaviour your cards deliberately change: rewrite it to assert the new behaviour in this batch, and list it in the report under "test_rewrites" as {test, file, old, new}. Any other test that is wrong stays as it is, and the report says so.`,
    ...(own.length ? [`   A probe of your own cards (${own.map((p) => `P${p.no}`).join(' ')}) must pass. Replace one only when the probe itself is faulty or cannot pass as written, never because your work does not pass it: ${twinHow} The twin guards the same act, never less, and "why" says what is wrong with the old one. A reviewer judges it before the batch lands, whatever the class of its cards. When the twin is all a card needs, report without a commit. A check that would guard less, or none in its place, is not yours to make: keep the check.`] : []),
    ...(holdsTool(batch) ? [`   Your checkout holds the code of this tool, and this brief names another copy of it: run every command of this brief as it stands, from your checkout, never with your checkout's own copy (${shown(copyIn(batch.worktree))}). A check runs on the code of the folder it starts in, and while an engine runs this board, a write from a copy whose code differs is refused.`] : []),
    '   A proof that needs a board makes its own, never this one: --root <temporary folder> on every command.',
    ...((batch.result ?? 'merge') === 'merge' && treeTouched(b, cards, batch.repo ?? null) ? [TREE_HOW] : []),
    ...(seeing ? [`${k++}. For a criterion marked [see], give one \`proof\` line: what to look at and where. What a person sees gets an exhibit: a screenshot or an HTML page.`] : []),
    ...(logged ? [`${seeing ? '   ' : `${k++}. `}Never edit ${CHANGELOG}: the landing refuses a batch that does, and the release writes it from the requirements the version's work changed. A report gives no line for it.`] : []),
    ...(described ? [`${logged ? '   ' : `${k++}. `}Never edit ${described} either: it is the product's description, which the release writes from the requirement tree, and the landing refuses a batch that edits it. A requirement whose text should say something else is a finding.`] : []),
    `${k++}. Something outside your cards goes into \`found\`. Do not fix it: it is not work, and waits on the list the owner reads at the release. ${changesProduct(b) ? 'Each entry takes one of two forms:' : 'Each needs a [run] or [see] criterion.'}`,
    ...(changesProduct(b) ? [
      `   - the code breaks an agreed requirement: "under" names it and its criterion, with ${SHOWS_HOW}. It takes no text of its own. Give it a difficulty, ${DIFFICULTY_HOW}.`,
      `   - no requirement says it: propose one, with a "title" (what the product should promise), a plain line and at least one [run] or [see] criterion; "requirement" names the one it concerns. ${plainHowLine(b, 'It')}`,
    ] : [`   ${plainHowLine(b, 'Each found entry')} Give each found entry a difficulty, ${DIFFICULTY_HOW}.`]),
    ...findingLines(b, cards, known),
    `${k++}. A criterion that needs the owner's act waits on him and stops nothing else: report that card done and name the criterion in its proof. A card reported stuck is {"state": "stuck", "note": "<the question>"}.` + (cards.some((c) => c.kind === 'defect') ? ' A defect no command shows: work it by its criteria, and say in the proof what you tried.' : ''),
    ...waitingItems(b, batch, cards).map((text) => `${k++}. ${text}`),
    `${k++}. ${plainOwn ? 'Done' : 'Everything committed'}: write your report as JSON into this file, with your file tool, not the shell:`,
    inboxFile(ctx, `B${batch.no}`),
    '',
    `{"cards": ${example},`,
    ...(landsCommit ? [' "landing_message": "the landing commit\'s message, by the repository\'s rules",'] : []),
    ...(several ? [` "commits": {"${n1}": ["<commit>", …], "${cards[1].no}": ["<commit>", …]},`] : []),
    changesProduct(b)
      ? ' "found": [{"under": "<requirement>.<n>", "test": "…", "difficulty": "…"}, {"requirement": <n>, "title": "…", "plain": "…", "criteria": ["[run] …"]}],'
      : ' "found": [{"title": "…", "plain": "…", "why": "…", "criteria": ["[see] …"], "kind": "defect", "difficulty": "…"}],',
    ` "exhibits": [{"card": ${JSON.stringify(n1)}, "path": "…", "caption": "…"}],`,
    ...(batch.result === 'show' ? [' "links": ["<an address to look at>"],'] : []),
    ' "not_covered": "what your proof does not show"}',
    '',
    ...(several ? ['"commits" says which card each commit serves, also a card you report stuck, waiting or leave out; a commit you name for no card serves every card you report done.', ''] : []),
    `Then run: ${ctx.cmd(`report B${batch.no}`)}`,
    '',
    `${k++}. The tool answers: landed, lands next, waiting for a review, or back with the reason: fix and report again; a batch that lands next needs nothing more of you. Your last message is the tool's last answer line and nothing else.`);
  return out.join('\n');
}

function holdsTool(batch) {
  if (!batch.worktree || batch.here) return false;
  const copy = copyIn(batch.worktree);
  return fs.existsSync(copy) && !samePath(copy, thisCopy().script);
}

export function visitBrief(ctx, batch) {
  const b = ctx.board();
  const n = batch.no;
  const goal = cut(b.goal ?? '', 120);
  const base = batch.pr?.base ?? (b.standsOn(batch) && !b.standsOn(batch).landed ? b.standsOn(batch).branch : b.branchOf(batch.repo ?? null));
  const out = [`# Visit brief · the pull request of batch B${n}`];
  out.push(`You look after the pull request of batch B${n} on the board "${goal}" once: look, act, record what you saw, and stop. Work only in ${batch.worktree}, on branch ${batch.branch}. A visit is no attempt and nobody waits on you: what you leave undone, the next visit takes.`, NO_USER, DECIDE_VISIT);
  const dec = decisions(b, 'worker', b.cardsOf(batch.active));
  section(out, 'Boundaries', dec.boundaries);
  const pr = [batch.pr ? `${batch.pr.url} into ${base}` : `not open yet: it goes into ${base}`];
  pr.push(`cards: ${b.cardsOf(batch.active).map((c) => `${c.no} ${cut(c.title, 60)}`).join('; ')}`);
  pr.push(`${mergeByText(b, batch.repo)} (${mergeByKey(b, batch.repo)})`);
  if (batch.pr) pr.push(`last look: ${lookText(b, b.lastLook(batch))}`);
  if (blindSince(b, batch)) pr.push(`${blindText(blindSince(b, batch))}: look with the forge's own means and record it with --seen`);
  const joined = b.cardsOf(b.joinedUnreported(batch));
  for (const c of joined) pr.push(`joined since the last report: ${c.no} ${c.title} (from the remark ${c.remark?.url ?? '?'}): its criteria are in ${ctx.cmd(`show ${c.no}`)}`);
  const filed = [...b.cards.values()].filter((c) => c.remark?.batch === batch.id).map((c) => c.remark.url).concat([...b.questions.values()].filter((q) => q.remark?.batch === batch.id).map((q) => q.remark.url));
  if (filed.length) pr.push(`remarks filed already, never again: ${[...new Set(filed)].join(' ')}`);
  section(out, 'The pull request', pr);
  answeredSection(out, b, b.cardsOf(batch.active));
  section(out, 'Rules in force for you', dec.rules);
  section(out, 'Checks', agentChecks(b, b.cardsOf(batch.active)).map((c) => `${c.name}: ${c.cmd}${c.heavy ? ' (heavy: do not run it)' : ''}`));
  section(out, 'Red on the target, known and being fixed', knownRedLines(b, b.cardsOf(batch.active), batch.repo ?? null));
  const worker = b.config.mergeBy(batch.repo ?? null) === 'worker';
  const remarkCards = b.cardsOf(batch.active).map((c) => c.no).join(',');
  const hold = b.batchHold(batch);
  out.push('', '## How you visit',
    '1. Look once, with your own means on the forge: the required gates, the remarks not resolved, and whether the forge lets it be merged now.',
    `2. Not open yet: push ${batch.branch}, open the pull request into ${base}, its title and description written by the repository's own rules (its guide, its templates, the rules of this machine), and record it: ${ctx.cmd(`pr B${n} <address>`)}`,
    `   ${NO_TRACE}`,
    `3. A gate red, or a card joined since the last report: fix it here, commit (the message by the repository's own rules), push, and report again with every card of the batch, as ${ctx.cmd(`brief B${n}`)} says in its rules 6 and 7.`,
    changesProduct(b)
      ? `4. Each remark not filed yet, once, with its address, in one of three forms. A remark that shows an agreed criterion unmet is a defect on that criterion, with the failing test that shows it, and it joins this pull request when the owner's words, or a rule of his that selects it, let it in: ${ctx.cmd(`add --kind defect --under <requirement>.<n> --test "<failing test>" --from B${n} --remark <address> --again`)}. A remark that asks for what the product should promise, which no requirement says, is a proposed requirement that waits on the list of findings: ${ctx.cmd(`add "<title>" --kind requirement --plain "…" --c "<criterion>" --from B${n} --remark <address>`)}. Anything else is one question in five parts, the answer you propose being the option you recommend, and his to answer: ${ownerAsk(ctx, `--blocks <cards> --from B${n} --remark <address> --scope card:${remarkCards}`, '<what the person asks>?')}. One question to him at a time: the rest wait for a later visit`
      : `4. Each remark not filed yet, once, with its address: a change it asks for that you would make goes on the board, where it joins this pull request when the owner's words, or a rule of his that selects it, let it in: ${ctx.cmd(`add "<title>" --plain "…" --c "…" --from B${n} --remark <address>`)}; anything else is one question in five parts, the answer you propose being the option you recommend, and his to answer: ${ownerAsk(ctx, `--blocks <cards> --from B${n} --remark <address> --scope card:${remarkCards}`, '<what the person asks>?')}. One question to him at a time: the rest wait for a later visit`,
    '5. Never write under the pull request: no comment, reply, review, resolved or closed thread, and no closing of the pull request. The owner answers people.',
    worker && hold
      ? `6. Never merge it: card ${hold.card.no} is held by Q${hold.question.no} ("${cut(hold.question.text, 100)}"), and nothing it holds is merged before the answer. When the forge reports that it can be merged, record that (step 7) and stop.`
      : worker && b.standsOn(batch)
      ? `6. Never merge it while B${b.standsOn(batch).no}, whose branch it goes into, has not landed: that pull request is merged first. Once it has, merge it only when the forge reports that it can be merged, as the rules of the forge say, and never bypass one; then: ${ctx.cmd(`land B${n}`)}.`
      : worker
      ? `6. Merge it only when the forge reports that it can be merged: every required check green, every required approval given, no conflict. Use the forge's own merge with the method the repository requires; never bypass a rule of the forge. Then: ${ctx.cmd(`land B${n}`)} (after a squash or a rebase: ${ctx.cmd(`land B${n} --commit <commit>`)}); the tool lands it only when it finds the work in ${targetOf(b, batch.repo ?? null).name}.`
      : '6. Never merge it: the owner merges it. When the forge reports that it can be merged, record that (step 7) and stop.',
    `7. Last, record what you saw: ${ctx.cmd(`pr B${n} --seen --gates green|red|pending --remark <address>… --mergeable yes|no`)}, one --remark for each remark not resolved. Your last message is the tool's answer line and nothing else.`);
  return out.join('\n');
}

function reviewCardLines(ctx, c, review, batch, budget, apart = false) {
  const b = ctx.board();
  const lines = [cardHead(b, c, false), ...docLines(ctx, c, budget), ...addedLines(b, c)];
  const items = [];
  const said = (apart && c.done?.note) || c.proof;
  const pad = (t) => (t.length < 30 ? t.padEnd(30) : t + '  ');
  for (const cr of c.criteria) {
    const t = critText(b, cr);
    if (cr.by === 'run') {
      const check = cr.check || b.config.landCheck();
      const commit = batch ? review.to : c.landed?.checked ?? c.landed?.commit;
      const home = batch ? batch.id : c.landed?.batch;
      const made = (x) => x.check === check && x.commit === commit && x.state === 'done' && !x.probe && !x.dirty && (x.where === 'target' || x.where === 'landing' || (x.where === 'batch' && x.batch === home));
      const r = apart ? b.runOk(c, check) : (b.lastRun((x) => made(x) && x.exit === 0) ?? b.lastRun(made));
      items.push(`${pad(t)}${r ? `seen: ${runName(r)} ${check} ${verdictWord(r)} at ${short(r.commit)}` : apart ? 'not seen green since it was finished' : `not run at ${short(commit)}`}`);
    } else if (cr.by === 'see') items.push(`${pad(t)}${said ? `said: "${cut(said, 160)}"` : 'said: nothing'}`);
    else items.push(`${pad(t)}${c.ticks.size ? 'ticked by the owner' : 'waits for the owner'}`);
  }
  for (const pid of c.probes) {
    const p = b.probes.get(pid);
    if (!p || p.retired) continue;
    if (batch && b.swaps(batch).some((t) => t.probe === p.id)) {
      items.push(`${pad(`probe P${p.no}`)}replaced by this batch: judge its twin, under What the tool saw`);
      continue;
    }
    const runs = [...b.runs.values()].filter((r) => r.probe === p.id || r.id === p.run);
    const red = runs.find(showsFault);
    const blind = red ? null : runs.find((r) => r.exit !== 0);
    const commit = batch ? review.to : c.landed?.checked ?? c.landed?.commit;
    const green = apart ? b.probeGreen(c, p) : runs.find((r) => r.exit === 0 && r.commit === commit);
    const why = c.kind === 'defect' && p.card === c.id ? batch?.reports.at(-1)?.cards[c.id]?.no_test : null;
    if (why) items.push(`${pad(`probe P${p.no}`)}no result shows the fix, its report says: "${cut(why, 300)}": judge whether that holds`);
    items.push(`${pad(`probe P${p.no}`)}seen: ${red ? 'red before' : blind ? `not seen red, only failing for another reason (${runName(blind)}, exit ${blind.exit})` : 'not seen red'}, ${green ? `green at ${short(green.commit)}` : 'not green yet'}`);
  }
  if (items.length) {
    lines.push('   done when:');
    items.forEach((t, i) => lines.push(`   ${i + 1}. ${t}`));
    lines.push(...scopeLines(b, c));
  }
  return lines;
}

function alsoInRange(b, review) {
  const last = [...b.reviews.values()].filter((r) => r.kind === 'debt' && r.verdict && r.verdict.n < review.n && b.sameRepo(r.repo, review.repo) && (r.area ?? null) === (review.area ?? null)).pop();
  return [...b.batches.values()].filter((x) => x.state === 'landed' && b.sameRepo(x.repo, review.repo) && x.landed.n < review.n
    && (!last || x.landed.n > last.n) && !review.covered.includes(x.id)).sort((x, y) => x.landed.n - y.landed.n);
}

function addedLines(b, c) {
  // a card that names criteria holds no words of an agent about what to build
  return (c.brings ? [] : c.findings ?? []).map((f) => `   added by a finding of ${f.from ? b.label(f.from) : f.by}: ${f.title}${f.why ? `: ${f.why}` : ''}`);
}

function findingLines(b, cards, known) {
  const said = [];
  if (known.length) said.push('Do not file again what stands under Known already: to add to one of those cards that waits in ideas, give the entry "adds_to": <its number> instead; an accepted card takes nothing added.');
  if (known.length && changesProduct(b)) said.push('Such an entry has a "title", a "plain" line and "beyond": true, or "breaks" with the words it breaks.');
  if (!changesProduct(b) && cards.some((c) => b.requirementsOf(c).length)) said.push('An entry about a requirement names it: "requirement": <its number>.');
  return said.length ? [`   ${said.join(' ')}`] : [];
}

// the prunings in force over the brief's cards: what the owner cut out of their branches, and why
function pruningsInReach(b, cards) {
  const seen = new Map();
  for (const c of cards) for (const p of b.pruningsReaching(c)) seen.set(p.id, p);
  return [...seen.values()].sort((x, y) => x.no - y.no);
}

function pruningSection(out, b, cards) {
  const list = pruningsInReach(b, cards);
  section(out, 'Pruned in reach of your cards', list.map((p) => `- X${p.no} on ${branchText(b, p.on)}: ${p.branch ? `the whole branch is out (${p.what})` : `${p.what} is out, the rest of the branch stays at work`} · why: ${p.why}${p.knocks.length ? ` · knocked on ${p.knocks.length === 1 ? 'once' : `${p.knocks.length} times`}` : ''}`));
  if (list.length) out.push('What falls under one of these is not wanted: do not build it, and do not file it as work. A finding that falls under one names it, "pruned": "X<n>": it is closed there and counted, and becomes no card. One that is beyond or argues, on a branch one of these puts out whole, is closed there by itself.');
}


// The reviewer's list is finite: the requirements and criteria of its cards, the prunings in reach, and what the tool already guards.
function checkLines(ctx, b, cards, repo) {
  const out = ['Only this, and the prunings in reach:'];
  const reqs = new Map();
  for (const c of cards) {
    const bound = b.boundaryOf(c);
    if (bound.own) {
      out.push(`- card ${c.no}: names no requirement, its criteria above`);
      continue;
    }
    for (const r of bound.requirements) {
      if (b.suspended(r)) continue;
      if (!reqs.has(r.id)) reqs.set(r.id, { r, cards: [] });
      reqs.get(r.id).cards.push(c.no);
    }
  }
  for (const { r, cards: nos } of reqs.values()) {
    out.push(`- requirement ${r.no} · ${r.title}   [${b.column(r)}] · cards here: ${nos.join(' ')}`);
    r.criteria.forEach((cr, i) => out.push(`   ${i + 1}. ${critText(b, cr)}`));
    if (!r.criteria.length) out.push('   no criterion of its own: its document and its cards say what it holds');
  }
  const checks = b.config.landChecks();
  out.push(`Guarded already, not yours to check again: ${checks.length ? `the check${checks.length > 1 ? 's' : ''} ${checks.join(', ')} on every landing` : 'no check on every landing'}`);
  out.push(...agentChecks(b, cards).filter((c) => c.heavy).map((c) => `${c.name}: ${c.cmd} (heavy: do not run it)`));
  return out;
}

function knownAlready(b, cards) {
  const inScope = new Set(cards.map((c) => c.id));
  return [...b.cards.values()]
    .filter((c) => !inScope.has(c.id) && !['done', 'dropped'].includes(b.column(c)))
    .filter((c) => c.kind === 'defect' || ['review', 'batch'].includes(b.entity(c.from)?.kind_) || c.caused_by.some((id) => inScope.has(id)))
    .sort((x, y) => y.n - x.n)
    .slice(0, 30);
}

function folderScope(ctx, review, batch) {
  const { changed, over } = review.folder;
  const dir = matterBatch(batch) ? batch.worktree : ctx.root;
  if (over) return `${dir} is too large for the tool to name what changed in it`;
  if (!changed) return `the tool kept no record of ${dir} when B${batch.no} was dispatched, so it does not name what changed in it`;
  return changed.length ? `what changed in ${dir} since B${batch.no} was dispatched: ${changed.join(', ')}` : `nothing in ${dir} changed since B${batch.no} was dispatched`;
}

// the brief of a review of one finding: whether the finding itself holds, and nothing of the rest of the work
function findingBrief(ctx, review, { code, fromEnv }) {
  const b = ctx.board();
  const batch = b.batches.get(review.batch);
  const label = b.findingLabel(review.finding);
  const at = review.finding.lastIndexOf(':');
  const from = b.reviews.get(review.finding.slice(0, at));
  const f = from.verdict.findings[Number(review.finding.slice(at + 1))];
  const cards = b.cardsOf(f.about ? [f.about] : batch.active);
  const lbl = `V${review.no}`;
  const out = [`# Reviewer brief · review V${review.no} of finding ${label} on batch B${batch.no}`];
  out.push(`Another reviewer confirmed this finding, and it keeps the batch from landing. Judge the finding itself, not the rest of the work. The work stands at ${short(review.to)} in ${reviewCheckout(ctx, review)}. Change no file there.`, NO_USER, DECIDE_FINDING);
  const dec = decisions(b, 'reviewer', cards);
  section(out, 'Boundaries', dec.boundaries);
  section(out, 'The finding', [`- V${from.no} finding: ${findingText(ctx, b, f, review.worktree)}`, ...(breaksText(b, f) ? [`- it ${breaksText(b, f)}`] : [])]);
  section(out, 'What may be wrong with it', [review.why]);
  const budget = { left: BRIEF_DOCS };
  section(out, 'The cards it is about', cards.flatMap((c) => reviewCardLines(ctx, c, review, batch, budget)));
  section(out, 'Rules in force for you', dec.rules);
  out.push('', '## How you judge',
    '1. Read what the finding says, what shows it and what the cards were agreed to promise. Run what shows it, by itself, when that settles something.',
    '2. It is "wrong" when what shows it is badly written, looks for what is not there under that name any more, or asks for what nobody agreed. It is "mended" when the fault it speaks of is gone, whatever its test says. Else it "stands", also when it is hard to mend. A true finding stands also when you think that it does not matter: only the owner lets such a one go.',
    '3. One pass. Write your verdict as JSON into this file, with your file tool, not the shell:', inboxFile(ctx, lbl), '',
    '{"says": "wrong" or "mended" or "stands", "because": "<what you saw, in one or two sentences>"}', '',
    `Then run: ${ctx.cmd(`verdict ${lbl}${fromEnv ? '' : ` --code ${code || '<the code from your prompt>'}`}`)}`, '',
    '4. Your last message is the tool\'s answer line and nothing else.');
  return out.join('\n');
}

function reviewerBrief(ctx, review, { code, fromEnv = false } = {}) {
  if (review.finding) return findingBrief(ctx, review, { code, fromEnv });
  const b = ctx.board();
  const debt = review.kind === 'debt';
  const batch = debt ? null : b.batches.get(review.batch);
  const batches = debt ? review.covered.map((id) => b.batches.get(id)) : [batch];
  const looks = b.cardsOf(review.looks);
  const cards = b.reviewCards(review);
  const out = [debt ? `# Reviewer brief · review V${review.no} of everything landed since ${short(review.from)}` : `# Reviewer brief · review V${review.no} of batch B${batch.no}`];
  const only = review.paths?.length ? ` -- ${review.paths.map(quote).join(' ')}` : '';
  out.push(review.folder ? `You judge work you did not write. Scope: ${folderScope(ctx, review, batch)}. Change no file there.` : `You judge work you did not write. Scope: ${short(review.from)}..${short(review.to)} in ${reviewCheckout(ctx, review)} (\`git diff ${review.from}..${review.to}${only}\`). Change no file there.`, NO_USER, DECIDE_VERDICT);
  if (only) out.push(`The board's record is in ${review.paths[0]}, a folder of a repository that holds other work too: the scope is that folder and the files its batches changed, nothing else of the repository.`);
  if (review.merged) out.push(`The batch merged ${targetOf(b, review.repo ?? null).name} at ${short(review.merged)}. The scope leaves out what ${targetOf(b, review.repo ?? null).name} brought: it starts from ${review.merged === review.from ? 'that commit' : `the judged work with that commit merged in by git, conflicts left as markers, so the diff shows how the worker resolved them`}.`);
  const swaps = batch ? b.swaps(batch) : [];
  if (batch && b.broughtNothing(batch)) out.push(`The batch has no commit of its own${swaps.length ? ': what it changes is the probe replacement listed under What the tool saw' : ''}.`);
  const dec = decisions(b, 'reviewer', cards);
  section(out, 'Boundaries', dec.boundaries);
  const cl = [];
  const budget = { left: BRIEF_DOCS };
  for (const x of batches) {
    if (debt) cl.push(`B${x.no}, landed at ${short(x.landed.commit)}:`);
    for (const c of b.cardsOf(x.active)) cl.push(...reviewCardLines(ctx, c, review, debt ? null : x, budget));
  }
  if (looks.length) cl.push('Outside those batches, each waiting for a look. Its change may be older than the range above: judge it as it stands now, from its criteria and what was said.');
  for (const c of looks) cl.push(...reviewCardLines(ctx, c, review, null, budget, true), `   ${finishedText(b, c)}`, ...exhibitLines(ctx, c));
  section(out, 'Cards in scope', cl);
  section(out, 'What you check', checkLines(ctx, b, cards, review.repo ?? null));
  section(out, 'Resources your cards need', resourceLines(ctx, cards, reviewCheckout(ctx, review)));
  section(out, 'Suspended, not yours to enforce', suspendedLines(b, cards));
  if (debt) section(out, 'Waiting for a look', lookLines(b, batches, looks));
  if (debt) section(out, 'Also in this range, not yours to judge', alsoInRange(b, review).map((x) => `B${x.no}, landed at ${short(x.landed.commit)}: ${b.cardsOf(x.active).map((c) => `${c.no} ${c.title}`).join(' · ')}`));
  const saw = [];
  const runs = [...b.runs.values()].filter((r) => !r.probe && r.state === 'done' && batches.some((x) => r.batch === x.id || !!r.group?.includes(x.id)) && (debt || r.commit === review.to));
  for (const r of runs.slice(-6)) saw.push(runLine(b, r));
  for (const x of batches) {
    const nc = x.reports[x.reports.length - 1]?.not_covered;
    if (nc) saw.push(`Not covered, as the worker said: ${nc}`);
  }
  const rewrites = batches.flatMap((x) => (x.reports[x.reports.length - 1]?.test_rewrites ?? []).map((t) => ({ x, t })));
  if (rewrites.length) saw.push(`Test rewrites the worker reported, each to judge (${rewrites.length}):`, ...rewrites.map(({ x, t }) => `- ${t.test} in ${t.file} (B${x.no}): was ${cut(t.old, 200)}; now ${cut(t.new, 200)}`));
  const edits = batches.flatMap((x) => (x.reports[x.reports.length - 1]?.edits ?? []).map((t) => ({ x, t })));
  if (edits.length) saw.push(`Tests named on requirements the batch does not serve, which its branch edits, each to judge (${edits.length}): does the requirement still hold as its text says?`, ...edits.map(({ x, t }) => `- "${t.test}", named on criterion ${t.criterion + 1} of requirement ${b.cards.get(t.card)?.no ?? '?'} (B${x.no})`));
  const twins = twinLines(b, batches);
  if (twins.length) saw.push(`Probe replacements the worker reported, each to judge (${twins.length}):`, ...twins);
  const flags = b.config.get('review.clears') ? flagLines(b, review) : [];
  const ground = flags.length ? clearsGround(b) : null;
  if (flags.length) saw.push(`Changes to what protects, not cleared (${flags.length}); you judge each one${ground ? `, ${ground}` : ''}:`, ...flags.map((l) => `- ${l}`));
  section(out, 'What the tool saw', saw);
  const last = debt ? null : b.lastVerdict(batch);
  const prev = last && last.id !== review.id && last.n < review.n ? last : null;
  const delta = !debt && prev?.verdict.verdict === 'changes' && !review.passed;
  const open = debt || review.passed ? [] : b.standingFindings(batch);
  section(out, 'Open findings', open.map((x) => `- V${x.no} finding: ${findingText(ctx, b, x.finding, review.worktree)}`));
  const known = knownAlready(b, cards);
  section(out, 'Known already', known.map((c) => `${c.no} · ${c.title}   [${b.column(c)}]`));
  section(out, 'Red on the target, known and being fixed', knownRedLines(b, cards, review.repo ?? null));
  answeredSection(out, b, cards);
  section(out, 'Rules in force for you', dec.rules);
  pruningSection(out, b, cards);
  runningChoices(out, b, cards);
  const green = runs.filter((r) => r.exit === 0).pop() ?? runs.pop();
  const logRef = green ? `\`${ctx.cmd(`log R${green.no}`)}\` shows its output.` : `\`${ctx.cmd('runs')}\` lists what ran.`;
  const critical = !debt && cards.some((c) => c.class === 'critical');
  const lbl = `V${review.no}`;
  let rule4 = debt ? '4. A finding blocks only when it breaks what is written, a real user of the result would hit it, and a result or a command that fails now shows it.' : '4. A finding blocks only when it breaks a test, a boundary or a criterion listed here, a real user hits it, and a result or a command that fails now shows it.';
  if (critical) rule4 += ' This batch holds a critical card: a blocking finding that no result and no command can show (a design or security argument) may come with neither; say exactly what breaks and for whom.';
  if (swaps.length) rule4 += ' This batch replaces a probe of its own card: a finding that the replacement is wrong may block with neither; say what the old probe guarded and the new one does not.';
  if (debt) rule4 += ' A confirmed blocking finding waits on the list the owner reads and holds the release.';
  const showing = `   Show a finding by "test", a check's result by exact name, or by "probe", one whole command that exits 1 on the defect, another when it cannot look. It names only files ${review.to ? `of ${short(review.to)}` : 'of this folder'}; a script goes inside (node -e "…"); {dir} is the checkout, {root} nothing. A blocking finding not shown so refuses the verdict.`;
  const how = ['', '## How you review'];
  if (delta) {
    how.push(`Round ${review.round} of ${b.config.get('rounds')}. Read only ${review.folder ? 'what the scope names' : `the changes since ${short(review.from)}`} and the open findings below. Judge only whether each open finding is resolved. One only described that you do not give again is taken as mended. Anything new is a card with "blocks": false.${known.length ? ' Do not report again what stands under Known already.' : ''}`, showing);
  } else {
    const passed = review.passed ? (review.passed.review === prev?.id ? prev : b.reviews.get(review.passed.review)) : prev?.verdict.verdict === 'approve' ? prev : null;
    const at = review.passed?.tip ?? passed?.to;
    if (passed && review.passed?.swaps) how.push(`V${passed.no} ${review.passed.probes ? 'asked for changes' : 'approved this batch'} at ${short(at)}, and no reviewer has approved the probe replacement as it stands now. Judge it, and the commits since ${short(at)} in full: anything in them may block.`);
    else if (passed && review.passed?.probes) how.push(`V${passed.no} asked for changes, every confirmed finding had a result or a command that showed it, and the batch passed them at ${short(at)}; it came back and its worker committed again. Judge the commits since ${short(at)} in full: anything in them may block.`);
    else if (passed) how.push(`V${passed.no} approved this batch at ${short(at)}; it came back and its worker committed again. Judge the commits since ${short(at)} in full: anything in them may block.`);
    if (open.length) how.push('The open findings came here with their cards from an earlier batch: give one that is not resolved again, as a finding that blocks. One only described that you do not give again is taken as mended.');
    how.push(
      `1. Repeat no run the tool recorded green on this commit, and start no check marked heavy. ${logRef}`,
      `2. Look first at what was only said: proof lines and [see] criteria.`,
      `3. Hunt for what the proof does not show, inside What you check. Write only in temp.`,
      showing,
      rule4,
      `   A sign of the board written into the repository (Minions, a board label, a card number) is a finding, unless it is Minions itself.`,
      `5. Everything else you notice is a card, never a reason to send the work back: give it "blocks": false. File only what a person using the product would plausibly hit; name the rest in "not_covered".${known.length ? ' Do not report again what stands under Known already.' : ''}`,
    );
  }
  if (known.length) how.push('   To add to one of those cards that waits in ideas, give the finding "adds_to": <its number> and "blocks": false; an accepted card takes nothing added.');
  let k = 6;
  if (rewrites.length) how.push(`${k++}. Test rewrites: judge each one listed under What the tool saw. A rewrite is right when its new expectation asserts the same act the old one guarded, changed only as its cards change it. One that loosens a check, or drops what it guarded for something the cards do not change, is a finding: it blocks with a result or a command that fails now, and without one it is a card with "blocks": false. In a round after changes, judge each rewrite those changes touched. Name each rewrite you judged in "covered".`);
  if (twins.length) how.push(`${k++}. Probe replacements: judge each one listed under What the tool saw. A twin is right when it guards the same act as the probe it retires, changed only as its cards change it. One that guards less, or retires a probe whose act the cards do not change, is a finding: it blocks with a result or a command that fails now, and without one it is a card with "blocks": false. Name each replacement you judged in "covered".`);
  if (swaps.length) how.push(`   A probe of the batch's own card (${swaps.map((t) => b.label(t.probe)).join(' ')}) is replaced by the worker its work is judged by, and the batch lands only when you approve. It is right only when the old probe is faulty or cannot pass as written, and the new one guards the same act, never less. Read both commands. One that is not right blocks, in any round.`);
  if (debt) how.push(`${k++}. Drift: does every change serve a card named in this brief, and every card what the owner asked for in his words? List what does not under "drift", one question each, written as the owner would be asked it; it reaches him where no rule of his settles it: the question, its context, two to four options and what each leads to, the one you recommend and why, and the option things stay with meanwhile, or that nothing waits. Ask only what he could answer from knowing the product alone.`);
  if (flags.length) how.push(`${k++}. Changes to what protects: judge each one listed under What the tool saw. Clear it when it is right (a test that went with the code it tested, a probe whose card changed, a file that is meant to be large), with the reason in one line; that reason is shown as what you said, never as something seen. A new sentence of the product description, or a new command that shows a defect on a card this batch does not carry, is judged the same way: clear it when a card of this batch or an accepted card delivers what it states. Doubt it when it loosens what protects the owner without a reason the cards give, or promises what no card delivers: write one plain line for the lead, who keeps the change or files the card that restores it as the owner's rules say. A verdict that leaves one unjudged is refused.`);
  const aboutNo = cards[0]?.no ?? 1;
  how.push(`${k++}. ${plainHowLine(b, 'Every finding', { stranger: debt })} "title" and "why" are for agents.${debt ? ` A drift entry may reach the owner as a question: write each of its parts the same way. ${strangerHow('him')}` : ''} Give each finding a difficulty, ${DIFFICULTY_HOW}.`);
  how.push(changesProduct(b)
    ? `${k++}. A finding that blocks must ${BREAKS_HOW}. A finding that blocks nothing: ${LEAF_HOW}. A proposed requirement needs a [run] or [see] line in "done"; a defect holds no text of its own, no "plain" either, and reads as the criterion it names.`
    : `${k++}. Every finding must ${BREAKS_HOW}. Each needs a [run] or [see] line in "done".`);
  how.push(
    `${k++}. One pass. Write your verdict as JSON into this file, with your file tool, not the shell:`,
    inboxFile(ctx, lbl),
    '',
    '{"findings": [{"title": "…", "plain": "…", "why": "what a user hits", "where": "file:line", "blocks": true,',
    `               "done": ["[see] …"], "probe": "<command>", "about": ${aboutNo}, "kind": "defect", "difficulty": "…"}],`,
    ` "covered": "what you read and probed", "not_covered": "what you left"${flags.length ? `,\n "flags": [${(review.flags ?? []).slice(0, 2).map((f, i) => `{"flag": "${b.label(f.ref)}", ${i ? '"doubt": "<one plain line for the lead>"' : '"clear": "<why it is right>"'}}`).join(', ')}]` : ''}${debt ? ',\n "drift": [{"question": "…?", "context": "…", "options": ["<choice> => <what it leads to>", "…"], "recommend": 1, "because": "…", "meanwhile": 1}]}' : '}'}`,
    '',
    `Then run: ${ctx.cmd(`verdict ${lbl}${fromEnv ? '' : ` --code ${code || '<the code from your prompt>'}`}`)}`,
    '',
    `${k}. Your last message is the tool's answer line alone.`,
  );
  out.push(...how);
  return out.join('\n');
}

function ownerAsk(ctx, waits = '--blocks <cards or references>|--nothing-waits', question = '<one question>?', more = '') {
  return ctx.cmd(`ask "${question}" --context "…" --option "<choice> => <what it leads to>" --option "<choice> => <what it leads to>" --recommend <n> --because "…" ${waits}${more}`);
}

export function brief(ctx, ent, opts = {}) {
  if (ent.kind_ === 'batch') return workerBrief(ctx, ent);
  if (ent.kind_ === 'review') return reviewerBrief(ctx, ent, opts);
  throw new Refusal(`${ctx.board().label(ent)} has no brief: briefs exist for batches and reviews`, ctx.cmd('list batches'));
}
