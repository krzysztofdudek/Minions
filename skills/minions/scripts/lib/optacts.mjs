import { Ctx } from './context.mjs';
import { parseArgs } from './args.mjs';
import { parseCards, splitTokens } from './input.mjs';
import { tagArg } from './tags.mjs';
import { parseLabel } from './ids.mjs';
import { Refusal } from './util.mjs';
import * as B from './cmd-board.mjs';
import { hasSeries, gone, actInPlace, cardLine, lineOf } from './inplace.mjs';
import { openRepairs } from './state.mjs';

const NAMES = [
  ['put away', 'park'], ['bring back', 'unpark'], ['engine on', 'engine'],
  ['accept', 'accept'], ['tick', 'tick'], ['return', 'return'], ['drop', 'drop'],
  ['fine', 'fine'], ['restore', 'restore'], ['retire', 'retire'], ['overturn', 'overturn'], ['done', 'done'], ['rule', 'rule'],
  ['wait for', 'after'],
];
const SPOKEN = Object.fromEntries(NAMES.map(([n, d]) => [d, n]));

export const ACTS_HOW = 'accept <cards>, tick <card> [<criterion>] or tick <tag>, return <card>, put away <cards or tag:<tag>>, bring back <cards or tag:<tag>>, drop <cards>, fine <batch or probe>, restore <batch or probe>, retire <probes>, overturn <decision>, rule <lead, all, worker, reviewer, area:<a> or tag:<t>> (the option\'s choice is recorded as a rule for them), wait for <card> (the cards the question holds wait until that card is done), engine on, or done <card of the owner\'s own task>';

const nos = (b, ids) => ids.map((id) => b.cards.get(id)?.no).filter((n) => n != null);
const cardsOf = (b, ids) => ids.map((id) => b.cards.get(id)).filter(Boolean);
const CARDS_NAMED = 3;
const cardsWord = (cards, line = cardLine) => {
  const named = cards.slice(0, CARDS_NAMED).map((c) => line(c));
  const rest = cards.length - named.length;
  const said = rest > 0 ? [...named, `${rest} more ${rest === 1 ? 'card' : 'cards'}`] : named;
  return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : said.join('');
};
const checksWord = (b, ids) => {
  const cards = [...new Set(ids.map((id) => b.probes.get(id)?.card))].map((id) => b.cards.get(id)).filter(Boolean);
  return `${ids.length === 1 ? 'the check' : 'the checks'}${cards.length ? ` on ${cardsWord(cards)}` : ''}`;
};
const probesWord = (b, act) => {
  const open = act.probes.filter((id) => !b.probes.get(id)?.retired);
  return checksWord(b, open.length ? open : act.probes);
};
const changeWord = (b, id) => {
  if (b.probes.has(id)) return `the change in ${checksWord(b, [id])}`;
  const cards = cardsOf(b, b.batches.get(id)?.cards ?? []);
  return cards.length ? `the change to ${cardsWord(cards)}` : 'the change';
};
// a restore card's title must differ from the title of another open card, or the duplicate check refuses the second pick: it names the check by its card's words, never by a fixed label or a label, and counts checks or changes that would read alike
const titleLine = (c) => (c.plain ? cardLine(c) : lineOf(c.title, 'a card with no title'));
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const ordinal = (n) => ORDINALS[n - 1] ?? `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
const counted = (alike, id) => {
  if (alike.length < 2) return '';
  return `${ordinal([...alike].sort((x, y) => x.no - y.no).findIndex((e) => e.id === id) + 1)} `;
};
const checkTitle = (b, id) => {
  const card = b.cards.get(b.probes.get(id)?.card);
  if (!card) return 'the check';
  const alike = [...b.probes.values()].filter((p) => p.card === card.id);
  return `the ${counted(alike, id)}check on ${titleLine(card)}`;
};
const changeWords = (b, batch) => {
  const cards = cardsOf(b, batch?.cards ?? []);
  return cards.length ? cardsWord(cards, titleLine) : null;
};
const changeTitle = (b, id) => {
  const words = changeWords(b, b.batches.get(id));
  if (!words) return 'the change';
  const alike = [...b.batches.values()].filter((x) => changeWords(b, x) === words);
  return `the ${counted(alike, id)}change to ${words}`;
};
const decisionWord = (b, id) => {
  const d = b.decisions.get(id);
  return d ? `the decision ${lineOf(d.text, 'with no text')}` : 'the decision';
};

function refuse(ctx, n, problem) {
  return new Refusal(`the act of option ${n} does not stand: ${problem}; an option may name one act: ${ACTS_HOW}; nothing is recorded`, ctx.retry());
}

function seriesOf(ctx, token) {
  const m = String(token).match(/^#?tag:(.+)$/i);
  if (!m) return null;
  const tag = tagArg(ctx, m[1]);
  return hasSeries(ctx.board(), tag) ? tag : null;
}

function parseOne(ctx, n, name, rest, choice, held) {
  const b = ctx.board();
  const tokens = splitTokens(rest ? [rest] : []);
  const cards = (what = 'cards') => parseCards(ctx, tokens, { what }).map((c) => c.id);
  const one = () => {
    const ids = cards('card');
    if (ids.length !== 1) throw new Refusal(`it names ${ids.length} cards: give one`);
    return ids[0];
  };
  switch (name) {
    case 'accept':
    case 'drop':
      return { do: name, cards: cards() };
    case 'return':
      return { do: name, cards: [one()] };
    case 'done': {
      const id = one();
      if (b.cards.get(id).for !== 'owner') throw new Refusal(`card ${b.cards.get(id).no} is not the owner's own task: done names his own task`);
      return { do: name, cards: [id] };
    }
    case 'park':
    case 'unpark': {
      const tag = tokens.length === 1 ? seriesOf(ctx, tokens[0]) : null;
      return tag ? { do: name, tag } : { do: name, cards: cards() };
    }
    case 'tick': {
      if (!tokens.length || tokens.length > 2) throw new Refusal('it names a card, with the number of a criterion or without, or a tag');
      const p = parseLabel(tokens[0].replace(/^#/, ''));
      if (p && p.kind === 'card' && (!p.alias || b.find('card', p.no))) {
        const card = parseCards(ctx, [tokens[0]], { what: 'card' })[0];
        if (card.kind === 'requirement' && !card.criteria.some((c) => c.by === 'owner')) throw new Refusal(`requirement ${card.no} has no [owner] criterion, which is all a tick meets`);
        if (tokens[1] == null) return { do: name, cards: [card.id] };
        const i = Number(tokens[1]) - 1;
        if (!Number.isInteger(i) || !card.criteria[i]) throw new Refusal(`card ${card.no} has no criterion ${tokens[1]}`);
        if (card.criteria[i].by !== 'owner') throw new Refusal(`criterion ${tokens[1]} of card ${card.no} is not an [owner] criterion`);
        return { do: name, cards: [card.id], index: i };
      }
      if (tokens.length > 1) throw new Refusal('a tag is ticked whole: give no criterion');
      const tag = tagArg(ctx, tokens[0].replace(/^#?tag:/i, ''));
      if (!b.series.has(tag)) throw new Refusal(`there is no card or tag ${tokens[0]}`);
      return { do: name, tag };
    }
    case 'fine':
    case 'restore': {
      if (tokens.length !== 1) throw new Refusal('it names one batch or probe');
      const ent = ctx.resolve(tokens[0], ['batch', 'probe']);
      return { do: name, ref: ent.id };
    }
    case 'overturn': {
      if (tokens.length !== 1) throw new Refusal('it names one decision');
      const d = ctx.resolve(tokens[0], ['decision']);
      return { do: name, rule: d.id };
    }
    case 'rule': {
      if (tokens.some((t) => /^card:/i.test(t))) throw new Refusal('a rule names whom it reaches, an area or a tag, not a card');
      const scope = B.parseScopes(ctx, tokens);
      if (!scope.some((s) => s !== 'once')) throw new Refusal('a rule needs whom it reaches: lead, all, worker or reviewer, with an area or a tag if it is narrower; once reaches nobody');
      return { do: name, scope, text: choice };
    }
    case 'retire': {
      if (!tokens.length) throw new Refusal('it names one or more probes');
      return { do: name, probes: [...new Set(tokens.map((t) => ctx.resolve(t, ['probe']).id))] };
    }
    case 'engine':
      if (tokens.length) throw new Refusal('engine on names nothing more');
      return { do: name };
    case 'after': {
      if (!held.length) throw new Refusal('wait for makes the cards the question holds wait, and it holds none: give the question --blocks <cards>');
      const after = cards();
      const self = held.find((id) => after.includes(id));
      if (self) throw new Refusal(`card ${b.cards.get(self).no} cannot wait for itself`);
      return { do: name, cards: [...held], after };
    }
    default:
      throw new Refusal(`${name} is not an act`);
  }
}

// held: the cards the question holds, which a wait for another card is about
export function parseActs(ctx, specs, count, choices = [], held = []) {
  const acts = Array.from({ length: count }, () => null);
  for (const raw of specs) {
    const s = String(raw ?? '').trim();
    const m = s.match(/^(\d+)\s*[:.)]?\s+(.+)$/);
    if (!m) throw new Refusal(`--act "${s}" does not name its option: write --act "<option number> <act> <what it acts on>", such as --act "1 accept 12 13"; nothing is recorded`, ctx.retry());
    const n = Number(m[1]);
    if (n < 1 || n > count) throw new Refusal(`--act "${s}" names option ${n}, and there ${count === 1 ? 'is one option' : `are ${count} options`}; nothing is recorded`, ctx.retry());
    if (acts[n - 1]) throw refuse(ctx, n, 'it is given twice: an option carries one act');
    const body = m[2].trim();
    const hit = NAMES.find(([name]) => body.toLowerCase() === name || body.toLowerCase().startsWith(`${name} `));
    if (!hit) throw refuse(ctx, n, `"${body.split(/\s+/)[0]}" is not one of the acts`);
    try {
      acts[n - 1] = parseOne(ctx, n, hit[1], body.slice(hit[0].length).trim(), choices[n - 1], held);
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      throw refuse(ctx, n, e.message);
    }
  }
  return acts;
}

export function actSpec(b, act) {
  const what = act.after ? nos(b, act.after).join(' ') : act.cards ? nos(b, act.cards).join(' ') : act.tag ? `tag:${act.tag}` : act.ref ? b.label(act.ref) : act.rule ? b.label(act.rule) : act.probes ? act.probes.map((id) => b.label(id)).join(' ') : act.scope ? act.scope.join(' ') : '';
  return [SPOKEN[act.do], what, act.index != null ? String(act.index + 1) : ''].filter(Boolean).join(' ');
}

function phrase(b, act, form) {
  const c = act.cards ? cardsWord(cardsOf(b, act.cards)) : null;
  const v = (now, going, past) => ({ now, going, past })[form];
  switch (act.do) {
    case 'accept': return `${v('accepts', 'accepting', 'accepted')} ${c}`;
    case 'tick': return `${v('ticks', 'ticking', 'ticked')} ${act.tag ? `the tag ${act.tag}` : act.index != null ? `criterion ${act.index + 1} of ${c}` : c}`;
    case 'return': return `${v('sends', 'sending', 'sent')} ${c} back to Ready`;
    case 'park': return `${v('puts', 'putting', 'put')} away ${act.tag ? `the tag ${act.tag}` : c}`;
    case 'unpark': return `${v('brings', 'bringing', 'brought')} back ${act.tag ? `the tag ${act.tag}` : c}`;
    case 'drop': return `${v('drops', 'dropping', 'dropped')} ${c}`;
    case 'fine': return `${v('marks', 'marking', 'marked')} ${changeWord(b, act.ref)} as fine`;
    case 'restore': return `${v('files', 'filing', 'filed')} the card that restores what ${changeWord(b, act.ref)} removed from what protects`;
    case 'overturn': return `${v('overturns', 'overturning', 'overturned')} ${decisionWord(b, act.rule)}`;
    case 'engine': return `${v('turns', 'turning', 'turned')} the engine on`;
    case 'done': return `${v('marks', 'marking', 'marked')} ${c}, your own task, done`;
    case 'retire': return `${v('retires', 'retiring', 'retired')} ${probesWord(b, act)}`;
    case 'rule': return `${v('records', 'recording', 'recorded')} a rule for ${act.scope.join(' ')}`;
    case 'after': return `${v('makes', 'making', 'made')} ${c} wait for ${cardsWord(cardsOf(b, act.after))} to be done`;
    default: return act.do;
  }
}

export function actText(b, act) {
  return phrase(b, act, 'now');
}

export function actDoing(b, act) {
  return phrase(b, act, 'going');
}

export function actDone(b, act) {
  return phrase(b, act, 'past');
}

export function actWeight(b, act) {
  if (!act) return null;
  if (act.do === 'engine') return 'the engine';
  if (act.tag) return `the whole tag ${act.tag}`;
  if ((act.cards?.length ?? 0) > 1) return cardsWord(cardsOf(b, act.cards));
  if (act.do === 'overturn') {
    const holds = b.heldIfEnded(act.rule).length;
    if (holds) return `${holds === 1 ? 'one batch' : `${holds} batches`} built under ${decisionWord(b, act.rule)}`;
  }
  return null;
}

export function actJson(b, act) {
  if (!act) return null;
  return {
    do: act.do, act: SPOKEN[act.do], spec: actSpec(b, act), text: actText(b, act), past: actDone(b, act), weighty: actWeight(b, act),
    cards: act.cards ? nos(b, act.cards) : null, tag: act.tag ?? null, index: act.index ?? null,
    ref: act.ref ? b.label(act.ref) : null, rule: act.rule ? b.label(act.rule) : null,
    ...(act.probes ? { probes: act.probes.map((id) => b.label(id)) } : {}),
    holds: act.do === 'overturn' ? b.heldIfEnded(act.rule).length : null,
  };
}

function already(b, act) {
  const cards = (act.cards ?? []).map((id) => b.cards.get(id));
  const name = cardsWord(cards);
  const all = (f) => cards.length && cards.every(f);
  if (act.do === 'accept' && all((c) => c.accepted)) return `${name} ${cards.length > 1 ? 'are' : 'is'} accepted already`;
  if (act.do === 'drop' && all((c) => c.mark === 'dropped')) return `${name} ${cards.length > 1 ? 'are' : 'is'} dropped already`;
  if (act.do === 'park' && !act.tag && all((c) => c.mark === 'deferred')) return `${name} ${cards.length > 1 ? 'are' : 'is'} put away already`;
  if (act.do === 'done' && all((c) => !!c.done)) return `${name} is done already`;
  if (act.do === 'retire' && act.probes.every((id) => b.probes.get(id)?.retired)) return `${probesWord(b, act)} ${act.probes.length > 1 ? 'are' : 'is'} retired already`;
  if (act.do === 'engine' && b.engine?.on) return 'the engine is on already';
  if (act.do === 'after' && all((c) => act.after.every((id) => c.after.includes(id)))) return `${name} ${cards.length > 1 ? 'wait' : 'waits'} for ${cardsWord(cardsOf(b, act.after))} already`;
  return null;
}

export function alreadyHeld(b, act) {
  return gone(b, act) ? null : already(b, act);
}

function restoreArgs(b, ref, w) {
  const label = b.label(ref);
  const ent = b.entity(ref);
  const doubt = b.flagDoubts(ref).pop();
  const items = doubt?.review.verdict.flags[doubt.entry.entry - 1]?.items ?? [];
  const probe = ent?.kind_ === 'probe';
  const changed = probe && !ent.retired && openRepairs(ent).length > 0;
  const title = changed ? `Put back the recorded text of ${checkTitle(b, ref)}` : probe ? `Bring back ${checkTitle(b, ref)}` : `Restore the checks that ${changeTitle(b, ref)} removed`;
  return [
    title,
    '--c', changed ? `[see] resolved: the probe ${label} has the text it was recorded with again` : probe ? `[see] resolved: the probe ${label} guards its card again` : `[see] resolved: what ${label} removed from what protects is back`,
    '--plain', changed ? 'A check that guards finished work was changed in place. You asked for its recorded text back.' : probe ? 'A check that guarded finished work was taken out. You asked for it back.' : 'Some checks that protect your work were removed along with other work. You asked for them back.',
    '--why', `The owner answered the doubt on ${label} with the option that restores it${items.length ? `: ${items.join('; ')}` : ''}`,
    '--kind', 'defect',
    ...w,
  ];
}

function argvOf(b, act, words, via) {
  const w = ['--words', words, ...(via ? ['--by', via] : [])];
  const c = (act.cards ?? []).map((id) => String(b.cards.get(id).no));
  switch (act.do) {
    case 'accept': return ['accept', 'cmdAccept', [...c, ...w]];
    case 'tick': return ['tick', 'cmdTick', [act.tag ?? c[0], ...(act.index != null ? [String(act.index + 1)] : []), ...w]];
    case 'return': return ['return', 'cmdReturn', [c[0], ...w]];
    case 'drop': return ['drop', (B, x) => B.cmdMark(x, 'dropped'), [...c, '--why', words, ...w]];
    case 'park': return act.tag ? ['tag', 'cmdTag', [act.tag, '--park', '--why', words, ...w]] : ['defer', (B, x) => B.cmdMark(x, 'deferred'), [...c, '--why', words, ...w]];
    case 'unpark': return act.tag ? ['tag', 'cmdTag', [act.tag, '--unpark', ...w]] : ['reopen', (B, x) => B.cmdMark(x, 'open'), [...c, '--why', words, ...w]];
    case 'fine': return ['fine', 'cmdFine', [b.label(act.ref), ...w]];
    case 'restore': return ['add', 'addCards', restoreArgs(b, act.ref, w)];
    case 'overturn': return ['overturn', 'cmdOverturn', [b.label(act.rule), ...w]];
    case 'engine': return ['engine', 'cmdEngine', ['on', ...w]];
    case 'done': return ['done', 'cmdDone', [c[0], '--note', words, ...w]];
    case 'rule': return ['decide', 'cmdDecide', [act.text, ...act.scope.flatMap((s) => ['--scope', s]), ...w]];
    default: throw new Refusal(`${act.do} is not an act`);
  }
}

// a card keeps the waits it has: the edit names them all
function waitArgvs(b, act, words, via) {
  const w = ['--words', words, ...(via ? ['--by', via] : [])];
  return act.cards.map((id) => b.cards.get(id)).filter((c) => !act.after.every((x) => c.after.includes(x))).map((c) => {
    const after = [...new Set([...c.after, ...act.after])].map((x) => String(b.cards.get(x)?.no)).filter((x) => x !== 'undefined');
    return ['edit', 'cmdEdit', [String(c.no), '--after', after.join(','), ...w]];
  });
}

function argvsOf(b, act, words, via) {
  if (act.do === 'after') return waitArgvs(b, act, words, via);
  if (act.do !== 'retire') return [argvOf(b, act, words, via)];
  const w = ['--words', words, '--why', words, ...(via ? ['--by', via] : [])];
  return act.probes.filter((id) => !b.probes.get(id)?.retired).map((id) => ['probe', (B, x) => B.cmdProbe(x), ['retire', b.label(id), ...w]]);
}

export function runOptionAct(ctx, act, words) {
  const b = ctx.board();
  const why = gone(b, act) ?? already(b, act);
  if (why) throw new Refusal(why);
  const via = ctx.who.via && ctx.who.via !== 'lead' ? ctx.who.via : null;
  const lines = [];
  for (const [command, fn, argv] of argvsOf(b, act, words, via)) {
    const sub = new Ctx({ args: parseArgs(argv, new Set(['park', 'unpark'])), cwd: ctx.cwd, env: ctx.env, stdin: () => '', command });
    sub.root = ctx.root;
    if (typeof fn === 'function') fn(B, sub);
    else B[fn](sub);
    lines.push(...sub.lines.filter((l) => !l.startsWith('read as:')));
  }
  ctx.invalidate();
  return lines;
}
