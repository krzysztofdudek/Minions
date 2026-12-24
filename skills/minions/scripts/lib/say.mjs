import { newestWording } from './about.mjs';
import { changeMark, pruningMark } from './agreed.mjs';
import { cmdChange } from './changes.mjs';
import { cmdAccept, cmdAnswer, cmdLater, cmdMark, cmdSee, cmdTick } from './cmd-board.mjs';
import { cmdDuty, itemMark } from './owed.mjs';
import { cmdPrune } from './requirements.mjs';
import { changeWaiting, ideaWaiting, lookWaiting, mergeWaiting, onHisList, ownerIdeas, ownWaiting, pruningWaiting, tellable, textWaiting } from './views.mjs';
import { clockMs } from './clock.mjs';
import { parseArgs } from './args.mjs';
import { Ctx } from './context.mjs';
import { parseLabel } from './ids.mjs';
import { git } from './git.mjs';
import { momentOf } from './question-form.mjs';
import { asksOf, bearerOf, cardMark, NOT_HERE, questionItem, waitOf } from './shown.mjs';
import { appendDraft, boardBefore, withRecordLock } from './store.mjs';
import { writeAtRemote } from './sync.mjs';
import { leadOf } from './watch.mjs';
import { changeInWay, pruningInWay } from './yes.mjs';
import { LockHeld, nowIso, UsageError } from './util.mjs';

// The option a person picked in another program on one thing of the owner's list. The answer is the one the command for that thing makes, drafted whole and then written as
// one act. That program goes by the codes given here, so each says exactly what became of the call.

const no = (code, why, more = {}) => ({ code, said: null, ...more, why });
const badCall = (why) => no('bad-call', `${why}; nothing is recorded`);

function callOf(a) {
  const [item, ...rest] = a.pos;
  const p = parseLabel(item ?? '');
  if (rest.length || !item) return { bad: 'say takes one thing of the owner\'s list' };
  if (p?.kind !== 'question' && !THINGS[p?.kind]) return { bad: `${item} names nothing that stands on the owner's list, so say does not answer it` };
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
    files: [], signed: null, read: null, refused: a.refused ?? null, taken: a.taken?.at ?? null, used: null, done: open ? null : a.at, ends: true,
  };
}

// an answer to this wording that the record on this computer holds, also when that record cannot travel
function answered(ctx, call) {
  if (call.label.kind !== 'question') return answeredThing(ctx, call);
  const b = boardWith(ctx, call.label);
  const q = b.findLabel(call.label);
  if (!q?.answer || q.answer.rewritten || q.to !== 'owner') return null;
  const print = printAtAnswer(ctx, q, b);
  return print === call.print ? saidOf(q, print) : null;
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
  if (q.answer) return no('gone', `Q${q.no} was answered while it read otherwise than in this print`, { instead: null });
  const withdrawn = b.withdrawnOf(q);
  if (withdrawn) return no('gone', `Q${q.no} is withdrawn: ${withdrawn.why}`, { instead: null });
  const off = b.laterOf(`q:${q.id}`);
  const waits = waitOf(b, b.loop, questionItem(q), asksOf(b, q.id, leadOf(ctx.root)?.title ?? null), off?.put ? off : null);
  if (waits.print !== call.print) return no('changed', `Q${q.no} reads otherwise than in this print`, { waits });
  return refusedPick(call, q.options.length);
}

// What stands on the board itself and not in a question, by the kind of its label:
//   find     the thing, whole, or null; one that has ended is brought back, or nothing tells how it reads
//   items    the item as the list shows it, in each form in which it may have been shown to him
//   acts     the acts on it that may be his answer, each with the code of the option it is and whether that answer ends the thing. off: it is put off by that answer
//            and still waits, so another answer to it may follow
//   later    under which key it is put off, where it can be
//   run      the command of an option, by its code: [command, function, arguments, the entries that keep the answer]
const words = (choice) => ['--words', choice];
const later = (item) => (choice) => ['later', cmdLater, [item, ...words(choice)], ['later']];
const marking = (c, state) => (choice) => [state === 'dropped' ? 'drop' : 'defer', (ctx) => cmdMark(ctx, state), [String(c.no), '--why', choice, ...words(choice)], ['card.mark']];
const accepting = (no, mark) => (choice) => ['accept', cmdAccept, [String(no), '--read', mark, ...words(choice)], ['card.accept']];
// the batch whose finished result this card is, made to be looked at
const shownFor = (b, c) => [b.batches.get(c.landed?.batch)].find((x) => x?.landed?.result === 'show') ?? null;
const bringsTo = (b, ch) => (ch.what === 'new' ? b.cards.get(ch.on) : null);

const THINGS = {
  duty: {
    find(b, label) {
      const card = b.findLabel(label)?.card;
      if (!card) return null;
      b.wholeOf(b.cards.get(card));
      return b.findLabel(label);
    },
    items: (ctx, d) => [textWaiting(ctx, d)],
    acts: (b, d) => [d.agreed && { act: d.agreed, codes: ['approve'], ends: true }, d.state === 'skipped' && { act: d.closed, codes: ['drop'], ends: true }],
    run: (b, d) => ({
      approve: (choice) => ['duty', cmdDuty, ['agree', `O${d.no}`, '--read', itemMark(d), ...words(choice)], ['duty.agree']],
      drop: (choice) => ['duty', cmdDuty, ['skip', `O${d.no}`, '--read', itemMark(d), '--why', choice, ...words(choice)], ['duty.skip']],
    }),
  },
  card: {
    // a card he filed himself waited on him only as an idea or as a finished result
    find(b, label) {
      const c = b.findLabel(label);
      const his = c && (c.for === 'owner' || c.by !== 'owner' || shownFor(b, c) || ownerIdeas(b).some((x) => x.id === c.id) || ownerIdeas(b, true).some((x) => x.id === c.id));
      return his ? b.wholeOf(c) : null;
    },
    items(ctx, c) {
      const batch = shownFor(ctx.board(), c);
      // a task also reads as it did before he took it
      const own = c.for === 'owner' ? [!c.accepted, !!c.accepted].map((proposed) => ownWaiting(ctx, { card: c, proposed, holds: [] })) : c.plain && !c.brings ? [ideaWaiting(ctx, c)] : [];
      return [...(batch ? [lookWaiting(ctx, { card: c, batch })] : []), ...own];
    },
    acts(b, c) {
      const marked = c.mark && { answer: c.markAnswer, at: c.markAt, n: c.markN, by: c.markBy };
      return [
        ...c.sees.filter((x) => x.by === 'owner').map((act) => ({ act, codes: ['looked'], ends: true })),
        c.done && { act: c.done, codes: ['done'], ends: true },
        marked && c.mark === 'dropped' && { act: marked, codes: ['not_mine', 'drop'], ends: true },
        marked && c.mark === 'deferred' && { act: marked, codes: ['put_away'], ends: false, off: true },
        c.accepted && { act: c.accepted, codes: ['take', 'approve'], ends: c.for !== 'owner' },
      ];
    },
    later: (c) => `task:${c.id}`,
    run: (b, c) => ({
      approve: accepting(c.no, cardMark(c)), take: accepting(c.no, cardMark(c)), put_away: marking(c, 'deferred'), drop: marking(c, 'dropped'), not_mine: marking(c, 'dropped'),
      done: (choice) => ['tick', cmdTick, [String(c.no), ...words(choice)], ['card.done']],
      looked: (choice) => ['see', cmdSee, [String(c.no), ...words(choice)], ['card.see']],
      not_yet: later(String(c.no)),
    }),
  },
  change: {
    find: (b, label) => b.wholeOf(b.findLabel(label)) ?? null,
    items: (ctx, ch) => [changeWaiting(ctx, ch)],
    acts: (b, ch) => [
      ...[ch.agreed, ch.applied, bringsTo(b, ch)?.accepted].filter(Boolean).map((act) => ({ act, codes: ['approve'], ends: true })), ch.dropped && { act: ch.dropped, codes: ['drop'], ends: true },
    ],
    later: (ch) => `change:${ch.id}`,
    run(b, ch) {
      const mark = changeMark(b, ch);
      const verb = ch.travels ? 'agree' : 'apply';
      return {
        approve: ch.what === 'new' ? accepting(bringsTo(b, ch).no, mark) : (choice) => ['change', cmdChange, [verb, `C${ch.no}`, '--read', mark, ...words(choice)], [`change.${verb}`]],
        drop: (choice) => ['change', cmdChange, ['drop', `C${ch.no}`, '--why', choice, ...words(choice)], ['change.drop']],
        not_yet: later(`C${ch.no}`),
      };
    },
  },
  pruning: {
    find: (b, label) => b.wholeOf(b.findLabel(label)) ?? null,
    items: (ctx, p) => [pruningWaiting(ctx, p)],
    acts: (b, p) => [p.accepted && { act: p.accepted, codes: ['approve'], ends: true }, p.dropped && { act: p.dropped, codes: ['drop'], ends: true }],
    later: (p) => `pruning:${p.id}`,
    run: (b, p) => ({
      approve: (choice) => ['prune', cmdPrune, [`X${p.no}`, '--read', pruningMark(b, p), ...words(choice)], ['prune.accept']],
      drop: (choice) => ['prune', cmdPrune, ['drop', `X${p.no}`, '--why', choice, ...words(choice)], ['prune.drop']],
      not_yet: later(`X${p.no}`),
    }),
  },
  // a pull request is merged on the forge and nowhere else
  batch: {
    find: (b, label) => [b.findLabel(label)].find((x) => x?.pr) ?? null,
    items: (ctx, x) => (ctx.board().lastLook(x) ? [mergeWaiting(ctx, x)] : []),
    acts: () => [],
    later: (x) => `merge:${x.id}`,
    run: (b, x) => ({ not_yet: later(`B${x.no}`) }),
  },
};

function actsOn(b, x, call) {
  const { acts, later: keyOf } = THINGS[call.label.kind];
  const off = keyOf ? b.laterOf(keyOf(x)) : null;
  return [...acts(b, x), off?.put && { act: off, codes: ['not_yet'], ends: false, off: true }].filter(Boolean);
}

const saidAs = (person, at, print, pick, ends) => ({ person, at, print, pick, words: null, files: [], signed: null, read: null, refused: null, taken: null, used: null, done: at, ends });

// an act he made in the chat keeps no print, so only there the thing is read again as the board holds it now
function inChat(ctx, b, x, call, { act, codes, ends }) {
  for (const it of THINGS[call.label.kind].items(ctx, x).map(tellable).filter(Boolean)) {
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
  const x = THINGS[call.label.kind].find(b, call.label);
  if (!x) return null;
  const acts = actsOn(b, x, call);
  // what he put off still waits with the same print, so another option of it is a new answer
  const isNew = ({ off }, pick) => !!off && pick !== call.pick;
  const kept = acts.find((a) => a.act.answer?.print === call.print && !isNew(a, a.act.answer.pick));
  if (kept) {
    const { person, at, print, pick } = kept.act.answer;
    return saidAs(person ?? null, at, print, pick, kept.ends);
  }
  for (const a of acts) {
    const said = !a.act.answer && a.act.by === 'owner' ? inChat(ctx, b, x, call, a) : null;
    if (said && !isNew(a, said.pick)) return said;
  }
  return null;
}

function refusalOfThing(ctx, call) {
  const b = ctx.board();
  const x = THINGS[call.label.kind].find(b, call.label);
  if (!x) return badCall(`there is no ${call.item} on the owner's list`);
  const said = answeredThing(ctx, call);
  if (said) return { code: 'answered', said, why: `${call.item} has an answer already` };
  const waits = waitingNow(ctx, b, x);
  if (!waits) {
    const inWay = { change: changeInWay, pruning: pruningInWay }[call.label.kind]?.(b, x);
    return no('gone', inWay ? `${call.item} waits for his yes no more: ${inWay.why}` : `${call.item} waits for nothing any more`, { instead: null });
  }
  if (waits.print !== call.print) return no('changed', `${call.item} reads otherwise than in this print`, { waits });
  if (!waits.shown.options.length) return no('not-here', NOT_HERE);
  return refusedPick(call, waits.shown.options.length);
}

function waitingNow(ctx, b, x) {
  const { it, off } = onHisList(ctx, x.id) ?? {};
  return it ? waitOf(b, b.loop, it, asksOf(b, bearerOf(b, it), leadOf(ctx.root)?.title ?? null), off) : null;
}

// the pick, and who answered and when
function refusedPick(call, options) {
  if (!Number.isInteger(call.pick) || call.pick < 1 || call.pick > options) return badCall(`${call.item} has the options 1 to ${options}`);
  if (call.at !== undefined) {
    if (momentOf(call.at) !== call.at) return badCall(`${call.at} is no moment with its hour and zone, such as 2030-01-31T10:00:00Z`);
    if (Date.parse(call.at) > clockMs()) return badCall(`${call.at} has not come yet`);
  }
  if (!call.person) return badCall(`this clone has no git name, so say who answered: --person "<name>" --at <moment>`);
  return null;
}

function draftOfThing(ctx, call) {
  const b = ctx.board();
  const { find, run: runs } = THINGS[call.label.kind];
  const x = find(b, call.label);
  const { shown, print } = waitingNow(ctx, b, x);
  const { code, choice } = shown.options[call.pick - 1];
  const [command, run, argv, kinds] = runs(b, x)[code](choice);
  const sub = new Ctx({ args: parseArgs(argv), cwd: ctx.cwd, env: ctx.env, stdin: () => '', command });
  sub.root = ctx.root;
  sub.draft = [];
  run(sub);
  const answer = { person: call.person, at: call.at ?? nowIso(), print, pick: call.pick };
  return sub.draft.map((e) => (kinds.includes(e.do) ? { ...e, answer } : e));
}

// the entries `answer --pick` makes, with those of the act of the option
function draftOf(ctx, call) {
  if (call.label.kind !== 'question') return draftOfThing(ctx, call);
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
