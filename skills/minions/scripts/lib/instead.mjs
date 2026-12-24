import { momentOfWords, newestWording, unreadWords } from './about.mjs';
import { leadOf } from './watch.mjs';
import { Refusal, cut } from './util.mjs';

// A new wording in the place of a question that waits: whoever asked it files the new one, which takes over every part the new call does not give, and the old one
// ends in the same act.

export const askedAnew = (ctx, q) => {
  const now = newestWording(ctx.board(), q);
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

// Words of his that wait for a reader are read as a question back by asking anew, and whoever does it names them by their moment, as every reading does.
export function rewordable(ctx, label) {
  const q = ctx.resolve(label, ['question']);
  const b = ctx.board();
  if (q.to !== 'owner') throw new Refusal(`Q${q.no} is asked to ${q.to === 'lead' ? 'the lead' : 'someone outside'}: only a question to the owner is asked anew; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
  refuseOther(ctx, q);
  if (ctx.args.has('to') && ctx.args.get('to') !== 'owner') throw new Refusal(`a new wording of Q${q.no} goes to the owner, as the old one did; nothing is recorded`, ctx.retry('', { drop: ['to'] }));
  if (q.answer?.rewritten) throw askedAnew(ctx, q);
  if (q.answer) throw new Refusal(`Q${q.no} is answered: "${cut(q.answer.text, 80)}", so it takes no new wording; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
  const withdrawn = b.withdrawnOf(q);
  if (withdrawn) throw new Refusal(`Q${q.no} is withdrawn: ${withdrawn.why}, so it waits for nothing and takes no new wording; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
  const words = unreadWords(b, q);
  const at = ctx.args.get('at');
  if (!words && at != null) throw new Refusal(`--at names the moment of words of his that no lead has read, and Q${q.no} has none; nothing is recorded`, ctx.retry('', { drop: ['at'] }));
  if (words && at !== momentOfWords(words)) throw new Refusal(`Q${q.no} has an answer in his own words, given at ${momentOfWords(words)}, that no lead has read: "${words.words}"; a new wording answers what he asks back in them, and names them by that moment; nothing is recorded`, ctx.retry(`--at ${momentOfWords(words)}`, { drop: ['at'] }));
  return q;
}

// what an option holds beside its words goes with it by those words, wherever it stands among the new ones
const oldAt = (q, choice) => q.options.indexOf(choice);

function keptOptions(q, given) {
  if (!given.length) return q.options.map((choice, i) => ({ choice, leads: q.leads[i] ?? null, ...(q.previews[i] ? { preview: q.previews[i] } : {}) }));
  return given.map((o) => (!o.preview && q.previews[oldAt(q, o.choice)] ? { ...o, preview: q.previews[oldAt(q, o.choice)] } : o));
}

// The advised option and the reason for it are one advice. It stays with the option of those words, and advice for another option or for one that is
// gone is given whole anew.
function keptAdvice(ctx, q, input, options) {
  const i = q.recommend ? options.findIndex((o) => o.choice === q.options[q.recommend - 1]) : -1;
  const old = i < 0 ? null : i + 1;
  const given = input.recommend != null && input.recommend !== '';
  const recommend = given ? input.recommend : old ?? undefined;
  const stays = old != null && Number(recommend) === old;
  if (q.recommend && !stays && !(given && input.because)) throw new Refusal(`Q${q.no} advised "${cut(q.options[q.recommend - 1] ?? '', 80)}", and the advice of the new wording is not for that option: say --recommend and --because anew; nothing is recorded`, ctx.retry('--recommend <n> --because "<why>"', { drop: ['recommend', 'because'] }));
  return { recommend, because: input.because || (stays ? q.because ?? undefined : undefined) };
}

// the parts the call gives, with those of the old question in place of the ones it does not
export function takenOver(ctx, q, input) {
  const asked = { ...q.asked, ...input.asked };
  const options = keptOptions(q, input.options);
  return {
    ...input,
    ...keptAdvice(ctx, q, input, options),
    text: input.text || q.text,
    context: input.context || q.context || undefined,
    options,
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
  return options.map((o) => q.acts[oldAt(q, o.choice)] ?? null);
}

// the entry that ends the old question, written in the same act as the new one, which is the first of the act; words: his own that the new one answers
export const endOf = (q, words) => (written) => ({ do: 'answer', question: q.id, rewritten: written[0].id, text: `asked anew as Q${written[0].no}`, of: words?.id });

// an answered question that nobody has to be told of has left the board, so what has gone says how it ended
const lateOf = (now, q) => now.questions.get(q.id) ?? now.past?.withGone(`Q${q.no}`)?.questions.get(q.id);

// his own words that came, or that another lead read, since this command looked
const otherWords = (now, q, words) => (unreadWords(now, q)?.id ?? null) !== (words?.id ?? null);

export const stillWaiting = (ctx, q, words) => (now) => {
  const late = lateOf(now, q);
  const refuse = (why) => { throw new Refusal(`Q${q.no} ${why}; nothing is recorded`, ctx.cmd(`show Q${q.no}`)); };
  if (!late) refuse('left the list while this was being written');
  if (late.answer?.rewritten) refuse('was asked anew while this was being written');
  if (late.answer) refuse(`was answered while this was being written: "${cut(late.answer.text, 80)}"`);
  if (late.withdrawn || now.withdrawnOf(late)) refuse('was withdrawn while this was being written');
  if (otherWords(now, q, words)) refuse(`was answered in his own words while this was being written: "${unreadWords(now, late).words}"`);
};

// an answer or a withdrawal that another act of this computer came before is refused and not recorded beside it
export const stillOpen = (ctx, q, words) => (now) => {
  const late = lateOf(now, q);
  if (late?.answer?.rewritten) throw askedAnew(ctx, late);
  if (!late || late.answer || late.withdrawn) throw new Refusal(`Q${q.no} was ${late?.answer ? 'answered' : 'withdrawn'} while this was being written; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
  if (otherWords(now, q, words)) throw new Refusal(`Q${q.no} was answered in his own words while this was being written: "${unreadWords(now, late).words}"; nothing is recorded`, ctx.cmd(`show Q${q.no}`));
};
