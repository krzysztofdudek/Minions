import { unreadWords } from './about.mjs';
import { cmdAnswer as answerQuestion } from './cmd-board.mjs';
import { parseLabel } from './ids.mjs';
import { refuseDropped } from './input.mjs';
import { actOf, waitingNow } from './say.mjs';
import { nameOfThing, onlyPicked, readingCmd, readsOtherwise, stillUnread, wordsToRead } from './spoken.mjs';
import { Refusal, quote } from './util.mjs';

// How his own words on a text, a matter, a proposed requirement or a task of his read, written once by the lead that read them: as one of the options he was shown, whose act is done in the same act, or
// as a wish to see the thing anew, once it reads otherwise. Words on a question are read by its answer.

const nothing = 'nothing is recorded';

// the text or the card that the command names, when it is about his words on it
function thingNamed(ctx) {
  const label = parseLabel(String(ctx.args.pos[0] ?? ''));
  if (!['duty', 'card'].includes(label?.kind)) return null;
  const x = ctx.board().findLabel(label);
  return x && (ctx.args.has('read') || unreadWords(ctx.board(), x)) ? x : null;
}

function readThing(ctx, x) {
  const b = ctx.board();
  const name = nameOfThing(b, x);
  ctx.requireConsole(`recording how his words on ${name} read`);
  const words = wordsToRead(ctx, x);
  if (ctx.args.pos.length > 1) throw new Refusal(`his words on ${name} are on the record already, and the reading takes them from there; ${nothing}`, readingCmd(ctx, x, words));
  refuseDropped(ctx, ['pick', 'scope', 'who', 'same-as'], 'an answer to a question');
  const raw = String(ctx.args.get('read') ?? '').trim().toLowerCase();
  const { shown } = waitingNow(ctx, b, x);
  const same = !readsOtherwise(ctx, x, words);
  const refuse = (why, cmd = readingCmd(ctx, x, words)) => { throw new Refusal(`${why}; ${nothing}`, cmd); };
  if (raw === 'rule') refuse(`${name} takes no rule out of his words: record the rule by itself, change what ${name} says, and read his words as anew`, ctx.cmd(`decide ${quote(words.words)} --scope <where it holds> --words ${quote(words.words)}`));
  if (raw === 'anew') {
    if (same) refuse(`${name} still reads as he was shown it, so he would be asked the same again: change it first`);
    ctx.append([{ do: 'answer.read', on: x.id, of: words.id, read: 'anew' }], undefined, { check: stillUnread(ctx, x, words) });
    ctx.out(`${name}: his words "${words.words}" are read as a wish to see it anew, and it waits for him as it reads now`);
    return;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > shown.options.length) refuse(`--read says how his words on ${name} read: as one of its options (${shown.options.map((o, i) => `${i + 1} ${o.choice}`).join(', ')}), or as anew, once it reads otherwise`);
  if (onlyPicked(x) && n !== words.pick) refuse(`${name} goes out only when he picks that, and ${words.pick ? `his words may be read only as changing nothing about option ${words.pick}` : 'he picked nothing'}: anything else is shown to him anew`);
  if (!same) refuse(`${name} reads otherwise than he was shown it, so his words are no yes to it as it reads now: he is shown it anew`);
  const { choice, code } = shown.options[n - 1];
  const act = actOf(ctx, x, code, words.words, { ...words.said, pick: words.pick, words: words.words, read: n });
  ctx.actWith(words);
  // the reading comes first: the act of the option ends what his words were said to
  ctx.append([{ do: 'answer.read', on: x.id, of: words.id, read: n }, ...act.map(({ id, n: at, at: when, by, via, words: said, ...e }) => e)], undefined, { check: stillUnread(ctx, x, words) });
  ctx.out(`${name}: his words "${words.words}" are read as option ${n} “${choice}”, and it is recorded so`);
}

export function cmdAnswer(ctx) {
  const x = thingNamed(ctx);
  return x ? readThing(ctx, x) : answerQuestion(ctx);
}
