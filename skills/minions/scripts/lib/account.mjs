import { changeParts } from './state.mjs';
import { candidatesOf } from './candidates.mjs';
import { cut, plural } from './util.mjs';

export const ANSWERS = ['changed', 'narrowed', 'retired', 'untouched'];
const SHOWN = 20;
const open = (ch) => !ch.applied && !ch.dropped && !ch.inForce;

// the decision model's newest run on a change: every criterion or rule it read as anything but unrelated
export function modelPicks(b, ch) {
  const all = b.siftsOn(ch.id).filter((e) => e.task === 'change' && !e.failed);
  if (!all.length) return [];
  const run = all.at(-1).run;
  const answers = Object.assign({}, ...all.filter((e) => e.run === run).map((e) => e.answers ?? {}));
  return Object.entries(answers).filter(([, a]) => a?.choice && a.choice !== 'unrelated').map(([id, a]) => ({ id, choice: a.choice, p: a.p ?? null }));
}

function pickTarget(b, id) {
  if (id.startsWith('D')) return b.find('decision', Number(id.slice(1)));
  return b.find('card', Number(id.slice(1).split('.')[0]));
}

const PICK = { same: 'says the same', contradicts: 'contradicts it', narrows: 'narrows' };

// what the parts of a change answer by themselves: the requirements and rules it changes, narrows or retires
function partAnswers(b, ch) {
  const out = new Map();
  const set = (id, answer, why) => { if (id && !out.has(id)) out.set(id, { answer, why, from: 'part' }); };
  const parts = ch.travels ? changeParts(ch) : [];
  for (const p of parts) {
    if (p.what === 'edit') set(p.on, p.narrows ? 'narrowed' : 'changed', `a part of C${ch.no} changes its text`);
    if (p.what === 'retire') set(p.on, 'retired', `a part of C${ch.no} retires it`);
    if (p.what === 'rule') {
      const d = b.decisions.get(p.decision);
      for (const old of d?.replaces ?? []) set(old, d.overturns ? 'retired' : 'changed', d.overturns ? `a part of C${ch.no} ends it` : `a part of C${ch.no} replaces it with D${d.no}`);
    }
    if (p.what === 'narrow') set(p.decision, 'narrowed', `a part of C${ch.no} narrows it`);
    if (p.what === 'prune') {
      const x = b.prunings.get(p.pruning);
      if (x?.on && b.cards.get(x.on)?.kind === 'requirement') set(x.on, 'retired', `a part of C${ch.no} prunes it`);
    }
  }
  if (!ch.travels && ch.what === 'rule') {
    const verb = ch.argv?.[0];
    for (const id of ch.rules ?? []) set(id, verb === 'overturn' ? 'retired' : verb === 'narrow' ? 'narrowed' : 'changed', `C${ch.no} ${verb === 'overturn' ? 'ends' : verb === 'narrow' ? 'narrows' : 'replaces'} it`);
  }
  return out;
}

// a change on its way that meets this one is answered by their order: the later is written onto the text the earlier leaves
function orderAnswer(b, ch, x) {
  const onto = (y, z) => changeParts(y).some((p) => p.after === z.id);
  if (onto(ch, x)) return { answer: 'untouched', why: `C${ch.no} is written onto the text C${x.no} leaves, and comes into force after it`, from: 'order' };
  if (onto(x, ch)) return { answer: 'untouched', why: `C${x.no} is written onto the text C${ch.no} leaves, and comes into force after it`, from: 'order' };
  return null;
}

// Every requirement in force, rule of the owner and change on its way a change touches, found by lookups or picked by the decision model,
// and what its account says of each: changed, narrowed, retired, or untouched and why. Nothing is agreed while one stands unanswered.
export function accountOf(b, ch) {
  const k = candidatesOf(b, ch);
  const own = new Set(changeParts(ch).map((p) => p.on).filter(Boolean));
  if (!ch.travels && ch.on) own.add(ch.on);
  const list = new Map();
  const add = (kind, ref, from, extra = {}) => {
    if (!ref || own.has(ref.id)) return;
    const x = list.get(ref.id) ?? { id: ref.id, kind, ref, from: [], picks: [] };
    if (!x.from.includes(from)) x.from.push(from);
    if (extra.pick) x.picks.push(extra.pick);
    list.set(ref.id, x);
  };
  for (const c of k.under) add('requirement', c, 'under');
  for (const x of k.named) add('requirement', x.c, 'named', {});
  for (const x of k.changes) add('change', x, 'changes');
  for (const d of k.rules) add('rule', d, 'rules');
  for (const pick of modelPicks(b, ch)) {
    const ref = pickTarget(b, pick.id);
    if (!ref || (ref.kind === 'requirement' && ref.mark === 'dropped')) continue;
    add(pick.id.startsWith('D') ? 'rule' : 'requirement', ref, 'model', { pick });
  }
  const parts = partAnswers(b, ch);
  const out = [...list.values()].map((x) => {
    const hand = ch.account?.[x.id];
    const answer = parts.get(x.id) ?? (x.kind === 'change' ? orderAnswer(b, ch, x.ref) : null) ?? (hand ? { ...hand, from: 'hand' } : null);
    return { ...x, answer };
  });
  const order = { requirement: 0, rule: 1, change: 2 };
  return out.sort((x, y) => order[x.kind] - order[y.kind] || x.ref.no - y.ref.no);
}

export function unanswered(b, ch) {
  return accountOf(b, ch).filter((x) => !x.answer);
}

export function candidateName(x) {
  return x.kind === 'rule' ? `D${x.ref.no}` : x.kind === 'change' ? `C${x.ref.no}` : `requirement ${x.ref.no}`;
}

function sourceText(x) {
  const parts = [];
  if (x.from.includes('under')) parts.push('under a text that changes');
  if (x.from.includes('named')) parts.push('names the same commands, settings or screens');
  if (x.from.includes('changes')) parts.push('on its way to the same text');
  if (x.from.includes('rules')) parts.push('reaches its cards or branch');
  for (const p of x.picks) {
    const where = p.id.includes('.') ? `criterion ${p.id.split('.')[1]}: ` : '';
    parts.push(`the decision model reads ${where}${PICK[p.choice] ?? p.choice}`);
  }
  return parts.join('; ');
}

function titleOf(x) {
  return x.kind === 'rule' ? cut(x.ref.text.replace(/\s+/g, ' '), 50) : cut(x.kind === 'change' ? x.ref.summary : x.ref.title, 50);
}

export function answerText(a) {
  if (a.from === 'hand') return `${a.answer}${a.why ? `: ${a.why}` : ''} (${a.by}${a.by === 'owner' && a.words ? `, "${a.words}"` : ''})`;
  return `${a.answer}: ${a.why}`;
}

export function accountLines(ctx, b, ch) {
  const all = accountOf(b, ch);
  if (!all.length) return ['its account: no candidate to answer'];
  const left = all.filter((x) => !x.answer);
  const out = [`its account: ${plural(all.length - left.length, 'candidate')} answered, ${left.length ? `${left.length} unanswered` : 'none unanswered'}${left.length && open(ch) ? `: nothing agrees it until each is answered changed, narrowed, retired, or untouched with why` : ''}`];
  for (const x of all.slice(0, SHOWN)) out.push(`  ${candidateName(x)} (${titleOf(x)}): ${x.answer ? answerText(x.answer) : `unanswered · ${sourceText(x)}`}`);
  if (all.length > SHOWN) out.push(`  and ${all.length - SHOWN} more: ${ctx.m} show C${ch.no} --json`);
  if (left.length && open(ch)) out.push(`  answer: ${ctx.cmd(`change account C${ch.no} ${left.slice(0, 3).map((x) => (x.kind === 'requirement' ? x.ref.no : candidateName(x))).join(' ')} --as untouched --why "…"`)}`);
  return out;
}

export function accountJson(b, ch) {
  return accountOf(b, ch).map((x) => ({
    candidate: x.kind === 'requirement' ? x.ref.no : candidateName(x), kind: x.kind, from: x.from, picks: x.picks.map((p) => ({ id: p.id, choice: p.choice })),
    answer: x.answer ? { answer: x.answer.answer, why: x.answer.why ?? null, from: x.answer.from, by: x.answer.by ?? null } : null,
  }));
}
