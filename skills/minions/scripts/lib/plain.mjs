import { hasWords, cut } from './util.mjs';

export const PLAIN_HOW = 'one to three sentences for the owner, in the language of his own words on this board: what goes wrong or what he gains, when he would meet it, and what he loses if it is not done; no file, function or setting names, no card or batch numbers, none of the tool\'s own terms';

const JARGON = [
  [/`/, 'a backtick'],
  [/\b(?:card|cards|batch|batches)\s+#?\d+/i, 'a card or batch number'],
  [/(?:^|[\s(])#\d+\b/, 'a card number'],
  [/\b[BVQLPDR]\d+\b/, 'a label such as B12 or V3'],
  [/\b[\w-]+\.(?:mjs|cjs|js|jsx|ts|tsx|json|md|py|sh|ya?ml|html|css|toml|lock)\b/i, 'a file name'],
  [/(?:^|\s)--[a-z]/i, 'a command flag'],
  [/\b[A-Za-z_$][\w$]*\((?:\)|[\w$]+[,)])/, 'a function call'],
];

export function plainProblem(text) {
  if (text == null || !String(text).trim()) return 'it is missing';
  const t = String(text);
  if (!hasWords(t)) return 'it holds no letter or digit';
  if (t.length > 500) return `it is ${t.length} characters: keep it to three sentences`;
  for (const [re, what] of JARGON) if (re.test(t)) return `it holds ${what}: the owner reads it, not an agent`;
  return null;
}

export function ownerSample(b) {
  const acts = b.ownerActs.filter((e) => typeof e.words === 'string' && e.words.trim().split(/\s+/).length >= 4);
  const typed = acts.filter((e) => e.via !== 'board');
  const e = (typed.length ? typed : acts).at(-1);
  return e ? cut(e.words.replace(/\s+/g, ' ').trim(), 140) : null;
}

export function plainHowLine(b) {
  const s = ownerSample(b);
  return `The plain line ("plain") is ${PLAIN_HOW}.${s ? ` His words here, for the language: "${s}".` : ''}`;
}
