import { momentOfWords, pickOwed, unreadWords } from './about.mjs';
import { waitingNow } from './say.mjs';
import { Refusal, cut, personAt } from './util.mjs';

// His own words on a thing that waits for him set nothing going until one lead has recorded how they read (b.spoken). Every place that takes them, names them or is
// refused because of them asks here for the sentence and the commands.

const NOTHING = 'nothing is recorded';
const OR = '   or   ';

export const nameOfThing = (b, x) => (x.kind_ === 'card' ? `card ${x.no}` : b.label(x));

// What cannot be taken back, and a text that goes out, is only ever picked: words choose nothing there, and beside an option he picked they may be read as that option alone,
// so as changing nothing about it. read: the number of an option, or 'rule'; pick: the option he picked beside them.
const onlyPicked = (x) => x.kind_ === 'duty' || !!x.asked?.permanent;
const mayRead = (x, read, pick) => !onlyPicked(x) || (!!pick && read === pick);

const besideOption = (x, words) => {
  if (!words.pick) return '';
  const choice = x.options?.[words.pick - 1];
  return ` beside option ${words.pick}${choice ? ` “${cut(choice, 80)}”` : ''}`;
};

export function saidLine(b, x, words) {
  return `${nameOfThing(b, x)} was answered${personAt(words) ? ` by ${personAt(words).name}` : ''} at ${momentOfWords(words)} in his own words${besideOption(x, words)}, which no lead has read: "${words.words}"`;
}

// a text or a card that was changed since he answered it
export const readsOtherwise = (ctx, x, words) => waitingNow(ctx, ctx.board(), x).print !== words.said.print;

// Every way in that reads his words asks here before it writes anything. `words`: the ones on the record; without them the lead reads what he said in a chat.
export function refuseReading(ctx, x, read, { pick = null, words = null } = {}) {
  if (mayRead(x, read, pick)) return;
  const name = nameOfThing(ctx.board(), x);
  const text = x.kind_ === 'duty';
  const only = `${name} ${text ? 'goes out only when he picks that' : 'is about what cannot be taken back, so only an option he picked decides it'}`;
  const how = pick ? `his words may be read only as changing nothing about option ${pick}` : words ? 'he picked none' : 'his words in a chat are never read as one';
  const anew = text ? 'the text is changed and shown to him anew' : 'he is asked anew';
  if (words) throw new Refusal(`${only}, and ${how}: for anything else ${anew}; ${NOTHING}`, readingCmd(ctx, x, words));
  throw new Refusal(`${only}, and ${how}. When he did pick it, in so many words, under the whole text, record that as his pick; when he did not, ${anew}; ${NOTHING}`,
    text ? `${ctx.m} duty agree ${name} --read <mark> --words "…"${OR}${ctx.m} duty edit ${name} "<the new text>"` : `${ctx.m} answer ${name} --pick ${pick ?? '<n>'} --words "…"${OR}${ctx.m} ask "<what he is asked now>" --instead ${name}`);
}

// the commands that record how they read, each ready to run once its <…> is filled in
function readingCmds(ctx, x, words) {
  const b = ctx.board();
  const label = b.label(x);
  const at = `--at ${momentOfWords(words)}`;
  const as = (read, more = '') => `${ctx.m} answer ${label} --read ${read}${more} ${at}`;
  const picked = !mayRead(x, 'rule');
  if (x.kind_ !== 'question') {
    const option = picked ? words.pick : '<n>';
    // once it reads otherwise his words fit nothing he is shown now
    if (readsOtherwise(ctx, x, words)) return [as('anew')];
    const edit = x.kind_ === 'duty' ? `${ctx.m} duty edit ${label} "<the new text>"` : `${ctx.m} edit ${label} --plain "<how it reads now>"`;
    return [...(option ? [as(option)] : []), `${edit}, then ${as('anew')}`];
  }
  const names = pickOwed(b, x) && !words.pick ? ' --pick <n>|none' : '';
  const option = picked ? words.pick : x.options.length ? '<n>' : x.default ? 1 : null;
  return [...(option ? [as(option)] : []), ...(picked ? [] : [as('rule', names)]), ...(x.to !== 'owner' ? [] : [`${ctx.m} ask "<what he is asked now>" --instead ${label} ${at}`])];
}

export const readingCmd = (ctx, x, words) => readingCmds(ctx, x, words).join(OR);

// an answer, a yes or a withdrawal by somebody who may not have seen what he wrote himself
export function refuseUnread(ctx, x) {
  const b = ctx.board();
  const words = unreadWords(b, x);
  if (words && !ctx.reading) throw new Refusal(`${saidLine(b, x, words)}: record first how they read; ${NOTHING}`, readingCmd(ctx, x, words));
}

// his words go on the record and nothing else happens: no rule, no act, and what the thing holds goes on waiting
export function recordWords(ctx, x, { pick, said, take, check } = {}) {
  const [e] = ctx.append([{ do: 'answer.words', on: x.id, pick, said, take }], undefined, check ? { check } : undefined);
  return e;
}

// the words a reading is of, named by their moment, so that nobody records how one answer reads over another
export function wordsToRead(ctx, x, commands) {
  const b = ctx.board();
  const words = unreadWords(b, x);
  const at = ctx.args.get('at');
  const name = nameOfThing(b, x);
  if (!words) throw new Refusal(`${name} has no words of his that wait for a reader${x.answer ? `: it is answered, "${cut(x.answer.text, 80)}"` : ''}; ${NOTHING}`, ctx.cmd(`show ${b.label(x)}`));
  if (at !== momentOfWords(words)) throw new Refusal(`${saidLine(b, x, words)}; a reading names them by that moment${at == null ? '' : `, and ${at} is another`}; ${NOTHING}`, commands ?? readingCmd(ctx, x, words));
  if (ctx.args.has('words')) throw new Refusal(`his words on ${name} are on the record already, and the reading takes them from there; ${NOTHING}`, ctx.retry('', { drop: ['words'] }));
  return words;
}

// a second reader on this computer is told what the first one wrote
export const stillUnread = (ctx, x, words) => (now) => {
  if (unreadWords(now, x)?.id === words.id) return;
  const late = now.entity(x.id);
  throw new Refusal(`his words on ${nameOfThing(now, late ?? x)} were read while this was being written${late?.answer ? `: "${cut(late.answer.text, 80)}"` : ''}; ${NOTHING}`, ctx.cmd(`show ${now.label(x.id)}`));
};
