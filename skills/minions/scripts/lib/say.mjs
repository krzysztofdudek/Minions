import { newestWording } from './about.mjs';
import { cmdAnswer } from './cmd-board.mjs';
import { clockMs } from './clock.mjs';
import { parseArgs } from './args.mjs';
import { Ctx } from './context.mjs';
import { parseLabel } from './ids.mjs';
import { git } from './git.mjs';
import { momentOf } from './question-form.mjs';
import { asksOf, questionItem, waitOf } from './shown.mjs';
import { appendDraft, boardBefore, withRecordLock } from './store.mjs';
import { writeAtRemote } from './sync.mjs';
import { leadOf } from './watch.mjs';
import { LockHeld, UsageError } from './util.mjs';

// The option a person picked in another program, on a question of the owner's list. The answer is the one `answer --pick` makes, drafted whole and then written as
// one act. That program goes by the codes given here, so each says exactly what became of the call.

const no = (code, why, more = {}) => ({ code, said: null, ...more, why });
const badCall = (why) => no('bad-call', `${why}; nothing is recorded`);

function callOf(a) {
  const [item, ...rest] = a.pos;
  const p = parseLabel(item ?? '');
  if (rest.length || !item) return { bad: 'say takes one thing of the owner\'s list' };
  if (p?.kind !== 'question') return { bad: `${item} is no question, and only a question is answered by say` };
  if (a.has('words') || a.has('file')) return { bad: 'say takes the option he picked, and no words or files of his yet' };
  const print = a.get('print');
  if (!print) return { bad: 'say needs the print the question was shown with: --print <print>' };
  if (!a.has('pick')) return { bad: 'say needs the option he picked: --pick <n>' };
  const person = a.get('person')?.trim();
  if (a.has('person') !== a.has('at') || (a.has('person') && !person)) return { bad: '--person and --at go together: who answered, and when' };
  return { label: p, item, print, pick: Number(a.get('pick')), person, at: a.get('at') };
}

// the board with this question on it: one that was answered and has gone from the record is read from its past
function boardWith(ctx, label) {
  const b = ctx.board();
  return b.findLabel(label) ? b : b.past?.withGone(`Q${label.no}`) ?? b;
}

// the question as it stood when it was answered; what an answer from another program was given to is written with it
function printAtAnswer(ctx, q, now) {
  if (q.answer.said) return q.answer.said.print;
  if (now.past) return now.waits.get(q.id)?.print ?? null;
  const b = boardBefore(ctx.root, q.answer);
  return waitOf(b, b.loop, questionItem(b.questions.get(q.id))).print;
}

function saidOf(q, print) {
  const a = q.answer;
  const open = a.act === 'open' || a.act === 'refused' || !!q.asked?.permanent;
  return {
    person: a.said?.person ?? null, at: a.said?.at ?? a.at, print, pick: a.pick ?? null, words: a.said ? null : a.words ?? a.text,
    files: [], signed: null, read: null, refused: a.refused ?? null, taken: a.taken?.at ?? null, used: null, done: open ? null : a.at,
  };
}

// an answer to this wording that the record on this computer holds, also when that record cannot travel
function answered(ctx, call) {
  const b = boardWith(ctx, call.label);
  const q = b.findLabel(call.label);
  if (!q?.answer || q.answer.rewritten || q.to !== 'owner') return null;
  const print = printAtAnswer(ctx, q, b);
  return print === call.print ? saidOf(q, print) : null;
}

// why the call makes no answer on the record as it stands, or null; what was answered already comes before all else
function refusalOf(ctx, call) {
  const b = boardWith(ctx, call.label);
  const q = b.findLabel(call.label);
  if (!q || q.to !== 'owner') return badCall(q ? `${call.item} is not asked to the owner` : `there is no ${call.item}`);
  const said = answered(ctx, call);
  if (said) return { code: 'answered', said, why: `Q${q.no} has an answer already` };
  if (q.answer?.rewritten) {
    const instead = newestWording(ctx.board(), q);
    return no('gone', `Q${q.no} was asked anew as ${instead}`, { instead });
  }
  if (q.answer) return no('gone', `Q${q.no} was answered while it read otherwise than in this print`, { instead: null });
  const withdrawn = b.withdrawnOf(q);
  if (withdrawn) return no('gone', `Q${q.no} is withdrawn: ${withdrawn.why}`, { instead: null });
  const off = b.laterOf(`q:${q.id}`);
  const waits = waitOf(b, b.loop, questionItem(q), asksOf(b, q.id, leadOf(ctx.root)?.title ?? null), off?.put ? off : null);
  if (waits.print !== call.print) return no('changed', `Q${q.no} reads otherwise than in this print`, { waits });
  if (!Number.isInteger(call.pick) || call.pick < 1 || call.pick > q.options.length) return badCall(`Q${q.no} has the options 1 to ${q.options.length}`);
  if (call.at !== undefined) {
    if (momentOf(call.at) !== call.at) return badCall(`${call.at} is no moment with its hour and zone, such as 2030-01-31T10:00:00Z`);
    if (Date.parse(call.at) > clockMs()) return badCall(`${call.at} has not come yet`);
  }
  if (!call.person) return badCall(`this clone has no git name, so say who answered: --person "<name>" --at <moment>`);
  return null;
}

// the entries `answer --pick` makes, with those of the act of the option
function draftOf(ctx, call) {
  const q = ctx.board().findLabel(call.label);
  const sub = new Ctx({ args: parseArgs([`Q${q.no}`, '--pick', String(call.pick), '--words', q.options[call.pick - 1]]), cwd: ctx.cwd, env: ctx.env, stdin: () => '', command: 'answer' });
  sub.root = ctx.root;
  sub.draft = [];
  sub.saidBy = { person: call.person, print: call.print, at: call.at };
  cmdAnswer(sub);
  return sub.draft;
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
