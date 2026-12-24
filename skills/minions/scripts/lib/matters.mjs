import { answerArgs, cardsHeld, unreadWords } from './about.mjs';
import { liveAgent, backReason, leftoverMove, handHeld, handHolder, staleSince, workGone, workGoneText, workGoneMove, reviewCall } from './moves.mjs';
import { roundsUsed, workerTries, staleByHand, reviewStalled, stallText } from './engine.mjs';
import { consoleThings, missingMove, tickAsk, askedAbout } from './settle.mjs';
import { unheldWaits } from './waits.mjs';
import { driftEntries } from './drift.mjs';
import { entryLabel } from './flags.mjs';
import { isAttempt } from './state.mjs';
import { askCommand, splitOption } from './asked.mjs';
import { unfiledReds, unfiledText, nameCheckCmd, resultText } from './backing.mjs';
import { resultKey } from './lasts.mjs';
import { cut, plural, short, runName } from './util.mjs';

// What only the session that leads the board decides: no agent is raised for one. The watch sends each to the lead's thread once,
// as the event decide, with the command that settles it from the lead's session.
export const MATTERS = ['stuck', 'escalated', 'stalled', 'tick', 'markers', 'refs', 'away', 'wait', 'drift', 'doubt', 'red'];

const OR = '   or   ';

function finished(b, c) {
  return !!(c.landed || c.done || c.mark) || ['done', 'delivered', 'dropped', 'parked'].includes(b.column(c));
}

// every card that a question to the lead holds ended or was put away, as every machine of a shared board can tell; one that was asked about finished cards never rests
export function heldRests(b, q) {
  const cards = cardsHeld(b, q);
  return cards.length > 0 && !q.finished && cards.every((c) => c.over || c.landed || c.done || c.mark || b.seriesParked(c));
}

// a question an agent put to the lead waits while it is open and something it holds is still open
function stuckWaits(b, q) {
  if (!q || !b.awaitsAnswer(q) || unreadWords(b, q)) return false;
  const cards = cardsHeld(b, q);
  return !cards.length || q.finished || cards.some((c) => !finished(b, c));
}

function stuckMatters(ctx, b) {
  const out = [];
  for (const q of b.questionsOpen()) {
    if (q.to !== 'lead' || !stuckWaits(b, q)) continue;
    const card = b.cards.get(q.card ?? q.blocks[0]) ?? null;
    const batch = card?.stuck ? b.batches.get(card.stuck.batch) : card ? b.batchOf(card) : null;
    const who = batch ? `worker ${batch.worker} of B${batch.no}${card ? ` stopped on card ${card.no}` : ''}` : card ? `card ${card.no}` : 'an agent';
    out.push({ kind: 'stuck', key: `stuck:${q.id}`, stands: `stuck:${q.id}:${b.waits.get(q.id)?.again ?? ''}`, ref: q.id, cards: card ? [card] : [], line: `Q${q.no} to the lead, from ${who}: "${cut(q.text, 200)}"`, cmd: ctx.cmd(answerArgs(b, q, { text: '<your answer>' })) });
  }
  return out;
}

// the first finding that alone keeps a batch out while its worker says it is wrong, and that nobody judges yet
const unanswered = (b, x) => b.disputes(x).find((d) => !b.findingReview(x, d.key));

// why a batch waits for a decision no worker of the engine's makes
export function escalationWhy(ctx, b, x) {
  if (liveAgent(b, x.id) || ctx.awayBatch(x) || b.orphanOf(x) || ctx.noCheckout(x.repo) || ctx.lacks(b.cardsOf(x.active)).length) return null;
  const rounds = `it has used its ${plural(b.config.get('rounds'), 'review round')}`;
  if (x.state === 'reported') return b.needsReview(x) && !b.openReview(x) && roundsUsed(b, x) ? rounds : null;
  const wrong = unanswered(b, x);
  if (wrong) return `its worker says that the finding ${b.findingLabel(wrong.key)} "${cut(wrong.finding.title, 80)}", which sent it back, is wrong: "${cut(wrong.why, 200)}"`;
  if (handHeld(b, x) || b.answerWait(x) || b.cardWait(x) || (x.state === 'back' && b.markersWaiting(x))) return null;
  if (handHolder(b, x) && staleByHand(b, x)) return `it was handed out by hand${x.carrier ? ` to ${x.carrier.name}` : ''}, and for ${b.config.get('stale')} min nothing came from it: no commit, no change in its checkout, no event; look whether its carrier still works on it before you take it over`;
  if (x.state === 'back' && roundsUsed(b, x)) return rounds;
  if (workerTries(b, x) < b.config.get('attempts')) return null;
  const died = x.tally.workers.filter((w) => w.state !== 'running' && isAttempt(w));
  if (x.state === 'open' && died.length) return `${plural(died.length, 'worker')} ended without a report (last: ${died[died.length - 1].state})`;
  return `it came back ${plural(x.backs, 'time')}; last: ${backReason(b, x)}`;
}

function escalatedMatters(ctx, b) {
  const out = [];
  for (const x of b.openBatches()) {
    const why = escalationWhy(ctx, b, x);
    if (!why) continue;
    const cards = b.cardsOf(x.active);
    const dispute = unanswered(b, x)?.key;
    const byHand = !dispute && x.state !== 'reported' && handHolder(b, x) && staleByHand(b, x);
    const stands = ['escalated', x.id, x.takeovers.length, x.reports.length, x.backs, x.tally.workers.length, dispute ?? (byHand ? staleSince(b, x) : '')].join(':');
    if (workGone(ctx, x)) {
      out.push({ kind: 'escalated', key: `escalated:${x.id}:${x.takeovers.length}`, stands, ref: x.id, cards, line: `B${x.no} (cards ${cards.map((c) => c.no).join(' ')}) gets no worker until you decide, and ${workGoneText(x)}: no worker can take it over; cancel it, and its cards go back to Ready`, cmd: workGoneMove(ctx, x) });
      continue;
    }
    const used = x.takeovers.length >= b.config.get('takeovers');
    const wrong = unanswered(b, x);
    const label = wrong && b.findingLabel(wrong.key);
    const cmd = wrong ? `${ctx.cmd(`review B${x.no} --finding ${label}`)}${OR}${ctx.cmd(`finding ${label} --end --note "…"`)}` : used ? ctx.cmd(`cancel B${x.no} --why "…"`) : `${ctx.cmd(`takeover B${x.no} --why "…"`)}${OR}${ctx.cmd(`cancel B${x.no} --why "…"`)}`;
    out.push({ kind: 'escalated', key: `escalated:${x.id}:${wrong ? `${label}:${x.reports.length}` : x.takeovers.length}`, stands, ref: x.id, cards: b.cardsOf(x.active), line: `B${x.no} (cards ${b.cardsOf(x.active).map((c) => c.no).join(' ')}) gets no worker until you decide: ${why}${used ? `, and it has used its ${plural(x.takeovers.length, 'takeover')}` : ''}`, cmd });
  }
  return out;
}

function stalledMatters(ctx, b) {
  const out = [];
  for (const r of b.openReviews()) {
    if (!reviewStalled(b, r) || askedAbout(b, b.reviewCards(r)) || ctx.noCheckout(r.kind === 'batch' ? b.batches.get(r.batch)?.repo : r.repo)) continue;
    const again = reviewCall(b, r);
    const runs = [...b.agents.values()].filter((a) => a.ref === r.id && a.role === 'reviewer' && isAttempt(a)).length;
    out.push({ kind: 'stalled', key: `stalled:${r.id}:${runs}`, ref: r.id, cards: b.reviewCards(r), line: `${b.label(r)} ${r.kind === 'batch' ? `of ${b.label(r.batch)}` : 'of the debt'} is stalled: ${stallText(b, r)}; the engine starts it no more, and nothing lands meanwhile`, cmd: `${ctx.cmd(again)}   (a fresh reviewer by hand)${r.kind === 'batch' ? `${OR}${ctx.cmd(`cancel ${b.label(r.batch)} --why "…"`)}` : ''}` });
  }
  return out;
}

function thingCmd(ctx, b, t) {
  if (t.kind === 'tick') return missingMove(ctx, t)?.cmd ?? tickAsk(ctx, t, ' [--look <card>/<exhibit>]');
  if (t.kind === 'markers') return `${ctx.cmd(leftoverMove(b, t.batch).args)}${OR}${ctx.cmd(`fine B${t.batch.no}`)}   (when they are meant to be there)`;
  if (t.kind === 'refs') return `${ctx.cmd('edit <card> --ref <system>:<key>')}${OR}${ctx.cmd('edit <card> --out <one of its references>')}`;
  return ctx.cmd(`repo add ${t.repo} <its folder>`);
}

function thingLine(t) {
  if (t.kind === 'tick') return `${t.line}: you put it to the owner${t.answer ? `; he answered Q${t.answer.no} "${cut(t.answer.answer.text, 80)}": when that does not tick it, file a card for what he says is missing` : ''}`;
  if (t.kind === 'markers') return `${t.line}: no worker starts on it until you say whether they are meant to be there`;
  return t.line;
}

const finishedAt = (c) => [c.landed?.at, c.done?.at].filter(Boolean).sort().at(-1);

// Since when a tick waits, with what began it, for two things may end in one second: the last card it is about was finished, or dropped where it never was; its card or its
// tag came back; what was asked of the tag came anew; or he stopped being asked
function tickSince(b, t) {
  const s = t.tag ? b.series.get(t.tag) : null;
  const [card] = t.cards;
  const began = s
    ? [...[s, ...b.tagAncestors(t.tag).map((x) => b.series.get(x))].map((x) => [x?.reopened, 'open']), [s.owedAt, 'owed'], [s.askedUntil, 'asked'], ...b.tagCards(t.tag).map((c) => [finishedAt(c) ?? (c.mark === 'dropped' ? c.markAt : null), c.id])]
    : [[card.mark ? null : card.markAt, 'back'], [card.askedUntil, 'asked'], [finishedAt(card), 'done']];
  return began.filter(([at]) => at).reduce((x, y) => (y[0] >= x[0] ? y : x), ['', '']).join(' ');
}

// conflict markers stand since the batch came back; nothing says since when cards have no reference or no checkout, so a group of them is known by its cards
function thingStands(b, t) {
  if (t.kind === 'tick') return `${t.key}:${tickSince(b, t)}`;
  return `${t.key}:${t.batch?.lastBack.at ?? t.cards.map((c) => c.id).join(',')}`;
}

function thingMatters(ctx, b) {
  return consoleThings(ctx).map((t) => ({
    kind: t.kind, key: `${t.key}:${t.answer?.answer.n ?? 0}:${t.cards.map((c) => c.no).join(',')}`, stands: thingStands(b, t), ref: t.ref, cards: t.cards, line: thingLine(t), cmd: thingCmd(ctx, b, t),
  }));
}

function waitMatters(ctx) {
  return unheldWaits(ctx).filter((w) => w.over).map((w) => ({ kind: 'wait', key: `wait:${w.key}:${w.since}`, ref: w.ref, cards: ctx.board().cardsOf(w.cards), line: w.line, cmd: w.move, wait: w }));
}

function entryMatters(ctx, b) {
  const out = [];
  for (const x of b.entries.values()) {
    if (x.state !== 'open') continue;
    const r = b.reviews.get(x.review);
    if (!r) continue;
    const cards = b.reviewCards(r);
    if (x.kind === 'drift') {
      const d = driftEntries(r)[x.entry - 1] ?? { question: '' };
      // the reviewer wrote the entry as a question to the owner: when it is his, it is asked in its own five parts
      const nos = cards.map((c) => c.no).join(',');
      const open = cards.filter((c) => !['done', 'delivered', 'dropped'].includes(b.column(c))).map((c) => c.no).join(',');
      const parts = { text: d.question, context: d.context, options: (d.options ?? []).map(splitOption), recommend: d.recommend, because: d.because, held: open || null, named: !!nos, nothing: !nos };
      const settle = (how) => ctx.cmd(`drift ${b.label(r)} ${x.entry} ${how} --note "<why, one line>"`);
      out.push({ kind: 'drift', key: `drift:${x.id}`, ref: r.id, entry: x, cards, line: `${b.label(r)} saw work that went beyond what was asked (${entryLabel(b, x)}): "${cut(d.question, 200)}"`, cmd: `${settle('--criterion <requirement>.<n>|--card <n>')}${OR}when he has said it stays: ${settle('--words "<his exact words>"')}${OR}when it goes against his words or no rule of his settles it: ${askCommand(ctx, parts, ['--scope', nos ? `card:${nos}` : 'once'])}, then ${settle('--asked <Q>')}` });
      continue;
    }
    const j = r.verdict?.flags?.[x.entry - 1];
    out.push({ kind: 'doubt', key: `doubt:${x.id}`, ref: r.id, entry: x, cards, line: `${r.reviewer} doubts in ${b.label(r)} the change to what protects in ${j?.ref ? b.label(j.ref) : '?'} (${entryLabel(b, x)}): "${cut(j?.doubt ?? '', 200)}"`, cmd: ctx.cmd(`doubt ${b.label(r)} ${x.entry} --keep|--card <n> --note "<why, one line>"`) });
  }
  return out;
}

function redMatters(ctx, b) {
  return unfiledReds(b).flatMap((x) => {
    const red = `check ${x.check} is red on ${b.branchOf(x.repo) ?? 'the target'}${x.run.commit ? ` at ${short(x.run.commit)}` : ''} (${runName(x.run)})`;
    const lastGreen = (b.lasts.greens.get(resultKey(x.check)) ?? []).find((r) => b.sameRepo(r.repo, x.repo) && b.isVerdict(r, x.check));
    const matter = (which, names, cmd, line) => ({ kind: 'red', key: `red${which}:${x.check}:${b.repoKey(x.repo)}:${names.join(',')}`, stands: `red${which}:${x.check}:${b.repoKey(x.repo)}:${lastGreen?.id ?? ''}:${names.toSorted().join(',')}`, ref: x.run.id, cards: [], cmd, line: `${red} and ${line}` });
    return [
      ...(x.names.length ? [matter('', x.names, nameCheckCmd(ctx, x.check), unfiledText(x.names, x.check))] : []),
      ...(x.owed.length ? [matter(':owed', x.owed, ctx.cmd(`run ${x.check}`), `no open defect holds ${x.owed.map((n) => resultText(n, x.check)).join(', ')}: its next run on the target files it`)] : []),
    ];
  });
}

// every matter that waits for the lead, each with a key that stays the same for as long as the matter does
export function leadMatters(ctx) {
  const b = ctx.board();
  return [...stuckMatters(ctx, b), ...escalatedMatters(ctx, b), ...stalledMatters(ctx, b), ...thingMatters(ctx, b), ...waitMatters(ctx), ...entryMatters(ctx, b), ...redMatters(ctx, b)];
}
