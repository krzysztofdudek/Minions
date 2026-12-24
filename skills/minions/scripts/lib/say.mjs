import { newestWording, unreadWords } from './about.mjs';
import { cmdAccept, cmdAnswer, cmdMark, cmdTick } from './cmd-board.mjs';
import { cmdDuty, itemMark } from './owed.mjs';
import { ideaWaiting, ownerIdeas, ownTasks, ownWaiting, textWaiting } from './views.mjs';
import { clockMs } from './clock.mjs';
import { parseArgs } from './args.mjs';
import { Ctx } from './context.mjs';
import { parseLabel } from './ids.mjs';
import { git } from './git.mjs';
import { momentOf } from './question-form.mjs';
import { asksOf, cardMark, questionItem, waitOf } from './shown.mjs';
import { appendDraft, boardBefore, withRecordLock } from './store.mjs';
import { writeAtRemote } from './sync.mjs';
import { recordWords } from './spoken.mjs';
import { leadOf } from './watch.mjs';
import { hasWords, LockHeld, nowIso, UsageError } from './util.mjs';

// The option a person picked in another program, on a question, a text to agree, a matter, a proposed requirement or a task of his own on the owner's list. The answer is the one the command for that thing makes, drafted whole and then written as
// one act. What he said in his own words, beside an option or alone, sets nothing going until a lead has recorded how it reads (spoken.mjs). That program goes by the codes given here, so each says exactly what became of the call.

const no = (code, why, more = {}) => ({ code, said: null, ...more, why });
const badCall = (why) => no('bad-call', `${why}; nothing is recorded`);

function callOf(a) {
  const [item, ...rest] = a.pos;
  const p = parseLabel(item ?? '');
  if (rest.length || !item) return { bad: 'say takes one thing of the owner\'s list' };
  if (!['question', 'duty', 'card'].includes(p?.kind)) return { bad: `${item} is no question, text to go out, matter, proposed requirement or task of his own, and only those are answered by say` };
  if (a.has('file')) return { bad: 'say takes the option he picked and his words, and no files of his yet' };
  const words = a.get('words');
  if (words !== undefined && !hasWords(words)) return { bad: '--words holds no letter or digit, so he said nothing in it' };
  const print = a.get('print');
  if (!print) return { bad: 'say needs the print the question was shown with: --print <print>' };
  if (!a.has('pick') && words === undefined) return { bad: 'say needs the option he picked, --pick <n>, or what he said, --words "…"' };
  const person = a.get('person')?.trim();
  if (a.has('person') !== a.has('at') || (a.has('person') && !person)) return { bad: '--person and --at go together: who answered, and when' };
  return { label: p, item, print, pick: a.has('pick') ? Number(a.get('pick')) : null, words, person, at: a.get('at') };
}

// the board with this question on it: one that was answered and has gone from the record is read from its past
function boardWith(ctx, label) {
  const b = ctx.board();
  return b.findLabel(label) ? b : b.past?.withGone(`Q${label.no}`) ?? b;
}

// the question as it stood when it was answered; what an answer from another program was given to is written with it
function printAtAnswer(ctx, q, now) {
  const words = unreadWords(now, q) ?? q.answer.spoken;
  if (words?.said ?? q.answer?.said) return (words?.said ?? q.answer.said).print;
  if (now.past) return now.waits.get(q.id)?.print ?? (words && !q.answer ? waitOf(now, now.loop, questionItem(q)).print : null);
  const b = boardBefore(ctx.root, words ?? q.answer);
  return waitOf(b, b.loop, questionItem(b.questions.get(q.id))).print;
}

// his words as they wait for a lead to read them: nothing followed from them yet
const unreadSaid = (words, print) => ({
  person: words.said?.person ?? null, at: words.said?.at ?? words.at, print, pick: words.pick, words: words.words,
  files: [], signed: null, read: null, refused: null, taken: words.taken?.at ?? null, used: null, done: null, ends: true,
});

// how a lead read his words: the number of an option, or the rules made in them
const readOf = (b, { read }) => (Array.isArray(read) ? read.map((id) => b.label(id)) : read ?? null);

function saidOf(b, q, print) {
  const words = unreadWords(b, q);
  if (words) return unreadSaid(words, print);
  const a = q.answer;
  const open = a.act === 'open' || a.act === 'refused' || !!q.asked?.permanent;
  const said = a.spoken ? unreadSaid(a.spoken, print) : { person: a.said?.person ?? null, at: a.said?.at ?? a.at, print, pick: a.pick ?? null, words: a.said ? null : a.words ?? a.text, files: [], signed: null };
  return {
    ...said, read: readOf(b, a), refused: a.refused ?? null, taken: a.taken?.at ?? said.taken ?? null, used: null, done: open ? null : a.at, ends: true,
  };
}

// an answer to this wording that the record on this computer holds, also when that record cannot travel
function answered(ctx, call) {
  if (call.label.kind !== 'question') return answeredThing(ctx, call);
  const b = boardWith(ctx, call.label);
  const q = b.findLabel(call.label);
  if (!q || q.to !== 'owner' || !(unreadWords(b, q) || (q.answer && !q.answer.rewritten))) return null;
  const print = printAtAnswer(ctx, q, b);
  return print === call.print ? saidOf(b, q, print) : null;
}

// why the call makes no answer on the record as it stands, or null; what was answered already comes before all else
function refusalOf(ctx, call) {
  if (call.label.kind !== 'question') return refusalOfThing(ctx, call);
  const b = boardWith(ctx, call.label);
  const q = b.findLabel(call.label);
  if (!q || q.to !== 'owner') return badCall(q ? `${call.item} is not asked to the owner` : `there is no ${call.item}`);
  const said = answered(ctx, call);
  if (said) return { code: 'answered', said, why: `Q${q.no} has an answer already` };
  if (q.answer?.rewritten) {
    const instead = newestWording(ctx.board(), q);
    return no('gone', `Q${q.no} was asked anew as ${instead}`, { instead });
  }
  if (q.answer || unreadWords(b, q)) return no('gone', `Q${q.no} was answered while it read otherwise than in this print`, { instead: null });
  const withdrawn = b.withdrawnOf(q);
  if (withdrawn) return no('gone', `Q${q.no} is withdrawn: ${withdrawn.why}`, { instead: null });
  const off = b.laterOf(`q:${q.id}`);
  const waits = waitOf(b, b.loop, questionItem(q), asksOf(b, q.id, leadOf(ctx.root)?.title ?? null), off?.put ? off : null);
  if (waits.print !== call.print) return no('changed', `Q${q.no} reads otherwise than in this print`, { waits });
  return refusedPick(call, q.options.length);
}

// A text to agree, a matter, a proposed requirement and a task of his own stand on the board itself, not in a question: the item as the list shows it
// a card that has ended is brought back whole, or nothing tells how it reads
const thingOf = (b, call) => {
  const x = b.findLabel(call.label);
  if (call.label.kind === 'duty') {
    if (!x?.card) return null;
    b.wholeOf(b.cards.get(x.card));
    return b.findLabel(call.label);
  }
  return x && (x.for === 'owner' || x.by !== 'owner' || onIdeas(b, x)) ? b.wholeOf(x) : null;
};

const onIdeas = (b, x) => ownerIdeas(b).some((c) => c.id === x.id);

// the item as the list of this board shows it, for a text, a task of his own or an idea; a task also as it read before he took it
function itemsOf(ctx, x) {
  if (x.kind_ === 'duty') return [textWaiting(ctx, x)];
  if (x.for !== 'owner') return [ideaWaiting(ctx, x)];
  return [!x.accepted, !!x.accepted].map((proposed) => ownWaiting(ctx, { card: x, proposed, holds: [] }));
}

function stillWaits(b, x, call) {
  if (call.label.kind === 'duty') return x.state === 'open' && !x.agreed && b.cards.get(x.card)?.mark !== 'dropped';
  if (x.for !== 'owner') return onIdeas(b, x);
  return [false, true].some((off) => ownTasks(b, off).some((t) => t.card.id === x.id));
}

// the acts on a thing that may be his answer: each with the code of the option it is, and whether that answer ends the thing or leaves it to wait
function actsOn(x, call) {
  if (call.label.kind === 'duty') return [x.agreed && { act: x.agreed, codes: ['approve'], ends: true }, x.state === 'skipped' && { act: x.closed, codes: ['drop'], ends: true }].filter(Boolean);
  const mine = x.for === 'owner';
  const marked = x.mark && { answer: x.markAnswer, at: x.markAt, n: x.markN, by: x.markBy };
  return [
    x.done && { act: x.done, codes: ['done'], ends: true },
    marked && x.mark === 'dropped' && { act: marked, codes: ['not_mine', 'drop'], ends: true },
    marked && x.mark === 'deferred' && { act: marked, codes: ['put_away'], ends: false },
    x.accepted && { act: x.accepted, codes: ['take', 'approve'], ends: !mine },
  ].filter(Boolean);
}

const saidAs = (person, at, print, pick, ends) => ({ person, at, print, pick, words: null, files: [], signed: null, read: null, refused: null, taken: null, used: null, done: at, ends });

// an act he made in the chat keeps no print, so only there the thing is read again as the board holds it now
function inChat(ctx, b, x, call, { act, codes, ends }) {
  for (const it of itemsOf(ctx, x)) {
    const waits = waitOf(b, b.loop, it, null);
    if (waits.print !== call.print) continue;
    const pick = waits.shown.options.findIndex((o) => codes.includes(o.code)) + 1;
    if (pick) return saidAs(null, act.at, waits.print, pick, ends);
  }
  return null;
}

// what the act keeps of an answer from another program is told as it was kept; what an agent did is nobody's answer
function answeredThing(ctx, call) {
  const b = ctx.board();
  const x = thingOf(b, call);
  if (!x) return null;
  const words = unreadWords(b, x);
  if (words) return words.said.print === call.print ? unreadSaid(words, call.print) : null;
  const acts = actsOn(x, call);
  const kept = acts.find((a) => a.act.answer?.print === call.print);
  if (kept) {
    const { person, at, print, pick, words = null, read = null } = kept.act.answer;
    return { ...saidAs(person ?? null, at, print, pick, kept.ends), words, read };
  }
  for (const a of acts) {
    const said = !a.act.answer && a.act.by === 'owner' ? inChat(ctx, b, x, call, a) : null;
    if (said) return said;
  }
  return null;
}

function refusalOfThing(ctx, call) {
  const b = ctx.board();
  const x = thingOf(b, call);
  if (!x) return badCall(`there is no ${call.item} on the owner's list`);
  const said = answeredThing(ctx, call);
  if (said) return { code: 'answered', said, why: `${call.item} has an answer already` };
  if (unreadWords(b, x)) return no('gone', `${call.item} was answered in his own words while it read otherwise than in this print`, { instead: null });
  if (!stillWaits(b, x, call)) return no('gone', `${call.item} waits for nothing any more`, { instead: null });
  const waits = waitingNow(ctx, b, x);
  if (waits.print !== call.print) return no('changed', `${call.item} reads otherwise than in this print`, { waits });
  return refusedPick(call, waits.shown.options.length);
}

// a text or a card as the owner's list shows it now, or would while his words on it are unread
export function waitingNow(ctx, b, x) {
  const it = itemsOf(ctx, x)[0];
  return waitOf(b, b.loop, it, asksOf(b, x.id, leadOf(ctx.root)?.title ?? null));
}

// the pick, and who answered and when
function refusedPick(call, options) {
  if (call.pick === null ? false : !Number.isInteger(call.pick) || call.pick < 1 || call.pick > options) return badCall(options ? `${call.item} has the options 1 to ${options}` : `${call.item} has no options to pick`);
  if (call.at !== undefined) {
    if (momentOf(call.at) !== call.at) return badCall(`${call.at} is no moment with its hour and zone, such as 2030-01-31T10:00:00Z`);
    if (Date.parse(call.at) > clockMs()) return badCall(`${call.at} has not come yet`);
  }
  if (!call.person) return badCall(`this clone has no git name, so say who answered: --person "<name>" --at <moment>`);
  return null;
}

// the act of the option of a text or a card, by its code, as the command that does it
const TEXT_ACTS = {
  approve: (d, words) => ['duty', cmdDuty, ['agree', `O${d.no}`, '--read', itemMark(d), '--words', words], ['duty.agree']],
  drop: (d, words) => ['duty', cmdDuty, ['skip', `O${d.no}`, '--read', itemMark(d), '--why', words, '--words', words], ['duty.skip']],
};
const accepting = (c, words) => ['accept', cmdAccept, [String(c.no), '--read', cardMark(c), '--words', words], ['card.accept']];
const marking = (state) => (c, words) => [state === 'dropped' ? 'drop' : 'defer', (ctx) => cmdMark(ctx, state), [String(c.no), '--why', words, '--words', words], ['card.mark']];
const CARD_ACTS = {
  approve: accepting,
  take: accepting,
  done: (c, words) => ['tick', cmdTick, [String(c.no), '--words', words], ['card.done']],
  not_mine: marking('dropped'),
  drop: marking('dropped'),
  put_away: marking('deferred'),
};

// what a command writes when it is run with these arguments and nothing is written yet
function draftBy(ctx, command, argv, run) {
  const sub = new Ctx({ args: parseArgs(argv), cwd: ctx.cwd, env: ctx.env, stdin: () => '', command });
  sub.root = ctx.root;
  sub.draft = [];
  run(sub);
  return sub.draft;
}

// the entries of the act of an option, each with the answer it follows from; a lead that has read his words has them carried out though they still stand unread
export function actOf(ctx, x, code, words, answer) {
  const [command, run, argv, kinds] = (x.kind_ === 'duty' ? TEXT_ACTS : CARD_ACTS)[code](x, words);
  return draftBy(ctx, command, argv, (sub) => run(Object.assign(sub, { reading: !!answer.read }))).map((e) => (kinds.includes(e.do) ? { ...e, answer } : e));
}

function draftOfThing(ctx, call) {
  const b = ctx.board();
  const x = thingOf(b, call);
  const { shown, print } = waitingNow(ctx, b, x);
  const { code, choice } = shown.options[call.pick - 1];
  return actOf(ctx, x, code, choice, { person: call.person, at: call.at ?? nowIso(), print, pick: call.pick });
}

// the entries `answer --pick` makes, with those of the act of the option
function draftOf(ctx, call) {
  if (call.words !== undefined) return draftBy(ctx, 'answer', [call.item, '--words', call.words], (sub) => recordWords(sub, ctx.board().findLabel(call.label), { pick: call.pick ?? undefined, said: { person: call.person, print: call.print, at: call.at ?? nowIso() }, take: true }));
  if (call.label.kind !== 'question') return draftOfThing(ctx, call);
  const q = ctx.board().findLabel(call.label);
  return draftBy(ctx, 'answer', [`Q${q.no}`, '--pick', String(call.pick), '--words', q.options[call.pick - 1]], (sub) => cmdAnswer(Object.assign(sub, { saidBy: { person: call.person, print: call.print, at: call.at } })));
}

// judged and written under the lock of the record, so no act of this computer comes between the two
const writeHere = (ctx, draft) => withRecordLock(ctx.root, () => {
  for (;;) {
    ctx.invalidate();
    const events = draft();
    if (!events.length) return { came: 'nothing' };
    if (!appendDraft(ctx.root, events, ctx.env)) continue;
    ctx.wrote = true;
    ctx.invalidate();
    return { came: 'written' };
  }
});

// what became of a call that made no answer; one that lies here already is told before all else
function refusedAs(ctx, call, code, why) {
  let said = null;
  try {
    ctx.invalidate();
    said = answered(ctx, call);
  } catch {}
  return said ? { code: 'answered', said, why: `${call.item} has an answer already` } : no(code, why);
}

const CODES = { away: 'no-network', stopped: 'stopped', unsure: 'unsure' };

function record(ctx, call) {
  let refused = null;
  let began = false;
  const draft = () => {
    refused = refusalOf(ctx, call);
    return refused ? [] : draftOf(ctx, call);
  };
  try {
    const { came, why } = ctx.board().mode === 'shared' ? writeAtRemote(ctx, draft, { began: () => { began = true; } }) : writeHere(ctx, draft);
    if (came === 'nothing') return refused;
    if (came === 'written') return { said: answered(ctx, call) };
    return refusedAs(ctx, call, CODES[came], why);
  } catch (e) {
    process.stderr.write(`minions: ${e.message}\n${ctx.env.MINIONS_DEBUG ? `${e.stack}\n` : ''}`);
    // another sync of this computer goes on: the same call goes through a moment later
    return refusedAs(ctx, call, began ? 'unsure' : e instanceof LockHeld ? 'no-network' : 'stopped', e.message);
  }
}

export function cmdSay(ctx) {
  const call = callOf(ctx.args);
  if (call.bad) throw new UsageError(`${call.bad}; nothing is recorded`, ctx.retry());
  const agent = ctx.agentHere();
  if (agent) throw new UsageError(`the answer is the owner's, and this call comes from ${agent}, an agent of this board; nothing is recorded`);
  call.person ??= git(ctx.root, ['config', 'user.name'], { allowFail: true }).out || undefined;
  const result = record(ctx, call);
  if (result.code) ctx.exitCode = result.code === 'bad-call' ? 2 : 1;
  return result;
}
