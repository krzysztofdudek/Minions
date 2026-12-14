import { plainProblem, ownerSample } from './plain.mjs';
import { unphrasedSentences } from './views.mjs';
import { slotsOf, fillPhrase } from './told.mjs';
import { Refusal, UsageError, plural } from './util.mjs';

const NONE = 'nothing is recorded';

export function phraseHow(b) {
  const said = ownerSample(b);
  return `each in the language of the owner's words${said ? ` ("${said}")` : ''}, as a person says it, keeping every {1}, {2}… where the same value goes (a line written for him, a count, an address); no file, function, command or setting names, no card or batch numbers`;
}

// a phrase call with a sentence waiting for its phrase is a failed call; one whose listed sentences stay without a phrase, once nothing waits for them, is not recorded as phrased
export function phraseEnding(ctx, lead) {
  const b = ctx.board();
  const wanted = unphrasedSentences(ctx);
  const stale = (lead.sentences ?? []).filter((k) => !b.phrases.has(k) && !wanted.includes(k)).length;
  const parts = [];
  if (wanted.length) parts.push(`${plural(wanted.length, 'sentence')} still ${wanted.length > 1 ? 'wait' : 'waits'} for a phrase`);
  if (stale) parts.push(`${plural(stale, 'sentence')} it listed ${stale > 1 ? 'stay' : 'stays'} without a phrase, because what used ${stale > 1 ? 'them' : 'it'} no longer waits on the owner`);
  return { outcome: wanted.length ? { failed: true } : { phrased: !stale }, parts };
}

function listedBefore(b, key) {
  return [...b.leads.values()].some((l) => l.situation === 'phrase' && (l.sentences ?? []).includes(key));
}

// phrase: the tool's sentences that wait for a phrase in the owner's language; phrase "<sentence>" "<phrase>": writes one
export function cmdPhrase(ctx) {
  const a = ctx.args;
  const b = ctx.board();
  const wanted = unphrasedSentences(ctx);
  if (!a.pos.length) {
    const written = [...b.phrases.values()].map((p) => ({ sentence: p.key, phrase: p.text }));
    if (ctx.json) return { wanted, written: a.bool('all') ? written : undefined };
    if (!wanted.length) ctx.out(`no sentence of the tool waits for a phrase in the owner's language${written.length ? ` (${plural(written.length, 'phrase')} written: phrase --all)` : ''}`);
    else {
      ctx.out(`${plural(wanted.length, 'sentence')} of the tool ${wanted.length > 1 ? 'wait' : 'waits'} for a phrase in the owner's language; what waits on him in ${wanted.length > 1 ? 'them' : 'it'} is held back until ${wanted.length > 1 ? 'they have one' : 'it has one'}:`);
      for (const k of wanted) ctx.out(`  ${k}`);
      ctx.out(`write each, ${phraseHow(b)}: ${ctx.m} phrase "<the sentence as listed>" "<the same in his language>"`);
    }
    if (a.bool('all')) for (const p of written) ctx.out(`  ${p.sentence} → ${p.phrase}`);
    return;
  }
  const [key, text] = a.pos;
  if (a.pos.length !== 2) throw new UsageError('phrase takes the sentence as listed and its phrase in the owner\'s language', `${ctx.m} phrase "<the sentence as listed>" "<the same in his language>"`);
  if (!wanted.includes(key) && !b.phrases.has(key)) {
    if (listedBefore(b, key)) throw new Refusal(`"${key}" was listed for a phrase, but what used it no longer waits on the owner, so it needs none now; ${NONE}`, ctx.cmd('phrase'));
    throw new Refusal(`"${key}" is no sentence the tool waits for a phrase of, nor one with a phrase already: give it as phrase lists it; ${NONE}`, ctx.cmd('phrase'));
  }
  const want = slotsOf(key);
  const got = slotsOf(text);
  if (want.join() !== got.join()) throw new Refusal(`the phrase keeps ${want.length ? want.join(', ') : 'no {n}'} of the sentence, each where its value goes, and holds ${got.length ? got.join(', ') : 'none'}; ${NONE}`, ctx.retry());
  const problem = plainProblem(fillPhrase(text, want.map(() => '…')));
  if (problem) throw new Refusal(`the owner reads the phrase, and it does not stand: ${problem}. Write it ${phraseHow(b)}; ${NONE}`, ctx.retry());
  ctx.append([{ do: 'phrase', key, text: text.trim() }]);
  const left = unphrasedSentences(ctx).length;
  if (ctx.json) return { sentence: key, phrase: text.trim(), wanted: left };
  ctx.out(`phrase written: ${key} → ${text.trim()}${left ? ` · ${plural(left, 'sentence')} still ${left > 1 ? 'wait' : 'waits'}: ${ctx.m} phrase` : ' · no sentence waits any more'}`);
}
