import fs from 'node:fs';
import path from 'node:path';
import { unheldWaits, unshownWaits } from './waits.mjs';
import { NEXT } from './store.mjs';
import { git, dirtyFiles, revParse, isAncestor, topLevel } from './git.mjs';
import { reviewCheckout } from './reviews.mjs';
import { targetOf, startOf, criteriaChanged, wordingChanged, mergeInLine, orphanText, resultFrom, leftCommits, goneCards, catchUpOf, catchUpText, deliversPr } from './batches.mjs';
import { probesDir, runLine, substitute, verdictWord, probeBox, probeContainer, commandInContainer } from './runs.mjs';
import { reviewProbeFolder, showsFault, repairLines } from './probes.mjs';
import { probeRoot } from './carried.mjs';
import { replaceable, ownProbes, twinFolder, twinLines } from './twins.mjs';
import { backReason, rewriteParts } from './moves.mjs';
import { decisionLine, withheldWaits, unphrasedSentences } from './views.mjs';
import { phraseHow } from './phrases.mjs';
import { tagArg } from './tags.mjs';
import { changesOfCard, partText } from './changes.mjs';
import { changeParts, partBase, readAgainText } from './state.mjs';
import { textOf, leaves, alters } from './rebase.mjs';
import { reviewerRuns, stallText, staleByHand } from './engine.mjs';
import { cut, cutTail, short, plural, Refusal, quote } from './util.mjs';
import { resourcesOf } from './resources.mjs';
import { inboxPath } from './input.mjs';
import { CHANGELOG, GROUPS_TEXT, changelogText, hasChangelog, releasedIn } from './changelog.mjs';
import { guardedDescription } from './description.mjs';
import { plainHowLine, ownerSample, strangerHow, NO_TRACE } from './plain.mjs';
import { questionReading, writeUpOwed, TOLD_PARTS } from './sift.mjs';
import { PARTS_TEXT, WHOSE_HOW, askCommand, splitOption } from './asked.mjs';
import { driftEntries } from './drift.mjs';
import { flagLines } from './flags.mjs';
import { isAttempt } from './state.mjs';
import { ageText, lookText, mergeByText, mergeByKey, blindSince, blindText } from './care.mjs';
import { settles, settleSituation } from './settle.mjs';
import { knownRedLines, probesRunText, redCheckCard } from './gates.mjs';
import { saidAbout, answeredElsewhere, answeredAs } from './calls.mjs';
import { BREAKS_HOW } from './breaks.mjs';
import { branchText, reachedRequirements } from './requirements.mjs';
import { stopIntents } from './live.mjs';
import { servedCriteria, namedTestsOf } from './served.mjs';

const PLAN_HOW = 'When the cards were proposed without the owner (analysed, cut or filed by agents), close them with one question for each tag he plans by (a release, an epic), not one for each card: the five parts, --look plan:<tag> (and --look plan-changes when what changed is the point) so that he sees the cards of that tag where he answers, and options that carry the acceptance with --act "<n> accept <cards>": all the proposed cards of the tag, a first part named in the option, or none (no act). The act names its cards now: picking the option accepts exactly them, and a card proposed later stays an idea. Use --nothing-waits: nothing starts until he answers.';
const SETTLE_HOW = 'Decide it yourself when it is technical and can be undone; otherwise write one question to the owner in the five parts. What you leave unsettled comes back to a lead, and to him once the tries are used up.';
const TICK_HOW = 'The owner ticks this himself, so it is not yours to decide: write it up for him as one question in the five parts, with --card or --tag. Option 1 is his yes and option 2 his no; each carries its act (--act) as the command shows, so that his pick records it. When words of his already on the board settle it, quote them in its context: the tick stays his. When his answer does not tick it, file a card for what he says is missing and close the call with it. Close the call once it is written up.';

const DIFFICULTY_HOW = 'how hard the work is: mechanical (one obvious way), ordinary (usual work), hard (design or find a cause), hardest (a miss costs the most to find)';

// the rules and prunings a change these cards build brings with it: its own worker builds to them as they will be, while every other card reads them as they stand
function comingRules(b, cards) {
  const out = [];
  const seen = new Set();
  for (const c of cards) {
    for (const ch of changesOfCard(b, c)) {
      if (seen.has(ch.id)) continue;
      seen.add(ch.id);
      for (const p of changeParts(ch).filter((x) => ['rule', 'narrow', 'prune'].includes(x.what))) out.push(`- C${ch.no}, which cards ${ch.cards.map((id) => b.cards.get(id)?.no).join(' ')} build: ${partText(b, p)}. Build to it as it will be; it holds for every other card only once C${ch.no} comes into force`);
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
      for (const p of changeParts(ch).filter((x) => x.what === 'edit' || x.what === 'new')) {
        const req = b.cards.get(p.on);
        if (!req) continue;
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

function neededResources(ctx, cards) {
  const all = resourcesOf(ctx.env);
  return [...new Set(cards.flatMap((c) => c.needs ?? []))].filter((n) => Object.hasOwn(all, n)).sort().map((name) => ({ name, what: all[name] }));
}

function useLine(ctx, name, dir) {
  const box = probeBox(ctx.root, dir, undefined, { container: true });
  return ctx.cmd(`use ${name} -- ${box ? `devcontainer exec --workspace-folder ${quote(box.top)} <command>` : '<command>'}`);
}

function resourceLines(ctx, cards, dir, { workers = false } = {}) {
  return neededResources(ctx, cards).flatMap(({ name, what }) => [
    `This machine's ${name} is shared with every other board that uses it. What loads it: ${/[.!?]$/.test(what) ? what : `${what}.`}`,
    `Run every command that loads ${name} as: \`${useLine(ctx, name, dir)}\``,
    ...(workers ? [`It waits while another command uses ${name}, runs yours, and frees ${name} when yours ends. Put only the command that loads ${name} under it: no build, no test that leaves it alone, nothing of your own between two commands. It may wait long, so start it in the background and wait for it to end. A command you ran bare that loaded ${name} goes into \`found\`.`] : []),
  ]);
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

export const BRIEF_DOCS = 8000;
const DOC_PART = 600;

function docLines(ctx, c, budget) {
  if (!c.doc) return [];
  const ind = (t) => t.split('\n').map((l) => `   ${l}`.trimEnd());
  if (c.doc.length <= budget.left) {
    budget.left -= c.doc.length;
    return ['   document:', ...ind(c.doc)];
  }
  let part = c.doc.slice(0, DOC_PART);
  const nl = part.lastIndexOf('\n');
  if (nl > DOC_PART / 2) part = part.slice(0, nl);
  part = part.trimEnd();
  budget.left = Math.max(0, budget.left - part.length);
  return ['   document, its first part:', ...ind(part), `   … ${plural(c.doc.length - part.length, 'more character')}: ${ctx.cmd(`show ${c.no} --doc`)}`];
}

function exhibitLines(ctx, c) {
  const last = new Map(c.exhibits.map((x) => [x.file, x]));
  if (!last.size) return [];
  const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();
  return ['   exhibits, look at each:', ...[...last.values()].map((x) => {
    const file = ctx.local('exhibits', ...x.file.split('/'));
    return `   - ${file}${x.caption ? ` (${oneLine(x.caption)})` : ''}${x.board ? ' · from another board' : ''}${fs.existsSync(file) ? '' : ' · not on this machine'}`;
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

function reproveLines(ctx, review, batches, cards) {
  const b = ctx.board();
  const dir = reviewCheckout(ctx, review);
  const diff = dir && review.from && review.to ? git(dir, ['diff', '--no-renames', '--name-only', review.from, review.to, ...(review.paths?.length ? ['--', ...review.paths] : [])], { allowFail: true }) : null;
  const found = new Map();
  if (diff?.ok) for (const x of reachedRequirements(ctx, { repo: review.repo ?? null, cards, files: diff.out.split('\n').filter(Boolean) })) found.set(x.card.id, x);
  const ids = new Set(batches.map((x) => x.id));
  for (const r of b.cards.values()) {
    if (r.kind !== 'requirement' || found.has(r.id)) continue;
    const m = (r.reprove ?? []).filter((x) => ids.has(x.batch)).pop();
    if (m && b.requirementState(r).reprove && !b.requirementState(r).holds) found.set(r.id, { card: r, files: m.files, none: !m.files.length });
  }
  const all = [...found.values()].sort((x, y) => x.card.no - y.card.no);
  const placed = all.filter((x) => !x.none);
  const none = all.filter((x) => x.none);
  const out = placed.slice(0, 20).map((x) => `- requirement ${x.card.no} · ${cut(x.card.title, 100)}: delivered, and this work changes ${x.files.length > 4 ? `${x.files.slice(0, 4).join(', ')} and ${x.files.length - 4} more` : x.files.join(', ')}, ${x.files.length === 1 ? 'one of its places' : 'among its places'}.`);
  if (placed.length > 20) out.push(`- and ${placed.length - 20} more whose places it changes: ${cut(placed.slice(20).map((x) => x.card.no).join(' '), 300)}`);
  if (none.length) out.push(`- with no places in code, so every landing reaches them: requirement${none.length > 1 ? 's' : ''} ${cut(none.map((x) => x.card.no).join(' '), 300)}.`);
  if (out.length) out.push(`Each is to be proven again once this lands (${ctx.cmd('show <requirement>')} gives its text and criteria). Judge whether the work keeps it true: a change that breaks one is a finding that names it as what it breaks.`);
  return out;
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

const TREE_HOW = '   Tests: one you add stands on the one [run] criterion your card serves; with several, say which on the card: "tests": {"<card>.<n>": ["<test>"]}. A [run] criterion of a requirement your card brings into force needs its tests named so. A named test you rename or remove goes under "test_accounts": {"test": "…", "renamed": "…"} or {"test": "…", "gone": "<the part that retires or changes its criterion>"}. A test about nothing your cards serve: take it out, file it as an idea.';

export function cmdRules(ctx) {
  const word = String(ctx.args.pos[0] ?? '').trim();
  if (!word) throw new Refusal('rules takes a card, tag:<t> or area:<a>', ctx.cmd('list decisions'));
  const b = ctx.board();
  let cards;
  let roles;
  let heading;
  if (word.startsWith('tag:')) {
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
  const d = b.decisionsFor(roles, cards);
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

export function inboxFile(ctx, lbl) {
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
  const first = Math.min(...(f.questions ?? []).map((id) => b.questions.get(id)?.n ?? f.n), f.n);
  const qs = [...b.questions.values()].filter((q) => q.n >= first && q.blocks.some((id) => batch.active.includes(id))).sort((x, y) => x.n - y.n);
  const lines = qs.map((q) => `- card ${b.cardsOf(q.blocks).map((c) => c.no).join(' ')} stopped on Q${q.no}: "${cut(q.text, 300)}" ${q.answer ? `Answer: "${cut(q.answer.text, 400)}"` : 'Not answered yet.'}`);
  for (const c of b.cardsOf(batch.active)) {
    if (c.kind === 'defect' && qs.some((q) => q.answer && q.blocks.includes(c.id))) lines.push(`- card ${c.no} is a defect: if the answer rules to land its work with the card back in Ready, report it stuck with "reproduced": false and say in its note what the answer ruled; the commits made before the question then land, and the card waits in Ready`);
  }
  lines.push(...landedWaitLines(b, batch, b.cardsOf(batch.active).filter((c) => qs.some((q) => q.blocks.includes(c.id)))));
  lines.push('- the work committed before the question is on your branch: continue from it, commit, report every card again');
  return lines;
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
      if (!w || seen.has(id) || batch.active.includes(id) || (w.repo ?? null) !== (batch.repo ?? null)) continue;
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

export function workerBrief(ctx, batch) {
  const b = ctx.board();
  const cards = b.cardsOf(batch.active);
  const goal = cut(b.goal ?? '', 120);
  const plainOwn = batch.own && !(batch.worktree && topLevel(batch.worktree));
  const out = [`# Worker brief · batch B${batch.no}`];
  const from = resultFrom(b, batch);
  let where = batch.branch ? `Work only in ${batch.worktree}, on branch ${batch.branch}.` : `Work only in ${batch.worktree}, a copy of ${from} as it stands.`;
  if (batch.own) where = `Work in ${batch.worktree} as it stands: the board names no code repository, so nothing you do there lands anywhere, and your report finishes the cards.`;
  else if (batch.here) where = `Work in ${batch.worktree}, on the branch that is checked out.`;
  else if (batch.bring && !batch.worktree) where = `It waits for its worker's checkout: a worktree on a branch of its own from ${from}.`;
  out.push(`You carry batch B${batch.no} on the board "${goal}". ${where} Do what the cards say and nothing else.`);
  if (batch.result === 'show') out.push(`Result: show, not merged: commit your work; the tool keeps it on a branch of its own for someone who is not you to look at, and merges nothing into ${b.branchOf(batch.repo ?? null)}. Hand in at least one exhibit, or an address to look at in "links".`);
  else if (batch.result === 'record') out.push(`Result: record only: nothing you commit lands, and no commit is expected. Hand in a document ("doc" of a card in the report, markdown), an exhibit or a found card.`);
  const catchUp = catchUpOf(ctx, batch);
  section(out, 'Catch up first', catchUp ? [catchUpText(ctx, batch, catchUp)] : []);
  const dec = decisions(b, 'worker', cards);
  section(out, 'Boundaries', dec.boundaries);
  const cl = [];
  const budget = { left: BRIEF_DOCS };
  const reqShown = new Set();
  for (const c of cards) {
    cl.push(cardHead(b, c));
    if (c.why) cl.push(`   why: ${c.why}`);
    if (c.unshownWork) cl.push(`   no command shows its fault: the lead took it into work on "${c.unshownWork.note}"`);
    cl.push(...docLines(ctx, c, budget));
    cl.push(...exhibitLines(ctx, c));
    cl.push(...requirementLines(ctx, c, budget, reqShown));
    cl.push(...addedLines(b, c));
    const items = c.criteria.map((x) => critText(b, x));
    const vars = { probes: probesDir(ctx.root), dir: batch.worktree ?? ctx.repoDir(batch.repo ?? null, { quiet: true }), root: ctx.root };
    for (const pid of c.probes) {
      const p = b.probes.get(pid);
      if (p && !p.retired) {
        const box = probeBox(ctx.root, vars.dir, probeRoot(ctx.root, p), { container: probeContainer(ctx) });
        items.push(`probe P${p.no} ${box ? 'passes in the dev container of its checkout' : 'passes'}: \`${box ? commandInContainer(box, p.cmd) : substitute(p.cmd, vars)}\` (fails now; if it cannot pass as written, replace it as the rules above say)`);
      }
    }
    if (items.length) {
      cl.push('   done when:');
      items.forEach((t, i) => cl.push(`   ${i + 1}. ${t}`));
    }
  }
  section(out, 'Cards', cl);
  section(out, 'Where the previous worker stopped', pausedLines(ctx, batch));
  const takenFromMarkers = batch.state === 'open' && b.markersWaiting(batch);
  if ((batch.state === 'back' || batch.state === 'open') && batch.lastBack) {
    const since = batch.reports.at(-1)?.n ?? 0;
    const noted = (kind) => kind === 'criteria' || kind === 'wording' || kind === 'readagain';
    const f = noted(batch.lastBack.kind) ? [...batch.backList].reverse().find((x) => !noted(x.kind) && x.n > since) : batch.lastBack;
    const back = [];
    if (f?.kind === 'changes') {
      const r = b.reviews.get(f.review);
      for (const x of r?.verdict?.findings ?? []) {
        if (!x.confirmed) continue;
        back.push(`- V${r.no} finding: ${x.title}: ${x.why ?? ''}${x.where ? ` (${x.where})` : ''}.${x.probe ? ` Its probe ${b.label(x.probe)} must pass.` : ''}`);
      }
    } else if (f) {
      const run = f.run ? b.runs.get(f.run) : null;
      const tail = run?.tail ? `: ${cutTail(run.tail, 600)}` : '';
      if (f.kind === 'red') back.push(`- landing check red (R${run?.no})${tail}`);
      else if (f.kind === 'guard') back.push(`- a standing probe turned red after the merge (R${run?.no}): ${f.detail} fails after this change; when your cards deliberately change what it guards, replace it (rule 2)${tail}`);
      else if (f.kind === 'probe') back.push(`- ${f.detail} still fails (R${run?.no}); when the probe itself is faulty or cannot pass as written, rule 2 says how to replace it${tail}`);
      else if (f.kind === 'tests') back.push(`- ${f.detail} (R${run?.no}): make them pass on your branch, commit, report again${tail}`);
      else if (f.kind === 'ruling') back.push(`- ${f.detail}: the rules below say what holds now; change what you built under the old one, commit, report again. If nothing you built depends on it, report without a new commit and say why under "ruling"`);
      else if (f.kind === 'conflict') back.push(`- conflict with ${targetOf(b, batch.repo ?? null).name} in ${f.detail}: merge ${targetOf(b, batch.repo ?? null).name} into your branch, resolve, commit, report again`);
      else if (f.kind === 'changelog') back.push(`- it edits ${f.detail}: take that change out (git checkout ${targetOf(b, batch.repo ?? null).name} -- ${f.detail}, then commit), put the line on the card in the report, report again`);
      else if (f.kind === 'description') back.push(`- it edits ${f.detail}, the product's description, which the release writes from the requirement tree: take that change out (git checkout ${targetOf(b, batch.repo ?? null).name} -- ${f.detail}, then commit), report again; a requirement whose text should change is a finding in the report`);
      else if (f.kind === 'question') back.push(...answeredLines(b, batch, f));
      else if (takenFromMarkers) back.push(`- conflict markers in ${f.detail}: remove the leftovers, commit, report again`);
      else back.push(`- ${backReason(b, batch)}`);
    }
    for (const c of criteriaChanged(batch).values()) back.push(`- ${c.detail}: its criteria under Cards are what holds now. Build what they ask, commit, and report the card with "criteria": how the work meets each of them now, also when nothing new had to be built`);
    for (const x of batch.fails.filter((y) => y.kind === 'readagain' && y.n > since && batch.active.includes(y.card))) back.push(`- ${x.detail}. Its text under "Texts of the requirements your change changes" may change once it is written again: build what your card's own criteria ask, say in the report what depends on that text, and report as usual`);
    for (const w of wordingChanged(batch).values()) back.push(`- ${w.detail}. Build what its title and why ask under Cards, commit, and report the card with "wording": how the work meets them now, also when nothing new had to be built`);
    section(out, 'What came back', back);
  }
  const held = batch.active.length ? twinLines(b, [batch]) : [];
  section(out, 'Probe twins this batch holds', held.length ? ['An earlier report named these. Each later report keeps one until it withdraws it: list its probe under "withdraw_twins" as ["P<n>"] in the report, and the probe then stays as it was.', ...held] : []);
  section(out, 'Cards that left this batch', leftLines(b, batch));
  section(out, 'What it stands on', standsOnLines(ctx, batch));
  section(out, 'Rules in force for you', dec.rules);
  section(out, 'Rules as your change will make them', comingRules(b, cards));
  section(out, 'Texts of the requirements your change changes', changeTexts(b, cards));
  pruningSection(out, b, cards);
  runningChoices(out, b, cards);
  const areas = [...new Set(cards.map((c) => c.area).filter(Boolean))];
  section(out, 'What earlier workers left about this area', areas.filter((a) => b.notes.get(a)).map((a) => `${a}: ${b.notes.get(a).text}`));
  const known = knownAlready(b, cards);
  section(out, 'Known already', known.map((c) => `${c.no} · ${c.title}   [${b.column(c)}${c.area ? ` · area ${c.area}` : ''}]`));
  section(out, 'Red on the target, known and being fixed', knownRedLines(b, cards, batch.repo ?? null));
  if (!batch.here && batch.base && batch.worktree) {
    const log = git(batch.worktree, ['log', '--oneline', '-n', '20', `${batch.base}..HEAD`], { allowFail: true });
    if (log.ok && log.out) section(out, 'Already done here', log.out.split('\n'));
  }
  section(out, 'Checks', b.config.checks().map((c) => `${c.name}: ${c.cmd}${c.heavy ? ' (heavy: do not run it)' : ''}`));
  section(out, 'Resources your cards need', resourceLines(ctx, cards, batch.worktree ?? ctx.repoDir(batch.repo ?? null, { quiet: true }), { workers: true }));
  const n1 = cards[0]?.no ?? 1;
  const docPart = batch.result === 'record' ? ', "doc": "…"' : '';
  const logged = !batch.own && (batch.result ?? 'merge') === 'merge' && hasChangelog(batch.worktree ?? ctx.repoDir(batch.repo ?? null, { quiet: true }));
  const logPart = logged ? ', "changelog": {"group": "fixed", "line": "…"}' : '';
  const example = cards.length > 1 ? `{"${n1}": {"state": "done", "proof": "…"${docPart}${logPart}}, "${cards[1].no}": "done"}` : `{"${n1}": {"state": "done", "proof": "…"${docPart}${logPart}}}`;
  const inGit = !!ctx.repoDir(batch.repo ?? null, { quiet: true });
  const landsCommit = inGit && (batch.result ?? 'merge') === 'merge' && !batch.here && !deliversPr(b, batch.repo ?? null) && b.config.joinOf(batch.repo ?? null) !== 'ff';
  const several = inGit && cards.length > 1;
  const standing = replaceable(b, batch);
  const own = ownProbes(b, batch);
  const twinHow = `write its twin, one command that exits 1 at a commit before the fix it guards and green on your tip, its files outside your checkout, written in ${path.join(probesDir(ctx.root), twinFolder(batch))}${path.sep} and named in the command as {probes}/${twinFolder(batch)}/<its file name>. List it under "probe_twins" as {replaces: "P<n>", cmd, files: [<their paths>], at: <that commit>, why}; the tool retires the old one when the batch lands.`;
  const seeing = batch.result === 'show' || cards.some((c) => c.criteria.some((cr) => cr.by === 'see'));
  const described = (batch.result ?? 'merge') === 'merge' && !releasedIn(b, batch) ? guardedDescription(b) : null;
  let k = 3;
  out.push('', '## How you work',
    ...(plainOwn ? ['1. Work in the folder as it is: nothing you do there lands anywhere.'] : [`1. Commit as you go, each message by the repository's own rules. Never use \`git stash\`.`, `   ${NO_TRACE}`]),
    `2. Prove through the tool. \`${ctx.cmd(`run ${b.config.landCheck() ?? 'fast'}`)}\` runs the check and records its output. A red run: fix the cause. Never weaken, skip or delete a test or a check to get green, except a test that asserts behaviour your cards deliberately change: rewrite it to assert the new behaviour in this batch, and list it in the report under "test_rewrites" as {test, file, old, new}. Any other test that is wrong stays as it is, and the report says so.`,
    ...(standing.length ? [`   The same for a standing probe whose act your cards deliberately change: ${twinHow} Never touch a probe your cards do not change.`] : []),
    ...(own.length ? [`   A probe of your own cards (${own.map((p) => `P${p.no}`).join(' ')}) must pass. Replace one only when the probe itself is faulty or cannot pass as written, never because your work does not pass it: ${standing.length ? 'its twin is written, listed and proved the same way.' : twinHow} The twin guards the same act, never less, and "why" says what is wrong with the old one. A reviewer judges it before the batch lands, whatever the class of its cards. When the twin is all a card needs, report without a commit. A check that would guard less, or none in its place, is the owner's to decide: report the card stuck.`] : []),
    '   A standing probe drives a command or the page, never the tool\'s source.',
    '   A proof that needs a board makes its own, never this one: --root <temporary folder> on every command.',
    ...((batch.result ?? 'merge') === 'merge' && treeTouched(b, cards, batch.repo ?? null) ? [TREE_HOW] : []),
    ...(seeing ? [`${k++}. For a criterion marked [see], give one \`proof\` line: what to look at and where. What a person sees gets an exhibit: a screenshot or an HTML page.`] : []),
    ...(logged ? [`${seeing ? '   ' : `${k++}. `}Never edit ${CHANGELOG}: the landing refuses a batch that does, and the release writes it from the cards. A card a user will notice carries its line in the report, under "changelog": the group (${GROUPS_TEXT}) and one line in the user's terms that says who meets the change and what changed for them, by the changelog rules (an existing card's line is mended, not repeated). A card nobody using the product notices carries none.`] : []),
    ...(described ? [`${logged ? '   ' : `${k++}. `}Never edit ${described} either: it is the product's description, which the release writes from the requirement tree, and the landing refuses a batch that edits it. A requirement whose text should say something else is a finding.`] : []),
    `${k++}. Something outside your cards goes into \`found\`. Do not fix it. One that quotes what it "breaks", with a \`probe\` command that exits 1, goes to Ready; one "beyond" what is written, or that "argues" it is wrong, waits for a yes as a task; anything else waits for the lead. Each needs a [run] or [see] criterion.`,
    `   ${plainHowLine(b, 'Each found entry')} Give each found entry a difficulty, ${DIFFICULTY_HOW}.`,
    ...findingLines(b, cards, known),
    `${k++}. Stuck, or a decision is not yours (the goal, a protection, anything that leaves this machine)? Stop. Report it "stuck": the question, context, 2-4 options and where each leads, your pick and why, what waits. ${strangerHow()} Do not work around it.` + (cards.some((c) => c.kind === 'defect') ? ' A defect you cannot reproduce: report it "stuck" with "reproduced": false and what you tried.' : ''),
    ...waitingItems(b, batch, cards).map((text) => `${k++}. ${text}`),
    `${k++}. ${plainOwn ? 'Done' : 'Everything committed'}: write your report as JSON into this file, with your file tool, not the shell:`,
    inboxFile(ctx, `B${batch.first}`),
    '',
    `{"cards": ${example},`,
    ...(landsCommit ? [' "landing_message": "the landing commit\'s message, by the repository\'s rules",'] : []),
    ...(several ? [` "commits": {"${n1}": ["<commit>", …], "${cards[1].no}": ["<commit>", …]},`] : []),
    ' "not_covered": "what your proof does not show",',
    ' "found": [{"title": "…", "plain": "…", "why": "…", "criteria": ["[see] …"], "kind": "defect", "difficulty": "…"}],',
    ` "exhibits": [{"card": ${JSON.stringify(n1)}, "path": "…", "caption": "…"}],`,
    ...(batch.result === 'show' ? [' "links": ["<an address to look at>"],'] : []),
    ' "notes": {"<area>": "3-5 lines, 600 characters max: where things are, traps, how to test"}}',
    '',
    ...(several ? ['"commits" says which card each commit serves, also a card you report stuck, waiting or leave out; a commit you name for no card serves every card you report done.', ''] : []),
    `Then run: ${ctx.cmd(`report B${batch.no}`)}`,
    '',
    `${k++}. The tool answers: landed, waiting for a review, or back with the reason: fix and report again. Your last message is the tool's last answer line and nothing else.`);
  return out.join('\n');
}

export function visitBrief(ctx, batch) {
  const b = ctx.board();
  const n = batch.no;
  const goal = cut(b.goal ?? '', 120);
  const base = batch.pr?.base ?? (b.standsOn(batch) && !b.standsOn(batch).landed ? b.standsOn(batch).branch : b.branchOf(batch.repo ?? null));
  const out = [`# Visit brief · the pull request of batch B${n}`];
  out.push(`You look after the pull request of batch B${n} on the board "${goal}" once: look, act, record what you saw, and stop. Work only in ${batch.worktree}, on branch ${batch.branch}. A visit is no attempt and nobody waits on you: what you leave undone, the next visit takes.`);
  const dec = decisions(b, 'worker', b.cardsOf(batch.active));
  section(out, 'Boundaries', dec.boundaries);
  const pr = [batch.pr ? `${batch.pr.url} into ${base}` : `not open yet: it goes into ${base}`];
  pr.push(`cards: ${b.cardsOf(batch.active).map((c) => `${c.no} ${cut(c.title, 60)}`).join('; ')}`);
  pr.push(`${mergeByText(b, batch.repo)} (${mergeByKey(batch.repo)})`);
  if (batch.pr) pr.push(`last look: ${lookText(b, b.lastLook(batch))}`);
  if (blindSince(b, batch)) pr.push(`${blindText(blindSince(b, batch))}: look with the forge's own means and record it with --seen`);
  const joined = b.cardsOf(b.joinedUnreported(batch));
  for (const c of joined) pr.push(`joined since the last report: ${c.no} ${c.title} (from the remark ${c.remark?.url ?? '?'}): its criteria are in ${ctx.cmd(`show ${c.no}`)}`);
  const filed = [...b.cards.values()].filter((c) => c.remark?.batch === batch.id).map((c) => c.remark.url).concat([...b.questions.values()].filter((q) => q.remark?.batch === batch.id).map((q) => q.remark.url));
  if (filed.length) pr.push(`remarks filed already, never again: ${[...new Set(filed)].join(' ')}`);
  section(out, 'The pull request', pr);
  section(out, 'Rules in force for you', dec.rules);
  section(out, 'Checks', b.config.checks().map((c) => `${c.name}: ${c.cmd}${c.heavy ? ' (heavy: do not run it)' : ''}`));
  section(out, 'Red on the target, known and being fixed', knownRedLines(b, b.cardsOf(batch.active), batch.repo ?? null));
  const worker = b.config.mergeBy(batch.repo ?? null) === 'worker';
  const hold = b.batchHold(batch);
  out.push('', '## How you visit',
    '1. Look once, with your own means on the forge: the required gates, the remarks not resolved, and whether the forge lets it be merged now.',
    `2. Not open yet: push ${batch.branch}, open the pull request into ${base}, its title and description written by the repository's own rules (its guide, its templates, the rules of this machine), and record it: ${ctx.cmd(`pr B${n} <address>`)}`,
    `   ${NO_TRACE}`,
    `3. A gate red, or a card joined since the last report: fix it here, commit (the message by the repository's own rules), push, and report again with every card of the batch, as ${ctx.cmd(`brief B${n}`)} says in its rules 6 and 7.`,
    `4. Each remark not filed yet, once, with its address: a change it asks for that you would make goes on the board, where it joins this pull request when the owner lets it in: ${ctx.cmd(`add "<title>" --plain "…" --c "…" --from B${n} --remark <address>`)}; anything else is one question in five parts, the answer you propose being the option you recommend, and his to answer: ${ownerAsk(ctx, `--meanwhile <n>|--nothing-waits --from B${n} --remark <address>`, '<what the person asks>?')}`,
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
      items.push(`${pad(t)}${r ? `seen: R${r.no} ${check} ${verdictWord(r.exit)} at ${short(r.commit)}` : apart ? 'not seen green since it was finished' : `not run at ${short(commit)}`}`);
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
    const green = apart ? b.probeGreen(c, p) : runs.find((r) => r.exit === 0 && !r.tampered && r.commit === commit);
    items.push(`${pad(`probe P${p.no}`)}seen: ${p.unproven ? 'red before not proven' : red ? 'red before' : blind ? `not seen red, only failing for another reason (R${blind.no}, exit ${blind.exit})` : 'not seen red'}, ${green ? `green at ${short(green.commit)}` : 'not green yet'}`);
  }
  if (items.length) {
    lines.push('   done when:');
    items.forEach((t, i) => lines.push(`   ${i + 1}. ${t}`));
  }
  if (c.changelog) lines.push(`   changelog line: ${changelogText(c.changelog)}`);
  return lines;
}

function alsoInRange(b, review) {
  const last = [...b.reviews.values()].filter((r) => r.kind === 'debt' && r.verdict && r.verdict.n < review.n && (r.repo ?? null) === (review.repo ?? null) && (r.area ?? null) === (review.area ?? null)).pop();
  return [...b.batches.values()].filter((x) => x.state === 'landed' && (x.repo ?? null) === (review.repo ?? null) && x.landed.n < review.n
    && (!last || x.landed.n > last.n) && !review.covered.includes(x.id)).sort((x, y) => x.landed.n - y.landed.n);
}

function addedLines(b, c) {
  return (c.findings ?? []).map((f) => `   added by a finding of ${f.from ? b.label(f.from) : f.by}: ${f.title}${f.why ? `: ${f.why}` : ''}`);
}

function findingLines(b, cards, known) {
  const said = [];
  if (known.length) said.push('Do not file again what stands under Known already: to add to one of those cards, give the entry "adds_to": <its number> instead.');
  if (cards.some((c) => b.requirementsOf(c).length)) said.push('An entry about a requirement names it: "requirement": <its number>.');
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

const GUARDS_SHOWN = 15;

// The reviewer's list is finite: the requirements and criteria of its cards, the prunings in reach, and what the tool already guards.
function checkLines(ctx, b, cards, repo) {
  const out = ['Only this, and the prunings in reach:'];
  const reqs = new Map();
  for (const c of cards) {
    const bound = b.boundaryOf(c);
    if (bound.own) {
      out.push(`- card ${c.no}: its own requirement, its criteria above`);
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
  const inScope = new Set(cards.map((c) => c.id));
  const standing = b.standingProbes(repo);
  const near = standing.filter((p) => {
    const pc = b.cards.get(p.card);
    return pc && !inScope.has(pc.id) && b.boundaryOf(pc).requirements.some((r) => reqs.has(r.id));
  }).sort((x, y) => x.no - y.no);
  out.push(`Guarded already, not yours to check again: ${checks.length ? `the check${checks.length > 1 ? 's' : ''} ${checks.join(', ')} on every landing` : 'no check on every landing'}; ${plural(standing.length, 'standing probe')}${near.length ? `, ${near.length} under these requirements:` : ''}`);
  for (const p of near.slice(0, GUARDS_SHOWN)) out.push(`   P${p.no} (card ${b.cards.get(p.card).no}): \`${cut(p.cmd, 120)}\``);
  if (near.length > GUARDS_SHOWN) out.push(`   and ${near.length - GUARDS_SHOWN} more: ${ctx.cmd('list probes')}`);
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

export function reviewerBrief(ctx, review, { code, fromEnv = false } = {}) {
  const b = ctx.board();
  const debt = review.kind === 'debt';
  const batch = debt ? null : b.batches.get(review.batch);
  const batches = debt ? review.covered.map((id) => b.batches.get(id)) : [batch];
  const looks = b.cardsOf(review.looks);
  const cards = b.reviewCards(review);
  const out = [debt ? `# Reviewer brief · review V${review.no} of everything landed since ${short(review.from)}` : `# Reviewer brief · review V${review.no} of batch B${batch.no}`];
  const only = review.paths?.length ? ` -- ${review.paths.map(quote).join(' ')}` : '';
  out.push(`You judge work you did not write. Scope: ${short(review.from)}..${short(review.to)} in ${reviewCheckout(ctx, review)} (\`git diff ${review.from}..${review.to}${only}\`). Change no file there.`);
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
  section(out, 'Delivered requirements this work reaches, to re-prove', reproveLines(ctx, review, batches, cards));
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
  const repairs = repairLines(ctx, b, batches);
  if (repairs.length) saw.push(`Standing probes changed in place, each to judge (${repairs.length}):`, ...repairs);
  const flags = b.config.get('review.clears') ? flagLines(b, review) : [];
  if (flags.length) saw.push(`Changes to what protects, not cleared (${flags.length}); you judge each one:`, ...flags.map((l) => `- ${l}`));
  section(out, 'What the tool saw', saw);
  const prev = debt ? null : b.batchReviews(batch).filter((r) => r.id !== review.id && r.verdict && r.n < review.n).pop();
  const delta = !debt && review.round > 1 && prev?.verdict.verdict === 'changes' && !review.passed;
  if (delta) {
    section(out, 'Open findings', (prev?.verdict.findings ?? []).filter((f) => f.confirmed).map((f) => `- V${prev.no} finding: ${f.title}: ${f.why ?? ''}${f.where ? ` (${f.where})` : ''}`));
  }
  const known = knownAlready(b, cards);
  section(out, 'Known already', known.map((c) => `${c.no} · ${c.title}   [${b.column(c)}]`));
  section(out, 'Red on the target, known and being fixed', knownRedLines(b, cards, review.repo ?? null));
  section(out, 'Rules in force for you', dec.rules);
  pruningSection(out, b, cards);
  runningChoices(out, b, cards);
  const green = runs.filter((r) => r.exit === 0).pop() ?? runs.pop();
  const logRef = green ? `\`${ctx.cmd(`log R${green.no}`)}\` shows its output.` : `\`${ctx.cmd('runs')}\` lists what ran.`;
  const critical = !debt && cards.some((c) => c.class === 'critical');
  const lbl = `V${review.first}`;
  const folder = reviewProbeFolder(review);
  let rule4 = '4. A finding blocks only when it breaks what is written, a real user of the result would hit it, and a probe fails now.';
  if (critical) rule4 += ' This batch holds a critical card: a blocking finding that no command can show (a design or security argument) may come without a probe; say exactly what breaks and for whom.';
  if (swaps.length) rule4 += ' This batch replaces a probe of its own card: a finding that the replacement is wrong may block without a probe; say what the old probe guarded and the new one does not.';
  if (debt) rule4 += ' A confirmed blocking finding becomes the first card in Ready and holds the release.';
  const how = ['', '## How you review'];
  if (delta) {
    how.push(`Round ${review.round} of ${b.config.get('rounds')}. Read only the changes since ${short(review.from)} and the open findings below. Judge only whether each open finding is resolved. Anything new is a card with "blocks": false.${known.length ? ' Do not report again what stands under Known already.' : ''}`);
  } else {
    const passed = review.passed ? b.reviews.get(review.passed.review) : prev?.verdict.verdict === 'approve' ? prev : null;
    const at = review.passed?.tip ?? passed?.to;
    if (passed && review.passed?.swaps) how.push(`V${passed.no} ${review.passed.probes ? 'asked for changes' : 'approved this batch'} at ${short(at)}, and no reviewer has approved the probe replacement as it stands now. Judge it, and the commits since ${short(at)} in full: anything in them may block.`);
    else if (passed && review.passed?.probes) how.push(`V${passed.no} asked for changes, every confirmed finding had a probe, and the batch passed them at ${short(at)}; it came back and its worker committed again. Judge the commits since ${short(at)} in full: anything in them may block.`);
    else if (passed) how.push(`V${passed.no} approved this batch at ${short(at)}; it came back and its worker committed again. Judge the commits since ${short(at)} in full: anything in them may block.`);
    how.push(
      `1. Do not repeat a run the tool recorded green on this commit, and never start a check marked heavy. ${logRef}`,
      `2. Look first at what was only said: the proof lines and the [see] criteria.${cards.some((c) => c.changelog) || hasChangelog(reviewCheckout(ctx, review)) ? ` Judge each card's changelog line by the changelog rules: one idea in the user's terms, true of what landed, in the right group. A change a user meets with no line, or a line for one nobody notices, is a finding with "blocks": false.` : ''}`,
      `3. Hunt for what the proof does not show, inside What you check. Write small probes of your own and run them. A probe is one command that exits 1 while the defect exists, and with another code when it cannot look. Keep probe files under ${path.join(probesDir(ctx.root), folder)}${path.sep} and name them in the command as {probes}/${folder}/<file>.`,
      rule4,
      `   A sign of the board written into the repository (Minions, a board label, a card number) is a finding, unless it is Minions itself.`,
      `5. Everything else you notice is a card, never a reason to send the work back: give it "blocks": false. File only what a person using the product would plausibly hit, never a case that happens once a year to one in a thousand.${known.length ? ' Do not report again what stands under Known already.' : ''}`,
    );
  }
  if (known.length) how.push('   To add to one of those cards, give the finding "adds_to": <its number> and "blocks": false.');
  let k = 6;
  if (rewrites.length) how.push(`${k++}. Test rewrites: judge each one listed under What the tool saw. A rewrite is right when its new expectation asserts the same act the old one guarded, changed only as its cards change it. One that loosens a check, or drops what it guarded for something the cards do not change, is a finding: it blocks with a probe that fails now, and without one it is a card with "blocks": false. In a round after changes, judge each rewrite those changes touched. Name each rewrite you judged in "covered".`);
  if (twins.length) how.push(`${k++}. Probe replacements: judge each one listed under What the tool saw; the twins' files are under ${probesDir(ctx.root)}${path.sep}B<n>${path.sep}. A twin is right when it guards the same act as the probe it retires, changed only as its cards change it. One that guards less, or retires a probe whose act the cards do not change, is a finding: it blocks with a probe that fails now, and without one it is a card with "blocks": false. Name each replacement you judged in "covered".`);
  if (swaps.length) how.push(`   A probe of the batch's own card (${swaps.map((t) => b.label(t.probe)).join(' ')}) is replaced by the worker its work is judged by, and the batch lands only when you approve. It is right only when the old probe is faulty or cannot pass as written, and the new one guards the same act, never less. Read both commands and their files. One that is not right blocks, in any round.`);
  if (debt) how.push(`${k++}. Drift: does every change serve a card named in this brief, and every card what the owner asked for in his words? List what does not under "drift", one question each, written as the owner would be asked it; the board's lead decides whether it reaches him: the question, its context, two to four options and what each leads to, the one you recommend and why, and the option things stay with meanwhile, or that nothing waits. Ask only what he could answer from knowing the product alone.`);
  if (flags.length) how.push(`${k++}. Changes to what protects: judge each one listed under What the tool saw. Clear it when it is right (a test that went with the code it tested, a probe whose card changed, a file that is meant to be large), with the reason in one line; that reason is shown as what you said, never as something seen. A new sentence of the product description, or a new standing check on a card this batch does not carry, is judged the same way: clear it when a card of this batch or an accepted card delivers what it states. Doubt it when it loosens what protects the owner without a reason the cards give, or promises what no card delivers: write one plain line for him, and the lead asks him whether to keep the change or file the card that restores it. A verdict that leaves one unjudged is refused.`);
  const aboutNo = cards[0]?.no ?? 1;
  how.push(`${k++}. ${plainHowLine(b, 'Every finding', { stranger: true })} "title" and "why" are for agents.${debt ? ' A drift entry may reach the owner as a question: write each of its parts the same way.' : ''} ${strangerHow('him')} Give each finding a difficulty, ${DIFFICULTY_HOW}.`);
  how.push(`${k++}. Every finding must ${BREAKS_HOW}. Named, with a probe that fails now, it goes to Ready; beyond, or saying what is written is wrong ("argues" in place of "breaks"), it waits for a yes as a task. Each needs a [run] or [see] line in "done".`);
  how.push(
    `${k++}. One pass. Write your verdict as JSON into this file, with your file tool, not the shell:`,
    inboxFile(ctx, lbl),
    '',
    '{"findings": [{"title": "…", "plain": "…", "why": "what a user hits", "where": "file:line", "blocks": true,',
    `               "done": ["[see] …"], "probe": "<command>", "about": ${aboutNo}, "kind": "defect", "difficulty": "…"}],`,
    ` "covered": "what you read and probed", "not_covered": "what you did not look at"${flags.length ? `,\n "flags": [${(review.flags ?? []).slice(0, 2).map((f, i) => `{"flag": "${b.label(f.ref)}", ${i ? '"doubt": "<one plain line for the owner>"' : '"clear": "<why it is right>"'}}`).join(', ')}]` : ''}${debt ? ',\n "drift": [{"question": "…?", "context": "…", "options": ["<choice> => <what it leads to>", "…"], "recommend": 1, "because": "…", "meanwhile": 1}]}' : '}'}`,
    '',
    `Then run: ${ctx.cmd(`verdict ${lbl}${fromEnv ? '' : ` --code ${code || '<the code from your prompt>'}`}`)}`,
    '',
    `${k}. Your last message is the tool's answer line and nothing else.`,
  );
  out.push(...how);
  return out.join('\n');
}

export function openLeadEvent(situation, ref, entry, { key, cards, sentences } = {}) {
  return { do: 'lead.open', no: NEXT, situation, ref: ref ?? undefined, entry, key: key ?? undefined, cards: cards?.length ? cards : undefined, sentences: sentences?.length ? sentences : undefined };
}

export function openLead(ctx, situation, ref, more) {
  const [ev] = ctx.append([openLeadEvent(situation, ref, undefined, more)]);
  return ctx.board().leads.get(ev.id);
}

function ownerAsk(ctx, waits = '--meanwhile <n>|--nothing-waits', question = '<one question>?', more = '') {
  return ctx.cmd(`ask "${question}" --context "…" --option "<choice> => <what it leads to>" --option "<choice> => <what it leads to>" --recommend <n> --because "…" ${waits}${more}`);
}

function driftSituation(ctx, lead) {
  const b = ctx.board();
  const review = b.reviews.get(lead.ref);
  const entries = review ? driftEntries(review) : [];
  const d = entries[lead.entry - 1] ?? { question: '', options: [] };
  const cards = review ? b.reviewCards(review) : [];
  const options = (d.options ?? []).map(splitOption);
  const parts = { text: d.question, context: d.context, options, recommend: d.recommend, because: d.because, meanwhile: d.meanwhile ?? null, nothing: d.meanwhile == null };
  const told = [
    d.context,
    ...options.map((o, i) => `Option ${i + 1}: ${o.choice}${o.leads ? ` => ${o.leads}` : ''}.`),
    d.recommend ? `The reviewer recommends option ${d.recommend}${d.because ? `, because ${d.because}` : ''}.` : null,
    d.meanwhile != null ? `Things stay with option ${d.meanwhile} meanwhile.` : 'Nothing waits for it.',
  ].filter(Boolean).join(' ');
  const close = (how) => ctx.cmd(`lead L${lead.no} ${how} --note "<why, one line>"`);
  return {
    cards,
    text: `Review V${review?.no ?? '?'} saw work that went beyond what was asked (drift entry ${lead.entry} of ${entries.length}): "${d.question}" ${told} Cards the review covered: ${cards.map((c) => `${c.no} ${c.title}`).join('; ')}. The owner has not been asked.`,
    moves: [
      `leave it and record why: ${close('--left')} records your ruling, which reaches nobody and names the review`,
      `file the fix as a card: ${ctx.cmd(`add "<title>" --c "<criterion>" --plain "…" --from V${review?.no ?? '<n>'}`)}, then ${close('--card <its number>')}`,
      `ask the owner, only when the drift goes against words of his that the record holds (${ctx.cmd(`show ${cards[0]?.no ?? '<card>'}`)} gives them) or changes what he sees or gets: ${askCommand(ctx, parts)}, then ${close('--asked <Q>')}`,
    ],
  };
}

function doubtSituation(ctx, lead) {
  const b = ctx.board();
  const review = b.reviews.get(lead.ref);
  const j = review?.verdict?.flags?.[lead.entry - 1] ?? { items: [] };
  const ent = j.ref ? b.entity(j.ref) : null;
  const label = ent ? b.label(ent) : '?';
  const batch = ent?.kind_ === 'batch' ? ent : null;
  const cards = batch ? b.cardsOf(batch.active) : ent?.kind_ === 'probe' && b.cards.get(ent.card) ? [b.cards.get(ent.card)] : [];
  const parts = {
    text: '', context: '', options: [{ choice: 'keep the change', leads: '' }, { choice: 'restore what protected', leads: '' }], recommend: null, because: '', meanwhile: 1, nothing: false,
  };
  return {
    cards,
    text: `Reviewer ${review?.reviewer ?? '?'} in ${review ? b.label(review) : '?'} doubts a change to what protects, ${label}: ${(j.items ?? []).join('; ')}. The reviewer's line for the owner: "${j.doubt ?? ''}". Cards: ${cards.map((c) => `${c.no} ${c.title}`).join('; ') || 'none'}. The flag stays open until the owner answers.`,
    moves: [
      `ask the owner one question with its five parts and two options: keep the change, or file the card that restores what protected; things stay with keeping it meanwhile; the second option carries --act "2 restore ${label}", so that picking it files that card: ${askCommand(ctx, parts)} --act "2 restore ${label}", then ${ctx.cmd(`lead L${lead.no} --asked <Q> --note "<why, one line>"`)}`,
    ],
  };
}

const CHECK_NAMED = /\bP\d+\b|\bprobes?\b|\bstanding checks?\b/i;
const CHECK_CHANGED = /\b(?:replac|retir|rewrit|chang|remov|swap)/i;
const checkKind = (text) => CHECK_NAMED.test(text ?? '') && CHECK_CHANGED.test(text ?? '');

// the lead's own answers to earlier stops on the same card: each freed the card, so a card it meant to keep out came back in the next batch
function stopsRuledBefore(b, q, card) {
  return [...b.decisions.values()]
    .filter((d) => d.by === 'lead' && d.answers && d.answers !== q.id && b.questions.get(d.answers)?.blocks.includes(card.id))
    .sort((x, y) => x.n - y.n);
}

function earlierRuling(b, q) {
  if (!checkKind(q.text)) return null;
  return [...b.decisions.values()]
    .filter((d) => d.by === 'lead' && d.answers && d.answers !== q.id && checkKind(b.questions.get(d.answers)?.text))
    .sort((x, y) => y.n - x.n)[0] ?? null;
}

function placeOf(card) {
  if (card.area) return `area:${card.area}`;
  return card.tags.length ? `tag:${card.tags[0]}` : null;
}

export function leadSituation(ctx, lead) {
  const b = ctx.board();
  if (settles(lead.situation) && lead.situation !== 'stalled') return settleSituation(ctx, lead);
  if (lead.situation === 'stuck') {
    const q = b.questions.get(lead.ref);
    const card = q ? b.cards.get(q.card ?? q.blocks[0]) : null;
    if (answeredElsewhere(b, lead)) {
      const d = answeredAs(b, q);
      return {
        cards: card ? [card] : [],
        gone: true,
        text: `What this call was raised for no longer waits on the board: Q${q.no} was answered${d ? ` as D${d.no}` : ''}: "${cut(q.answer.text, 300)}".`,
        moves: [`close the call: ${ctx.cmd(`lead L${lead.no} --note "it no longer waits"`)}`],
      };
    }
    const batch = card?.stuck ? b.batches.get(card.stuck.batch) : card ? b.batchOf(card) : null;
    const again = q ? earlierRuling(b, q) : null;
    const before = q && card ? stopsRuledBefore(b, q, card) : [];
    let repeated = q && card ? b.stopsOf(card).filter((x) => x.n > b.ownerWordOn(card) && x.n <= q.n).length : 0;
    if (repeated < 2) repeated = 0;
    const scopes = ['lead', ...(card && placeOf(card) ? [placeOf(card)] : [])];
    const reading = q ? questionReading(b, q) : null;
    const owed = q ? writeUpOwed(b, q) : null;
    const toldFlags = TOLD_PARTS.map(([k, name]) => `--${k} "<${name}>"`).join(' ');
    return {
      cards: card ? [card] : [],
      asked: q?.text ?? null,
      text: `Worker ${batch?.worker ?? '?'} of batch B${batch?.no ?? '?'} stopped on card ${card?.no ?? '?'}: "${q?.text ?? ''}".${reading ? ` The decision model read it as a question to the owner would be read: ${reading.text}.${owed ? ' It looks like his decision: when you settle it in his place, you write it up for him.' : ''}` : ''}`,
      again: [
        ...(before.length ? [`Card ${card.no} stopped before, and the lead answered each stop itself (${before.map((d) => `D${d.no}`).join(' ')}; last: ${cut(decisionLine(b, before.at(-1)), 300)}). Each answer freed the card into Ready, and the next batch took it again: a ruling of yours keeps no card out of work.`] : []),
        ...(again ? [`A question of this kind was ruled before, and this one may be the same: ${cut(decisionLine(b, again), 300)}. If it is, this is its second time, and a rule answers it, not one more ruling.`] : []),
        ...(card && repeated ? [`This is card ${card.no}'s stop number ${repeated} since the owner last answered about it: an answer of yours no longer frees it, and the card stays out of work until he answers. Pass it to him.`] : []),
      ].join('\n') || null,
      moves: [
        `look at the rulings made so far before you rule: ${ctx.cmd('list decisions --all')}`,
        owed
          ? `answer it yourself only with a write-up for the owner, in three parts he can read without knowing the board (${TOLD_PARTS.map(([, name]) => name).join(', ')}): ${ctx.cmd(`answer Q${q?.no} "…" ${toldFlags}`)}. ${strangerHow('him')}`
          : `answer it yourself when it is yours to decide: ${ctx.cmd(`answer Q${q?.no} "…"`)}`,
        `pass it to the owner when it is his: ${ownerAsk(ctx, `--blocks ${card?.no}`)}, then ${ctx.cmd(`answer Q${q?.no} "asked the owner: <Q2>"`)}`,
        `an answer of yours frees card ${card?.no ?? '?'}, and it goes on in work: its batch continues it, or it goes back to Ready and the next batch takes it. When it should stay out of work (set aside, put off, back to ideas), that is the owner's, since only he puts an accepted card away: pass it to him as above; his question holds the card, and no batch takes it until he answers`,
        `when card ${card?.no ?? '?'} has to wait for another card (it can be done or checked only once that card is done), name that card, since neither your answer nor his frees it into the wait by itself: record the wait yourself when it is technical, ${ctx.cmd(`edit ${card?.no ?? '<card>'} --after <card>`)}, then answer as above; when the wait is his to decide, give the option that holds it the wait act: ${ownerAsk(ctx, `--blocks ${card?.no ?? '<card>'}`, '<one question>?', ' --act "1 wait for <card>"')}. Either way the card stays out of work until that card is done, and nobody asks about the same wait again`,
        ...(again ? [
          `on the second time, when it is technical: answer it as above and record the rule too, so that the next question of this kind follows it: ${ctx.cmd(`decide "<the rule, in plain words>" ${scopes.map((s) => `--scope ${s}`).join(' ')}`)}`,
          `on the second time, when it is his (a consent, a ban, a change in what he gets): pass it to him instead, with the rule as option 1; the text of option 1 is recorded as written, and picking it records the rule: ${ownerAsk(ctx, `--blocks ${card?.no}`, '<one question>?', ` --act "1 rule ${scopes.join(' ')}"`)}, then ${ctx.cmd(`answer Q${q?.no} "asked the owner: <Q2>"`)}`,
        ] : []),
      ],
    };
  }
  if (lead.situation === 'escalated') {
    const batch = b.batches.get(lead.ref);
    const cards = b.cardsOf(batch?.cards ?? []);
    const rounds = b.config.get('rounds');
    const usedRounds = !!batch && b.roundsSpent(batch) >= rounds && batch.lastBack?.kind === 'changes';
    let text;
    const since = batch?.takeovers.length ? batch.takeovers[batch.takeovers.length - 1].n : 0;
    const died = batch ? [...b.agents.values()].filter((a) => a.ref === batch.id && a.role === 'worker' && a.n > since && a.state !== 'running' && isAttempt(a)) : [];
    const byHand = !!batch && staleByHand(b, batch);
    if (usedRounds) text = `Batch B${batch.no} (cards ${cards.map((c) => c.no).join(' ')}) has used its ${rounds} review rounds.`;
    else if (byHand) text = `Batch B${batch.no} (cards ${cards.map((c) => c.no).join(' ')}) was handed out by hand${batch.carrier ? ` to ${batch.carrier.name}` : ''}, and for ${b.config.get('stale')} min nothing came from it: no commit, no change in its checkout, no event. The engine starts no worker of its own on it until you decide: its carrier may still be at work, so look before you take it over.`;
    else if (batch && batch.state === 'open' && died.length) {
      text = `Batch B${batch.no} (cards ${cards.map((c) => c.no).join(' ')}): ${plural(died.length, 'worker')} ended without a report (last: ${died[died.length - 1].state}).`;
    } else {
      const run = batch?.lastBack?.run ? b.runs.get(batch.lastBack.run) : null;
      text = `Batch B${batch?.no} (cards ${cards.map((c) => c.no).join(' ')}) has come back ${plural(batch?.backs ?? 0, 'time')}. Last: ${batch ? backReason(b, batch) : '?'}${run?.tail ? `: ${cutTail(run.tail, 600)}` : ''}.`;
    }
    return {
      cards,
      text,
      moves: [
        ...(byHand ? [
          `see whether ${batch.carrier ? batch.carrier.name : 'the worker it was handed to'} still works on it (its thread, its checkout ${batch.worktree ?? 'not taken yet'}); while it does, leave the batch alone: its next commit or report ends this call`,
          `when nobody carries it any more, give it to the engine, which starts a fresh worker: ${ctx.cmd(`takeover B${batch.no} --why "…"`)}`,
        ] : []),
        `hand it to a fresh worker with a changed approach: ${ctx.cmd(`takeover B${batch?.no} --why "…"`)}`,
        `propose smaller cards and ask the owner to swap them in: ${ctx.cmd(`add … --plain "…" --kind idea --from ${cards[0]?.no ?? '<card>'}`)}, then ${ownerAsk(ctx, `--blocks ${cards[0]?.no ?? '<n>'}`, '<the swap you propose, in plain words>?')}`,
        `ask the owner: ${ownerAsk(ctx)}`,
      ],
    };
  }
  if (lead.situation === 'stalled') {
    const r = b.reviews.get(lead.ref);
    const batches = r ? b.reviewBatches(r) : [];
    const cards = r ? b.reviewCards(r) : [];
    const last = r ? reviewerRuns(b, r).pop() : null;
    const what = r?.kind === 'batch' ? `of batch B${batches[0]?.no ?? '?'}` : 'of the debt';
    return {
      cards,
      text: `Review V${r?.no ?? '?'} ${what} (cards ${cards.map((c) => c.no).join(' ')}) is stalled: ${r ? stallText(b, r) : 'its reviewer ended without a verdict'}. The engine starts it no more; nothing lands meanwhile.`,
      moves: [
        ...(last ? [`read what the last reviewer printed: ${ctx.cmd(`log A${last.no}`)}`] : []),
        `have a fresh reviewer finish it by hand: ${ctx.cmd(r?.kind === 'debt' ? `review --debt${r.area ? ` --area ${r.area}` : ''}${r.repo ? ` --repo ${r.repo}` : ''}` : `review B${batches[0]?.no ?? '?'}`)} gives V${r?.no ?? '?'} a new code and prints the reviewer's prompt; the engine then starts it no more`,
        `ask the owner, with what you found: ${ownerAsk(ctx)}. His moves: raise attempts, so the engine starts the reviewer again; change the reviewer runner; or cancel the batch`,
      ],
    };
  }
  if (lead.situation === 'word') return wordSituation(ctx, lead);
  if (lead.situation === 'phrase') return phraseSituation(ctx, lead);
  if (lead.situation === 'plain') return plainSituation(ctx, lead);
  if (lead.situation === 'keeps') return keepsSituation(ctx, lead);
  if (lead.situation === 'wait') return waitSituation(ctx, lead);
  if (lead.situation === 'drift') return driftSituation(ctx, lead);
  if (lead.situation === 'doubt') return doubtSituation(ctx, lead);
  const cards = b.cardsIn('ready').filter((c) => b.inEngineTags(c) && b.unshaped(c));
  return {
    cards,
    text: `${cards.length} accepted cards have no criterion: ${cards.map((c) => `${c.no} ${c.title}`).join('; ')}.`,
    moves: [
      `give each card criteria, a class, a difficulty and an area: ${ctx.cmd(`edit ${cards[0]?.no ?? '<n>'} --c "…" --class … --difficulty … --area …`)}. The difficulty is ${DIFFICULTY_HOW}. A criterion is \`[owner]\` only for what needs his eyes or his judgement; what a check, a command or someone's look can observe is \`[run]\` or \`[see]\`. An \`[owner]\` criterion also says what he looks at and where.`,
      `ask the owner where his intent is not clear from his words: ${ownerAsk(ctx)}`,
    ],
  };
}

function wordSituation(ctx, lead) {
  const b = ctx.board();
  const q = b.questions.get(lead.ref);
  const cards = q ? b.heldCards(q) : [];
  if (!q || b.rewriteWhy(q) !== 'language') return { cards, gone: true, text: 'The question this call was raised for no longer waits to be written in the owner\'s language.', moves: [`close the call: ${ctx.cmd(`lead L${lead.no} --note "it no longer waits"`)}`] };
  const said = ownerSample(b);
  const extra = [...(q.card ? ['--card', String(b.cards.get(q.card)?.no)] : []), '--rewrites', `Q${q.no}`];
  return {
    cards,
    text: `Q${q.no} is the tool's own question to the owner, in English, and his words on this board are in another language${said ? `: "${said}"` : ''}. ${b.toRewrite(q) ? 'He does not see it until it is written in his language.' : 'Nobody wrote it in his language in time, so he sees it in English until it is.'}`,
    moves: [
      `write the same question in the language of his words, part by part: the question, its context, each option and where it leads, the reason for the recommendation; keep the recommended option and what happens meanwhile as they are: ${askCommand(ctx, rewriteParts(b, q), extra)}, then ${ctx.cmd(`lead L${lead.no} --made <the new Q> --note "<one line>"`)}`,
    ],
  };
}

function phraseSituation(ctx, lead) {
  const b = ctx.board();
  const wanted = unphrasedSentences(ctx);
  if (!wanted.length) return { cards: [], text: 'No sentence of the tool waits for a phrase in the owner\'s language any more.', moves: [`close the call: ${ctx.cmd(`lead L${lead.no} --note "none waits"`)}`] };
  return {
    cards: [],
    text: `The owner writes on this board in another language. What waits on him is told in the tool's own sentences, each written once in his language as the board's phrase for it, and ${plural(wanted.length, 'sentence')} ${wanted.length > 1 ? 'have' : 'has'} none yet, so what is told in ${wanted.length > 1 ? 'them' : 'it'} is held back from him until ${wanted.length > 1 ? 'they have' : 'it has'}:\n${wanted.map((k) => `  ${k}`).join('\n')}`,
    moves: [
      `write a phrase for each, ${phraseHow(b)}: ${ctx.cmd('phrase "<the sentence as listed>" "<the same in his language>"')}; a sentence with "(s)" stands for every count, so write it so that it reads well with any number`,
      `then close the call: ${ctx.cmd(`lead L${lead.no} --note "<one line>"`)}`,
    ],
  };
}

function plainSituation(ctx, lead) {
  const b = ctx.board();
  const c = b.cards.get(lead.ref);
  if (!c || c.plain) return { cards: [], gone: true, text: 'The card this call was raised for no longer waits for its line.', moves: [`close the call: ${ctx.cmd(`lead L${lead.no} --note "it has its line"`)}`] };
  const said = ownerSample(b);
  const heard = said ? ` His words on this board: "${said}".` : ' He has written nothing on this board, so English is assumed.';
  const waits = withheldWaits(ctx).find((it) => it.unwritten.some((x) => x.id === c.id));
  if (waits) return {
    cards: [c],
    text: `${c.no} ${c.title} is part of something that waits on the owner (${waits.name}), and the owner is told about that thing from the lines for him of its cards. This card has none, so he does not see it until it has one. Its why, for agents: ${c.why ?? 'none'}.${heard}`,
    moves: [
      `write the line in the language of his words, or in English when he has written none, for a person who has read nothing of the board: ${ctx.cmd(`edit ${c.no} --plain "<${c.kind === 'requirement' ? 'what it gives him' : 'what it changes for him'}, in 1 to 3 sentences, with no number, label or file name>"`)}`,
      `then close the call: ${ctx.cmd(`lead L${lead.no} --made ${c.no} --note "<one line>"`)}`,
    ],
  };
  if (redCheckCard(c)) return {
    cards: [c],
    text: `${c.no} ${c.title} is a check the tool filed itself, because it went red. A red check shows that it stopped passing, not that the problem it guards is back: a check can be out of date after the page changed, and nobody has looked yet whether the problem is there. Its why, for agents: ${c.why ?? 'none'}.${heard}`,
    moves: [
      `write the line in the language of his words, or in English when he has written none: say that the check went red and that whether the problem it guards came back is still being checked, and never that the problem is back: ${ctx.cmd(`edit ${c.no} --plain "<the check went red; whether what it guards came back is still being checked; what he meets meanwhile>"`)}`,
      `then close the call: ${ctx.cmd(`lead L${lead.no} --made ${c.no} --note "<one line>"`)}`,
    ],
  };
  return {
    cards: [c],
    text: `${c.no} ${c.title} is a defect the tool filed itself, and it has no line for the owner yet: the tool writes none, since he reads these in the language he writes in. Its why, for agents: ${c.why ?? 'none'}.${heard}`,
    moves: [
      `write the line in the language of his words, or in English when he has written none: ${ctx.cmd(`edit ${c.no} --plain "<what goes wrong for the owner, when he meets it, and what he loses>"`)}`,
      `then close the call: ${ctx.cmd(`lead L${lead.no} --made ${c.no} --note "<one line>"`)}`,
    ],
  };
}

function keepsSituation(ctx, lead) {
  const b = ctx.board();
  const q = b.questions.get(lead.ref);
  const cards = q ? b.cardsOf(b.builtUnder(q.id).flatMap((x) => (x.active.length ? x.active : x.cards))) : [];
  if (!q || b.defaultRead(q) !== 'unread') return { cards, gone: true, text: 'The answer this call was raised for is read already.', moves: [`close the call: ${ctx.cmd(`lead L${lead.no} --note "it is read already"`)}`] };
  const built = b.builtUnder(q.id);
  const options = q.options.map((o, i) => `${i + 1}. ${o}${o === q.default ? ' (the default)' : ''}`).join('; ');
  const read = (how) => ctx.cmd(`answer Q${q.no} --read ${how} --note "<how his words say it>"`);
  return {
    cards,
    text: `Q${q.no} asked: "${q.text}"${options ? ` Its options: ${options}.` : ''} Meanwhile it runs on its default: "${q.default}". The answer is "${q.answer.text}"${q.answer.who ? `, from ${q.answer.who}` : ''}. The tool reads only English words for whether an answer keeps a default, and these it cannot settle, so the default stays in force and nothing is sent back until they are read.${built.length ? ` Built under the default: ${built.map((x) => `B${x.no} (${x.state})`).join(', ')}; an answer against it sends what is not landed back to its worker.` : ''}`,
    moves: [
      `when his words keep the default (they say to leave it, or name the default in other words): ${read('keeps')}`,
      `when they choose anything else, or change the default: ${read('against')}`,
      ...built.filter((x) => x.state === 'reported').map((x) => `send B${x.no} back to work: a fresh worker takes it over, and nothing lands it until that worker reports: ${ctx.cmd(`takeover B${x.no} --why "…"`)}`),
    ],
  };
}

function waitSituation(ctx, lead) {
  const b = ctx.board();
  const w = [...unheldWaits(ctx), ...unshownWaits(ctx)].find((x) => x.key === lead.key);
  const cards = b.cardsOf(w?.cards ?? lead.cards ?? []);
  if (!w) return { cards, gone: true, text: 'What this call was raised for no longer waits on the board.', moves: [`close the call: ${ctx.cmd(`lead L${lead.no} --note "it no longer waits"`)}`] };
  const cardNo = b.cards.get(w.ref)?.no ?? '<card>';
  const open = b.questionsOpen().filter((q) => w.cards.some((id) => q.blocks.includes(id) || q.card === id) && b.takeable(q));
  const back = open.map((q) => `Q${q.no} asks the owner about it: "${q.text}"${q.options.length ? ` (${q.options.join(' | ')})` : ''}. How to repair a defect no command shows, and whether to show it first, is the lead's: take the question back and decide it yourself: ${ctx.cmd(`answer Q${q.no} --take-back --note "…"`)}. When it asks what the product should do, it stays with him: ${['unshown', 'unheld'].includes(w.kind) ? ctx.cmd(`lead L${lead.no} --made Q${q.no} --note "…"`) : 'ask him again in a question that says only that'}`);
  const answer = w.kind === 'unshown' ? [...b.questions.values()].filter((q) => q.answer && !q.answer.takenBack && q.answer.by !== 'engine' && (q.blocks.includes(w.ref) || (q.card === w.ref && b.leads.has(q.lead)))).pop() : null;
  const own = {
    unlanded: [`land it: ${w.move}; when it cannot land, the tool says why, and that reason is what you settle`, `cancel it when its work is no longer wanted: ${ctx.cmd(`cancel ${b.label(w.ref)} --why "…"`)}`],
    stopped: [`read the questions it stopped on: ${ctx.cmd(`show ${cardNo}`)}`, `it stopped on the same thing after an answer, so no ruling of yours frees it: pass it to the owner, and his question holds the card until he answers: ${w.move}. When the stop is about a proof the tool refuses, give an option that accepts it the act that lets the work land, such as --act "1 retire <the probe it cannot pass>"; his pick does it, and the next worker lands the card without asking again`],
    twin: [`keep one batch and cancel the other: ${w.move}`],
    unheld: [`read it and what it waits for: ${ctx.cmd(`show ${b.cards.has(w.ref) ? cardNo : b.label(w.ref)}`)}`, `bring what it waits for, or free it from that: ${w.move}`],
    silent: [`read what it printed last: ${w.move}`, 'stopping it is the owner\'s (minions stop): write that up for him when it hangs'],
    unshown: [`show the fault with a probe that exits 1 on the target (any other failure, such as a setup that breaks or an option the target lacks, shows nothing): ${w.move}. Run the code of the current directory, on a throwaway board, never the live record. Write the command against {dir}: a command that names the main checkout's path is refused.`, `a fault of a command that records (ask, add, decide, answer and the rest) is shown on a board made for the run: --root <a new temporary folder> on every command, removed when the run ends. Never show it on the board you lead.`, ...(answer ? [`his answer to Q${answer.no}, "${answer.answer.text}", decides it: when it says to repair it, take it into work on that word: ${ctx.cmd(`accept ${cardNo} --note "his answer to Q${answer.no}: <his words>" --line "…"`)}; when it says to leave it, put it away or drop it: ${ctx.cmd(`defer ${cardNo} --why "…" --line "…"`)}, ${ctx.cmd(`drop ${cardNo} --why "…" --line "…"`)}`] : []), `when no command can show it, the lead decides it, and it counts in the owner's daily line: take it into work on the other evidence (a red run, a failing CI run): ${ctx.cmd(`accept ${cardNo} --note "<the other evidence, in one line>" --line "…"`)}; or put it away or drop it: ${ctx.cmd(`defer ${cardNo} --why "…" --line "…"`)}, ${ctx.cmd(`drop ${cardNo} --why "…" --line "…"`)}`, `--line is one plain sentence for his daily line of what was taken, put away and dropped, in the language he writes in: what you did with the card and why`],
  }[w.kind] ?? [];
  const named = cards.length ? ` Cards: ${cards.map((c) => `${c.no} ${c.title}`).join('; ')}.` : '';
  const sends = [...new Set([b.batches.get(w.ref), ...cards.map((c) => b.batchOf(c))])]
    .filter((x) => x?.state === 'reported')
    .map((x) => `send B${x.no} back to work: a fresh worker takes it over, and nothing lands it until that worker reports: ${ctx.cmd(`takeover B${x.no} --why "…"`)}`);
  if (w.kind === 'unshown') return { cards, text: `${w.what}, since ${w.since} (${w.long}).${named}`, moves: [...back, ...own, ...sends] };
  return {
    cards,
    text: `Nobody holds this: ${w.what}, since ${w.since} (${w.long}).${named}`,
    moves: [...back, ...own, ...sends, `write it up for the owner when it is his: ${ownerAsk(ctx)}`],
  };
}

const CLOSES_MOVED = new Set(['escalated', 'wait', 'ideas', 'considering', 'markers', 'refs', 'away', 'stalled']);
const CLOSES_HOW = 'It closes once its thing moved, or --made names an open Q, B or other card that holds it.';
const GONE_HOW = 'It closes as done, not as a failed call: what it was raised for no longer waits.';

// his answer to what the engine asked once earlier calls on the same thing were used up; a settling call and a defect nothing shows say it in their own text
function heardBefore(b, lead, cards) {
  if (!['escalated', 'shape', 'stalled', 'wait'].includes(lead.situation) || lead.key?.startsWith('unshown:')) return [];
  const calls = [...b.leads.values()].filter((l) => l.situation === lead.situation && l.ref === lead.ref && l.key === lead.key && l.n < lead.n);
  const q = saidAbout(b, calls, cards.map((c) => c.id));
  return q ? [`The owner answered Q${q.no} about it: "${cut(q.answer.text, 300)}"; act on what he said. Words of his about the board's agents are the console's to record: ${stopIntents()}.`] : [];
}

function noEngineTagsLine(ctx) {
  return `engine tags: none · the engine takes no work until a tag is listed, except a fix for a check red on the target; the list changes with the owner's words: ${ctx.cmd(`set engine.tags "<tags>" --words "<the owner's exact words>"`)}`;
}

export function leadBrief(ctx, lead) {
  const b = ctx.board();
  const s = leadSituation(ctx, lead);
  const standing = b.standingProbes(undefined);
  const probed = (s.cards ?? []).some((c) => standing.some((p) => p.card === c.id));
  const out = [`# Lead brief · L${lead.no}`, `You decide one thing on the board "${cut(b.goal ?? '', 120)}" and then stop. You write no code.`, b.engineTagsLine() ?? noEngineTagsLine(ctx), ...(probed ? [`standing probes: ${probesRunText(b)}`] : [])];
  const dec = decisions(b, 'lead', s.cards);
  section(out, 'Boundaries', dec.boundaries);
  section(out, 'Situation', [s.text, ...heardBefore(b, lead, s.cards), ...(s.again ? [s.again] : [])]);
  const ruling = `A decision of yours that changes what the owner sees or gets is a question to him that already runs on your choice: ask it with its five parts, give the option you chose as --meanwhile <n> and the card it is about as --card <card> (${ctx.cmd(`ask "<one question>?" … --meanwhile <n> --card ${s.cards[0]?.no ?? '<card>'}`)}). Your choice is in force at once, and an answer against it sends back what was built under it. Any other ruling of yours is a decision with its reach: ${ctx.cmd(`decide "<text>" --scope card:${s.cards[0]?.no ?? '<cards>'}`)}.`;
  section(out, 'What you may do', [...(settles(lead.situation) ? [lead.situation === 'tick' ? TICK_HOW : SETTLE_HOW] : []), ...(lead.situation === 'considering' ? [PLAN_HOW] : []), ...s.moves.map((x) => `- ${x}`), ruling, `${plainHowLine(b, 'A card you file (--plain)', { stranger: true })} A question to him has ${PARTS_TEXT}. ${strangerHow('him')} ${WHOSE_HOW[0].toUpperCase()}${WHOSE_HOW.slice(1)}. A card without one may get it: ${ctx.cmd('edit <card> --plain "…"')}.`, "The owner's, never the lead's: the goal, a protection, the intake (not commissioned ideas), anything leaving the machine, money, stopping the agents."]);
  section(out, 'Rules in force for you', dec.rules);
  // the close refuses a decision for every wait but a silent agent's, which may stay as it is
  const madeKinds = lead.situation === 'wait' && !lead.key?.startsWith('silent:') ? '<Q|B|card>' : '<D|Q|card|B|V>';
  const finish = lead.situation === 'phrase' ? `lead L${lead.no} --note "<what you wrote, one line>"` : lead.situation === 'drift' ? `lead L${lead.no} --left|--card <n>|--asked <Q> --note "<what you decided and why, one line>"` : lead.situation === 'doubt' ? `lead L${lead.no} --asked <Q> --note "<what you asked and why, one line>"` : s.gone ? `lead L${lead.no} --note "<what you decided and why, one line>"` : `lead L${lead.no} --made ${madeKinds} --note "<what you decided and why, one line>"`;
  const made = lead.situation === 'phrase' ? ['The call counts as failed while a sentence still waits for its phrase.'] : ['drift', 'doubt'].includes(lead.situation) ? [] : s.gone ? [GONE_HOW] : ['Without --made the call counts as failed.', ...(CLOSES_MOVED.has(lead.situation) && !/^(silent|stopped):/.test(lead.key ?? '') ? [CLOSES_HOW] : [])];
  out.push('', '## Finish', ctx.cmd(finish), ...made, "Your last message is the tool's answer line and nothing else.");
  return out.join('\n');
}

export function brief(ctx, ent, opts = {}) {
  if (ent.kind_ === 'batch') return workerBrief(ctx, ent);
  if (ent.kind_ === 'review') return reviewerBrief(ctx, ent, opts);
  if (ent.kind_ === 'lead') return leadBrief(ctx, ent);
  throw new Refusal(`${ctx.board().label(ent)} has no brief: briefs exist for batches, reviews and lead calls`, ctx.cmd('list batches'));
}
