import { hasWords, cut } from './util.mjs';
import { KINDS } from './ids.mjs';
import { NEXT } from './store.mjs';

export const PLAIN_HOW = '1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it; no file, function or setting names, no card or batch numbers, no terms of the tool';

export const QUESTION_HOW = 'it in the language of his own words here, with no file, function or setting names, no card or batch numbers and no terms of the tool';

const ALIAS = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*-';
const ALIAS_LABELS = Object.values(KINDS).filter((k) => k.prefix).map((k) => `${k.prefix}${ALIAS}${k.prefix.toLowerCase()}`).join('|');

const JARGON = [
  [/`/, 'a backtick'],
  [/\b(?:card|cards|batch|batches)\s+#?\d+/i, 'a card or batch number'],
  [new RegExp(`\\b(?:[Cc]ards?|[Bb]atch(?:es)?)\\s+#?${ALIAS}\\d+\\b`), 'a card or batch number'],
  [/(?:^|[\s(])#\d+\b/, 'a card number'],
  [new RegExp(`(?:^|[\\s(])#${ALIAS}\\d+\\b`), 'a card number'],
  [/\b[BVQLPDR]\d+\b/, 'a label such as B12 or V3'],
  [new RegExp(`\\b(?:${ALIAS_LABELS})\\d+\\b`), 'a label such as B12 or V3'],
  [/\b[\w-]+\.(?:mjs|cjs|js|jsx|ts|tsx|json|md|py|sh|ya?ml|html|css|toml|lock)\b/i, 'a file name'],
  [/(?:^|\s)--[a-z]/i, 'a command flag'],
  [/\b[A-Za-z_$][\w$]*\((?:\)|(?!(?:s|es|ies|ren|en|i|y|e|a|zy|cy|owie|om|ach|ami)\))[\w$]+[,)])/, 'a function call'],
];

export function plainProblem(text) {
  if (text == null || !String(text).trim()) return 'it is missing';
  if (typeof text !== 'string') return 'it is not one string';
  if (!hasWords(text)) return 'it holds no letter or digit';
  if (text.length > 500) return `it is ${text.length} characters: keep it to three sentences`;
  for (const [re, what] of JARGON) {
    const hit = re.exec(text);
    if (hit) return `it holds ${what} ("${hit[0].trim()}"): the owner reads it, not an agent`;
  }
  return null;
}

export function ownerSample(b) {
  const acts = b.ownerActs.filter((e) => typeof e.words === 'string' && e.words.trim().split(/\s+/).length >= 4);
  const typed = acts.filter((e) => e.via !== 'board');
  const e = (typed.length ? typed : acts).at(-1);
  return e ? cut(e.words.replace(/\s+/g, ' ').trim(), 140) : null;
}

// The tool writes its own questions in English; it only tells English from anything else, so that every other language goes to whoever writes in his.
// ENGLISH holds words that are rarely a word of another language. SHARED holds English words that are also words elsewhere, or are borrowed there: they count only beside one of ENGLISH.
const ENGLISH = new Set(`the and that this these those with you your our they them their what when where which who why how if from there here then than
  should would could does did been being were had said yes please make makes made let's want wants need needs
  add adds change changes remove delete keep use uses using look looks good better ahead soon first next now today tomorrow yesterday later again always never
  before after about into through without because only more less some every each other same both while until new old slow slower faster wrong broken missing
  works working doesn't don't it's i'm give take get move send try think know like done thanks thank right everything something nothing anything`.split(/\s+/));
const SHARED = new Set(`a an i to in on as do no go so me we my by it is are be of or for has have at all one can let must not but just up out off over under
  will was see set put run any too open show fix ship start stop still update card cards`.split(/\s+/));

const QUOTED = /"[^"]*"|“[^”]*”|„[^”“"]*[”“"]|«[^»]*»|`[^`]*`/g;

export function readsEnglish(said) {
  const wordsOf = (text) => text.normalize('NFC').toLowerCase().replace(/’/g, '\'').match(/\p{L}[\p{L}\p{M}']*/gu) ?? [];
  const own = wordsOf(said.replace(QUOTED, ' '));
  const words = own.length ? own : wordsOf(said);
  if (!words.length) return true;
  const sure = words.filter((w) => ENGLISH.has(w) || /[a-z](?:n't|'re|'ll|'ve)$/.test(w)).length;
  const hits = sure + words.filter((w) => SHARED.has(w)).length;
  const foreign = words.filter((w) => /[^a-z']/.test(w)).length;
  return sure > 0 && hits * 4 >= words.length && hits >= foreign * 2;
}

export function ownerReadsEnglish(b) {
  const said = ownerSample(b);
  return !said || readsEnglish(said);
}

export function plainHowLine(b, what = 'A card you file') {
  const s = ownerSample(b);
  return `${what} carries "plain": ${PLAIN_HOW}.${s ? ` His words: "${s}".` : ''}`;
}

export function openPlainCall(ctx, cardId) {
  const b = ctx.board();
  const card = b.cards.get(cardId);
  if (!card || card.plain || b.column(card) === 'ideas') return;
  ctx.append([{ do: 'lead.open', no: NEXT, situation: 'plain', ref: card.id }]);
}
