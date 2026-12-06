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
const ENGLISH = new Set(['the', 'is', 'are', 'and', 'of', 'it', 'that', 'this', 'for', 'with', 'not', 'be', 'should', 'what', 'we', 'you', 'my', 'can', 'have', 'has', 'at', 'from', 'by', 'or', 'but', 'if', 'when', 'there', 'all', 'yes', 'please', 'make', 'let', 'just', 'would', 'could', 'must', 'need', 'want', 'they', 'them', 'our', 'your', 'how', 'why', 'which', 'one', 'it\'s', 'don\'t']);

export function ownerReadsEnglish(b) {
  const said = ownerSample(b);
  if (!said) return true;
  const words = said.toLowerCase().match(/[\p{L}']+/gu) ?? [];
  if (!words.length) return true;
  if (words.some((w) => /[^a-z']/.test(w))) return false;
  return words.filter((w) => ENGLISH.has(w)).length * 4 >= words.length;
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
