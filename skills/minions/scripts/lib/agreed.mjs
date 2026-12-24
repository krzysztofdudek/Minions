import { agreedShown, changeParts, partBase } from './state.mjs';
import { compareNos, parseLabel } from './ids.mjs';
import { markOf } from './print.mjs';
import { leaves, textOf } from './rebase.mjs';

// All that the owner's yes to a change or to a pruning agrees, part by part. What he is shown, its print and the mark his yes names go by this one list, so a part
// that he was not shown is never agreed. Nothing that moves by itself may stand here.
//
//   what     adds, rewords, retires, prunes or brings_back
//   of       requirement, card, tag or rule: what the part is about
//   title    what that is called, null for a rule
//   before   its text as it holds now, and after, as it holds with his yes, each { title, plain, criteria, doc }; null where there is none. A rule has its text in plain
//   says     what of the part stands in no text: the reason, what takes its place, whom a rule reaches and until when, as it holds now and as it would. Of a pruning first what goes, in its own words

const ROLES = { all: 'everybody', lead: 'the lead', worker: 'every worker', reviewer: 'every reviewer' };
const GROUND = { card: 'card', tag: 'the tag', area: 'the area', ref: 'the reference' };

export function scopeText(scope) {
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

export function untilWords(b, until) {
  if (until.startsWith('date:')) return `until ${until.slice(5)}`;
  if (until.startsWith('tag:')) return `until the tag ${until.slice(4)} closes`;
  if (until.startsWith('words:')) return `until "${until.slice(6)}" (only shown: nothing ends it but the owner's words)`;
  return `until card ${b.cards.get(until)?.no ?? '?'} is done`;
}

const part = (parts) => ({ what: null, of: null, title: null, before: null, after: null, says: null, ...parts });
const sentences = (list) => list.filter(Boolean).map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(' ') || null;
const ruleSays = (text) => ({ title: null, plain: text, criteria: [], doc: null });
const kindOf = (card) => (card.kind === 'requirement' ? 'requirement' : 'card');
const quoted = (cards) => cards.map((c) => `“${c.title}”`).join(', ');

function rewords(b, p) {
  const req = b.cards.get(p.on);
  if (!req) return [];
  const from = partBase(req, p) ?? textOf(req);
  return [part({ what: 'rewords', of: 'requirement', title: req.title, before: agreedShown(from), after: agreedShown(leaves(from, p.set)) })];
}

function retires(b, p) {
  const req = b.cards.get(p.on);
  if (!req) return [];
  const into = b.cardsOf(p.into);
  const moved = Object.entries(p.place ?? {}).map(([id, to]) => [b.cards.get(id), b.cards.get(to)]).filter(([card, to]) => card && to).sort(([x], [y]) => compareNos(x, y));
  return [part({ what: 'retires', of: 'requirement', title: req.title, before: agreedShown(req), says: sentences([into.length ? `In its place: ${quoted(into)}` : 'Nothing takes its place', ...moved.map(([card, to]) => `The work “${card.title}” goes on under “${to.title}”`)]) })];
}

const held = ({ scope, until, boundary, accepts }) => [
  scope ? `It holds for ${scopeText(scope)}` : null, until ? `It holds ${until}` : null, boundary ? 'No other rule holds against it' : null, accepts ? `It lets in by itself what is ${accepts}` : null,
];

const standing = (b, d) => ({ scope: b.scopeCardNumbers(d.scope), until: d.until ? untilWords(b, d.until) : null, boundary: !!d.boundary, accepts: d.accepts ?? null });
const reach = ({ scope, until, boundary }) => `for ${scopeText(scope)}${until ? `, ${until},` : ''}${boundary ? ' and above every other rule' : ''}`.replace(/,$/, '');
const sameReach = (x, y) => reach(x) === reach(y);

// whom a rule reaches, until when and whether it stands above the others, as it holds now and as it would: nothing of it stands in the texts before and after
function turns(b, olds, now) {
  const were = olds.map((d) => ({ d, ...standing(b, d) }));
  const one = were.every((x) => sameReach(x, were[0]));
  const before = one ? [`Until now it held ${reach(were[0])}`] : were.map((x) => `Until now “${x.d.text}” held ${reach(x)}`);
  const letIn = were.filter((x) => x.accepts && x.accepts !== now?.accepts).map((x) => `Until now it let in by itself what is ${x.accepts}`);
  if (!now) return sentences([...before, ...letIn]);
  if (one && sameReach(were[0], now)) return sentences([...held(now), ...letIn]);
  const ends = !now.until && were.some((x) => x.until) ? ', with no end' : '';
  const falls = !now.boundary && were.some((x) => x.boundary) ? `${ends ? ' and' : ','} no longer above the other rules` : '';
  const after = `rom now on ${reach(now)}${ends}${falls}`;
  return sentences([...(one ? [`${before[0]}; f${after}`] : [...before, `F${after}`]), now.accepts ? `It lets in by itself what is ${now.accepts}` : null, ...letIn]);
}

function rule(b, olds, text, more) {
  const before = olds.length ? ruleSays(olds.map((d) => d.text).join('\n\n')) : null;
  const what = text === null ? 'retires' : before ? 'rewords' : 'adds';
  return [part({ what, of: 'rule', before, after: text === null ? null : ruleSays(text), says: before ? turns(b, olds, text === null ? null : more) : sentences(held(more)) })];
}

function rulePart(b, p) {
  const d = b.decisions.get(p.decision);
  if (!d) return [];
  const olds = d.replaces.map((id) => b.decisions.get(id)).filter(Boolean);
  return rule(b, olds, b.endsWithNothing(d) ? null : d.text, standing(b, d));
}

// `--until` as it was typed, kept as a rule keeps it
function untilTyped(b, typed) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(typed)) return `date:${typed}`;
  const label = parseLabel(typed);
  return (label?.kind === 'card' ? b.findLabel(label)?.id : null) ?? `tag:${typed}`;
}

// a change of a rule above keeps the command it was proposed with, which is made again when it is applied
function ruleAbove(b, ch) {
  const olds = ch.rules.map((id) => b.decisions.get(id)).filter(Boolean);
  const [verb, ...rest] = ch.argv ?? [];
  const flag = (name) => rest.find((x) => x.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
  const said = rest.filter((x) => !/^--[a-z-]+(=|$)/.test(x));
  const text = (verb === 'overturn' ? said.slice(1) : said).join(' ').trim() || null;
  const [old] = olds;
  const kept = olds.length === 1 && old.until ? untilWords(b, old.until) : null;
  return rule(b, olds, text, {
    scope: b.scopeCardNumbers(verb === 'overturn' ? old?.scope : ch.scope), until: flag('until') ? untilWords(b, untilTyped(b, flag('until'))) : kept,
    boundary: verb === 'overturn' ? !!old?.boundary : rest.includes('--boundary'), accepts: verb === 'overturn' ? null : flag('accepts') ?? (olds.length === 1 ? old.accepts : null),
  });
}

// a pruned branch takes every agreed requirement under it out as well; a pruned situation leaves the text as it is
function prunes(b, p, what = 'prunes') {
  const cuts = p.cuts?.length > 1 ? p.cuts : [{ what: p.what, why: p.why }];
  const back = what === 'brings_back';
  const says = sentences([
    ...cuts.flatMap((c) => [c.what, !back && c.why ? `The reason: ${c.why}` : null]),
    p.outside?.length ? `By name: ${p.outside.join(', ')}` : null, !back && p.until ? `It is left out ${untilWords(b, p.until)}` : null,
  ]);
  const texts = (card) => {
    const text = agreedShown(card);
    return { before: p.branch && back ? null : text, after: p.branch && !back ? null : text };
  };
  const on = b.cards.get(p.on);
  const top = on ? part({ what, of: kindOf(on), title: on.title, ...texts(on), says }) : part({ what, of: 'tag', title: p.on.replace(/^tag:/, ''), says });
  const under = p.branch ? [...b.cards.values()].filter((c) => c.kind === 'requirement' && c.accepted && c.mark !== 'dropped' && c.id !== p.on && b.reachesCard(p, c)).sort(compareNos) : [];
  return [top, ...under.map((c) => part({ what, of: 'requirement', title: c.title, ...texts(c) }))];
}

const PARTS = {
  new: (b, p) => b.cardsOf([p.on]).map((req) => part({ what: 'adds', of: 'requirement', title: req.title, after: agreedShown(req) })),
  edit: rewords,
  retire: retires,
  rule: rulePart,
  prune: (b, p) => [b.prunings.get(p.pruning)].filter(Boolean).flatMap((x) => prunes(b, x)),
};
const ABOVE = {
  edit: rewords,
  rule: ruleAbove,
  lift: (b, ch) => [b.prunings.get(ch.on)].filter(Boolean).flatMap((x) => prunes(b, x, 'brings_back')),
};

export const changeApproves = (b, ch) => ({ parts: ch.travels ? changeParts(ch).flatMap((p) => PARTS[p.what]?.(b, p) ?? []) : ABOVE[ch.what]?.(b, ch) ?? [] });
export const pruningApproves = (b, p) => ({ parts: prunes(b, p) });

// the most a page shows of one yes; a larger thing the lead goes through with him in the chat
const PAGE_PARTS = 60;
const PAGE_CHARACTERS = 150_000;

const lengthOf = (text) => (text ? [text.title, text.plain, ...text.criteria.map((c) => c.text), text.doc].reduce((n, s) => n + (s?.length ?? 0), 0) : 0);

export const tooLargeForPage = ({ parts }) => parts.length > PAGE_PARTS || parts.reduce((n, p) => n + lengthOf(p.before) + lengthOf(p.after), 0) > PAGE_CHARACTERS;

const SAYS = { prunes: 'What is left out: ', brings_back: 'What comes back: ' };
const DOES = { adds: 'It adds', rewords: 'It rewords', retires: 'It retires', prunes: 'It leaves out of the product', brings_back: 'It brings back' };
const textLines = (text) => [...(text.title === null ? [] : [text.title]), ...String(text.plain ?? '').split('\n').filter(Boolean), ...text.criteria.map((c) => `done when: ${c.text}`), ...(text.doc ? ['its document:', ...String(text.doc).split('\n')] : [])].map((l) => `  ${l}`);

// the same parts as the list in the chat prints them, each text whole
export const approvesLines = ({ parts }) => parts.flatMap((p) => {
  const stays = p.before && p.after && markOf(p.before) === markOf(p.after);
  return [
    `${DOES[p.what]}${p.what === 'prunes' && stays ? ', from' : ''} the ${p.of}${p.title === null ? '' : ` “${p.title}”`}:`,
    ...(p.before ? [stays ? ' its text stays as it is:' : ' it reads now:', ...textLines(p.before)] : []),
    ...(p.after && !stays ? [p.before ? ' it would read:' : ' it reads:', ...textLines(p.after)] : []),
    ...(p.says ? [` ${SAYS[p.what] ?? ''}${p.says}`] : []),
  ];
});

export const changeMark = (b, ch) => markOf([ch.what, ch.summary, changeApproves(b, ch)]);
export const pruningMark = (b, p) => markOf(['prune', pruningApproves(b, p)]);

// the change that brings this requirement, while it waits for his yes: his yes to the requirement agrees all of that change
export function changeBringing(b, card) {
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (ch?.what === 'new' && ch.on === card.id && !ch.dropped && !ch.inForce) return ch;
  }
  return null;
}
