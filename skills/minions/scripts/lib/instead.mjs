import { unreadWords } from './about.mjs';
import { leadOf } from './watch.mjs';
import { Refusal, cut } from './util.mjs';

// A new wording in the place of a question that waits: whoever asked it files the new one, which takes over every part the new call does not give, and the old one
// ends in the same act.

export const askedAnew = (ctx, q) => {
  const b = ctx.board();
  const now = b.label(b.lastOf(q));
  return new Refusal(`Q${q.no} was asked anew as ${now}, so there is nothing to answer on it`, ctx.cmd(`show ${now}`));
};

const askedByAgent = (q) => !['lead', 'console', 'owner'].includes(q.by);

function refuseOther(ctx, q) {
  const b = ctx.board();
  const agent = ctx.agentHere();
  const refuse = (who) => { throw new Refusal(`only whoever asked Q${q.no} puts a new wording in its place, and it was asked by ${askedByAgent(q) ? q.by : 'the lead'}: this call comes from ${who}; nothing is recorded`, ctx.cmd(`show Q${q.no}`)); };
  if (askedByAgent(q)) {
    if (!agent || ctx.who.by !== q.by) refuse(agent ?? ctx.who.caller);
    return;
  }
  if (agent || !['lead', 'console'].includes(ctx.who.caller)) refuse(agent ?? ctx.who.caller);
  const asked = b.waits.get(q.id)?.asks;
  const here = leadOf(ctx.root)?.title;
  if (asked && here && asked !== here) refuse(here);
}

// F8 makes his words wait for a reader; until then words of his are unread while no lead has taken the answer
export function rewordable(ctx, label) {
  const q = ctx.resolve(label, ['question']);
  const b = ctx.board();
  if (q.to !== 'owner') throw new Refusal(`Q${q.no} is asked to ${q.to === 'lead' ? 'the lead' : 'someone outside'}: only a question to the owner is asked anew; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
  refuseOther(ctx, q);
  if (ctx.args.has('to') && ctx.args.get('to') !== 'owner') throw new Refusal(`a new wording of Q${q.no} goes to the owner, as the old one did; nothing is recorded`, ctx.retry('', { drop: ['to'] }));
  if (q.answer?.rewritten) throw new Refusal(`Q${q.no} was asked anew already, as ${b.label(b.lastOf(q))}; nothing is recorded`, ctx.cmd(`show ${b.label(b.lastOf(q))}`));
  if (q.answer && !unreadWords(q)) throw new Refusal(`Q${q.no} is answered: "${cut(q.answer.text, 80)}", so it takes no new wording; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
  const withdrawn = b.withdrawnOf(q);
  if (withdrawn) throw new Refusal(`Q${q.no} is withdrawn: ${withdrawn.why}, so it waits for nothing and takes no new wording; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
  return q;
}

const oldOption = (q, choice, i) => ({ choice, leads: q.leads[i] ?? null, ...(q.previews[i] ? { preview: q.previews[i] } : {}) });

// the parts the call gives, with those of the old question in place of the ones it does not
export function takenOver(ctx, q, input) {
  const asked = { ...q.asked, ...input.asked };
  const options = input.options.length ? input.options : q.options.map((choice, i) => oldOption(q, choice, i));
  return {
    ...input,
    text: input.text || q.text,
    context: input.context || q.context || undefined,
    options,
    recommend: input.recommend ?? q.recommend ?? undefined,
    because: input.because || q.because || undefined,
    look: input.look.length || ctx.args.has('look') ? input.look : q.look,
    asked: Object.keys(asked).length ? asked : undefined,
  };
}

// What happens meanwhile is one part: the call gives it whole, or the old one stays. A call that only names the option keeps the cards.
export function waitsKept(ctx) {
  const a = ctx.args;
  const cards = !a.has('blocks') && !a.has('nothing-waits');
  return { cards, how: cards && !a.has('meanwhile') };
}

export function meanwhileKept(ctx, q, options) {
  if (q.waits !== 'option') return null;
  const i = options.findIndex((o) => o.choice === q.default);
  if (i >= 0) return i + 1;
  throw new Refusal(`work went on with "${cut(q.default, 80)}" while Q${q.no} was open, and none of your new options is that choice: say what happens meanwhile with --meanwhile <n> and --allowed-by, or give the cards with --blocks; nothing is recorded`, ctx.retry('--meanwhile <n> --allowed-by "<the owner\'s sentence>"'));
}

export function keptActs(q, options) {
  return options.map((o, i) => (q.acts[i] && o.choice === q.options[i] ? q.acts[i] : null));
}

// the entry that ends the old question, written in the same act as the new one, which is the first of the act
export const endOf = (q) => (written) => ({ do: 'answer', question: q.id, rewritten: written[0].id, text: `asked anew as Q${written[0].no}`, back: q.answer ? true : undefined });

export const stillWaiting = (ctx, q) => (now) => {
  const late = now.questions.get(q.id);
  if (late?.answer && !(q.answer && unreadWords(late))) throw new Refusal(`Q${q.no} was answered while this was being written: "${cut(late.answer.text, 80)}"; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
  if (late?.answer?.rewritten) throw new Refusal(`Q${q.no} was asked anew while this was being written; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
};

