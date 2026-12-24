import path from 'node:path';
import { cardsHeld, ruleGrounds } from './about.mjs';
import { agreedShown, changeParts } from './state.mjs';
import { itemMark } from './owed.mjs';
import { jargonProblem } from './plain.mjs';
import { LIMITS } from './question-form.mjs';
import { actText } from './optacts.mjs';
import { compareNos } from './ids.mjs';
import { markOf, printOf } from './print.mjs';

// What a person is shown of each thing that waits for him. It is worked out here and nowhere else, from the entry and what its asker wrote, and another
// program counts the print of it: nothing that moves by itself, no time of this machine and no text cut by a rule of this Node may stand in `shown`.

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
// by code points: where a character as a person counts them ends differs between versions of Node
const cutTo = (text, n) => {
  const points = [...oneLine(text)];
  return points.length > n ? `${points.slice(0, n - 1).join('').trimEnd()}…` : points.join('');
};
const sentence = (text) => `${text[0].toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}`;
const and = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] ?? '');

const NUMBERED = /\b(?:requirements?|criteri(?:on|a)|pull requests?)\s+#?\d/i;
const readable = (text) => !!text && !NUMBERED.test(text) && !jargonProblem(text);
const nameOf = (c) => (readable(c.title) ? c.title : c.plain ?? c.title);

const cardMark = (c) => markOf([c.why ?? null, agreedShown(c)]);
const changeMark = (ch) => markOf([ch.what, ch.on ?? null, ch.set ?? null, ch.rules ?? null, ch.argv ?? null, ch.summary ?? null, changeParts(ch).map((p) => [p.what, p.on ?? null, p.set ?? null, p.decision ?? null])]);
const pruningMark = (p) => markOf([p.on ?? null, p.what, p.why, p.until ?? null, p.cuts ?? null, p.outside ?? null]);

const marked = (label, mark) => `${label}@${mark}`;
const cardRef = (c) => marked(c.no, cardMark(c));
const ruleRef = (b, d) => marked(b.label(d), markOf([d.text, b.scopeCardNumbers(d.scope)]));
const batchRef = (b, id) => {
  const commit = b.batches.get(id)?.landed?.commit ?? b.batches.get(id)?.tip;
  return commit ? marked(b.label(id), String(commit).slice(0, 8)) : b.label(id);
};

const isRequirement = (c) => c.kind === 'requirement';
const named = (cards) => {
  const of = (list, one) => (list.length ? `${one}${list.length > 1 ? 's' : ''} ${and(list.map((c) => `${c.no} (${oneLine(c.title)})`))}` : null);
  return and([of(cards.filter((c) => !isRequirement(c)), 'card'), of(cards.filter(isRequirement), 'requirement')].filter(Boolean));
};

const ACT = { park: 'put away', unpark: 'bring back', return: 'return', drop: 'drop', done: 'done', tick: 'tick' };
const DOES = { accept: 'lets into work', agree: 'agrees', drop: 'drops', park: 'puts away', unpark: 'brings back', return: 'sends back to work', done: 'marks as done', tick: 'ticks' };

// the act of an option its asker wrote: exactly what the tool will run, and the tool's sentence for it
function actOf(b, act) {
  if (!act) return { act: null, does: null };
  const cards = b.cardsOf(act.cards);
  switch (act.do) {
    case 'accept': {
      const agrees = cards.length > 0 && cards.every(isRequirement);
      return { act: [agrees ? 'agree' : 'accept', ...cards.map(cardRef)], does: `${DOES[agrees ? 'agree' : 'accept']} ${named(cards)}` };
    }
    case 'park': case 'unpark': case 'return': case 'drop': case 'done': case 'tick': {
      const what = act.tag ? `the tag ${act.tag}` : named(cards);
      const one = act.index != null ? `criterion ${act.index + 1} of ` : '';
      return { act: [ACT[act.do], ...(act.tag ? [`tag:${act.tag}`] : cards.map(cardRef)), ...(one ? [String(act.index + 1)] : [])], does: `${DOES[act.do]} ${one}${what}` };
    }
    case 'after': {
      const after = b.cardsOf(act.after);
      return { act: ['wait for', ...cards.map(cardRef), 'until', ...after.map(cardRef)], does: `makes ${named(cards)} wait until ${named(after)} ${after.length > 1 ? 'are' : 'is'} done` };
    }
    case 'overturn': {
      const d = b.decisions.get(act.rule);
      return { act: ['overturn', d ? ruleRef(b, d) : b.label(act.rule)], does: `ends the rule ${b.label(act.rule)}${d ? ` (${cutTo(d.text, 200)})` : ''}` };
    }
    case 'rule': {
      const scope = b.scopeCardNumbers(act.scope);
      return { act: ['rule', ...scope], does: `makes this choice a rule for ${scopeText(scope)}` };
    }
    case 'fine': return { act: ['fine', batchRef(b, act.ref)], does: actText(b, act) };
    case 'restore': return { act: ['restore', batchRef(b, act.ref)], does: actText(b, act) };
    case 'retire': return { act: ['retire', ...act.probes.map((id) => b.label(id))], does: actText(b, act) };
    default: return { act: null, does: null };
  }
}

const ROLES = { all: 'everybody', lead: 'the lead', worker: 'every worker', reviewer: 'every reviewer' };
const GROUND = { card: 'card', tag: 'the tag', area: 'the area', ref: 'the reference' };

function scopeText(scope) {
  if (scope.includes('once')) return 'nothing beyond this question';
  const roles = scope.filter((s) => ROLES[s]).map((s) => ROLES[s]);
  const grounds = Object.keys(GROUND).flatMap((kind) => {
    const of = scope.filter((s) => s.startsWith(`${kind}:`)).map((s) => s.slice(kind.length + 1));
    if (!of.length) return [];
    if (kind !== 'card') return [`${GROUND[kind]} ${of.join(' or ')}`];
    const nos = of.flatMap((s) => s.split(','));
    return [`${GROUND.card}${nos.length > 1 ? 's' : ''} ${nos.join(', ')}`];
  });
  return [roles.join(' or '), grounds.join(' and ')].filter(Boolean).join(' on ');
}

function reachOf(b, q) {
  const inOrder = (s) => (s.startsWith('card:') ? `card:${b.cardsOf(s.slice(5).split(',')).sort(compareNos).map((c) => c.no).join(',')}` : s);
  const scopes = ruleGrounds(b, q).map((scope) => scope.map(inOrder));
  return { scopes, says: scopes.map(scopeText).join('; ') };
}

const TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', heic: 'image/heic', mp4: 'video/mp4', webm: 'video/webm',
  mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', pdf: 'application/pdf', json: 'application/json', zip: 'application/zip', csv: 'text/csv', html: 'text/html',
  md: 'text/markdown', txt: 'text/plain', log: 'text/plain',
};

export const fileOf = (x) => ({ sha256: x.sha, bytes: x.bytes, type: TYPES[path.posix.extname(x.file).slice(1).toLowerCase()] ?? 'application/octet-stream', name: x.file.slice(x.file.indexOf('/') + 1), says: x.caption, goes_out: false });
const filesOf = (cards) => cards.flatMap((c) => c.exhibits).map(fileOf).slice(-LIMITS.pictures);

const exhibitOf = (b, file) => [...b.cards.values()].flatMap((c) => c.exhibits).findLast((x) => x.file === file);

// every part is there each time, so that the print has one form
const whole = (parts) => ({
  short: null, text: null, context: null, details: null, options: [], reach: null, agree: null, approves: null, steps: null, files: [], links: [],
  weight: 0, stands: null, stands_short: null, meanwhile: null, without: null, permanent: false, by: null, ...parts,
});

const option = (parts) => ({ choice: null, code: null, leads: null, act: null, does: null, recommended: null, preview: null, ...parts });

function questionShown(b, q) {
  const asked = q.asked ?? {};
  return whole({
    short: asked.short ?? cutTo(q.text, LIMITS.short), text: q.text, context: q.context ?? null, details: asked.details ?? null,
    options: q.options.map((choice, i) => option({ choice, leads: q.leads[i] ?? null, ...actOf(b, q.acts?.[i]), recommended: q.recommend === i + 1 ? q.because ?? null : null, preview: q.previews?.[i] ?? null })),
    reach: reachOf(b, q),
    files: q.look.filter((l) => l.exhibit).map((l) => exhibitOf(b, l.exhibit)).filter(Boolean).map(fileOf),
    links: [...q.look.filter((l) => l.url).map((l) => l.url), ...(q.remark?.url ? [q.remark.url] : [])],
    weight: asked.weight ?? 0, stands: asked.stands ?? null, stands_short: asked.stands_short ?? null, meanwhile: asked.meanwhile ?? null,
    without: asked.without ?? null, permanent: asked.permanent ?? false, by: asked.by ?? null,
  });
}

// what follows each answer is told in the words of the answers the owner's list prints (foryou.mjs), in their order
const written = (it, list) => list.map(([code, choice, act, does], i) => option({ code, choice, act, does, leads: sentence(it.say[i].means) }));

function cardWords(c) {
  const name = nameOf(c);
  return { short: cutTo(name, LIMITS.short), text: cutTo(name, LIMITS.text), context: [c.plain, readable(c.why) ? c.why : null].filter(Boolean).join('\n\n') || null };
}

function cardOptions(b, it, c) {
  const ref = cardRef(c);
  const it_ = `“${cutTo(nameOf(c), 160)}”`;
  const drop = ['drop', 'Drop it', ['drop', ref], `drops ${it_}`];
  const away = ['put_away', 'Put it away', ['put away', ref], `puts away ${it_}`];
  if (it.kind === 'look') return written(it, [['looked', 'I have looked', ['looked', ref], `marks ${it_} as looked at`]]);
  if (it.kind === 'task') {
    const mine = it.proposed ? ['take', 'Take it', ['accept', ref], `makes ${it_} your task`] : ['done', 'Done', ['done', ref], `marks ${it_} as done`];
    return written(it, [mine, ['not_mine', 'Not mine', ['drop', ref], `drops ${it_}`]]);
  }
  if (isRequirement(c)) return written(it, [...(it.takeable ? [['approve', 'Approve it', ['agree', ref], `agrees ${it_}`]] : []), away, drop]);
  return written(it, [...(it.takeable ? [['take', 'Take it in', ['accept', ref], `lets ${it_} into work`]] : []), away, drop]);
}

const kindOf = (b, it) => {
  if (it.kind === 'idea' && isRequirement(b.cards.get(it.ref))) return 'requirement';
  return b.prunings.has(it.ref) ? 'pruning' : it.kind;
};

// what only the asker wrote, over what the thing itself says
function withAsked(shown, asked) {
  if (!asked) return shown;
  const { files = [], links = [], leads, steps, ...parts } = asked;
  const seen = new Set();
  const all = [...files.map(({ file, ...f }) => f), ...shown.files].filter((f) => !seen.has(f.sha256) && seen.add(f.sha256));
  return {
    ...shown, ...parts, steps: steps ?? shown.steps, files: all.slice(0, LIMITS.pictures), links: [...new Set([...shown.links, ...links])],
    // what follows is told of his yes to a text or of his Done, whichever place that option has
    options: leads ? shown.options.map((o) => (o.code === 'approve' || o.code === 'done' ? { ...o, leads } : o)) : shown.options,
  };
}

function shownOf(b, it) {
  if (it.kind === 'question') return questionShown(b, b.questions.get(it.ref));
  if (it.kind === 'text') {
    const d = b.duties.get(it.ref);
    const ref = marked(`O${d.no}`, itemMark(d));
    return withAsked(whole({
      ...cardWords(b.cards.get(d.card)), agree: { text: d.text, place: d.place, to: d.to },
      options: written(it, [['approve', 'Approve it', ['agree', ref], 'lets exactly this text go out'], ['drop', 'Drop it', ['drop', ref], 'keeps this text from going out']]),
    }), d.asked);
  }
  const c = b.cards.get(it.ref);
  if (c) {
    const approves = it.kind === 'look' ? null : agreedShown(c);
    return withAsked(whole({ ...cardWords(c), options: cardOptions(b, it, c), files: filesOf([c]), links: it.links ?? [], approves }), it.kind === 'task' ? c.asked : null);
  }
  const words = { short: cutTo(it.gist, LIMITS.short), text: cutTo(it.gist, LIMITS.text), context: it.fixed.join(' ') };
  if (it.kind === 'merge') {
    const cards = b.cardsOf(b.batches.get(it.ref).active);
    return whole({ ...words, options: written(it, [['not_yet', 'Not yet', ['later', it.item], 'puts it off until tomorrow']]), files: filesOf(cards), links: [it.url] });
  }
  const p = b.prunings.get(it.ref);
  const ref = marked(it.item, p ? pruningMark(p) : changeMark(b.changes.get(it.ref)));
  const what = p ? 'the proposal to leave this out' : 'the change';
  return whole({ ...words, options: written(it, [['approve', 'Approve it', ['agree', ref], `agrees ${what}`], ['drop', 'Drop it', ['drop', ref], `drops ${what}`]]) });
}

// when the thing began to wait: what comes back is a new request, so an answer to the old one does not fit it
export function sinceOf(b, it) {
  const later = (...at) => at.filter(Boolean).reduce((x, y) => (y > x ? y : x));
  if (it.kind === 'merge') {
    const x = b.batches.get(it.ref);
    const n = x.reports.at(-1)?.n ?? 0;
    let since = it.since;
    for (const look of [...x.looks].reverse()) {
      if (look.n < n || !look.mergeable || look.gates !== 'green') break;
      since = look.at;
    }
    return since;
  }
  if (it.kind === 'text') return later(b.duties.get(it.ref).edited ?? it.since, b.duties.get(it.ref).anew);
  const c = it.kind === 'idea' || it.kind === 'task' ? b.cards.get(it.ref) : null;
  return c ? later(it.since, c.mark ? null : c.markAt, c.returns.at(-1)?.at, c.accepted ? null : c.demoted?.at, c.anew) : it.since;
}

const untilOf = (b, u) => u.day ?? (u.card ? `card:${b.cards.get(u.card)?.no}` : `tag:${u.tag}`);

function heldBy(b, it) {
  if (it.kind === 'question') return cardsHeld(b, b.questions.get(it.ref));
  if (it.kind === 'merge') return b.cardsOf(b.batches.get(it.ref).active);
  if (it.kind === 'task') return [...b.cards.values()].filter((x) => x.after.includes(it.ref)).sort(compareNos);
  return [];
}

// the title of the lead's thread that asked, kept with what waits; a board that keeps none tells who leads it now
export const asksOf = (b, id, lead) => (b.waits.has(id) ? b.waits.get(id).asks : lead);

// what the block of a thing that waits lies on: a pull request has none of its own, so it lies on the card with the lowest number in its batch
export const bearerOf = (b, it) => (it.kind === 'merge' ? b.cardsOf(b.batches.get(it.ref).active).toSorted(compareNos)[0]?.id : it.ref);

export { cardMark };

export const questionItem = (q) => ({ kind: 'question', item: `Q${q.no}`, ref: q.id, since: q.at });

// one thing that waits for the owner, as another program reads it; `asks` is the title of the lead's thread, which stands outside the print: another title is no other
// thing to answer; `off` is his putting it off, when he did
export function waitOf(b, key, it, asks, off = null) {
  const kind = kindOf(b, it);
  const since = sinceOf(b, it);
  const shown = shownOf(b, it);
  const q = it.kind === 'question' ? b.questions.get(it.ref) : null;
  return {
    item: it.item, kind, since, asks, for: null, instead: q?.rewrites ? b.label(q.rewrites) : null, shown, print: printOf(key, it.item, kind, since, shown),
    now: {
      holds: heldBy(b, it).filter((c) => c.mark !== 'dropped' && !b.isDone(c)).map((c) => ({ card: String(c.no), title: c.title })),
      later: off ? { person: null, until: untilOf(b, off.until) } : null,
    },
  };
}
