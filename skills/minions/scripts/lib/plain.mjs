import { hasWords, cut } from './util.mjs';
import { KINDS } from './ids.mjs';
import { NEXT } from './store.mjs';
import { keySpec } from './config.mjs';
import { COMMANDS } from './commands.mjs';

export const PLAIN_HOW = '1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it; no file, function or setting names, no card or batch numbers, no terms of the tool';

export const QUESTION_HOW = 'it in the language of his own words here, for a person who has read nothing of the board, with no file, function, command or setting names, no card or batch numbers, no labels of the board and no terms of the tool';

// the rule D895 of the owner, as short as the briefs' budget allows: the plain line before it leaves out the names it lists
export const strangerHow = (to = 'the owner') => `Write to ${to} as to a stranger who knows only the product: what the thing is, why now, what each choice costs him; no card number, label, file, command or setting name. Not "Keep P12 of card 1482?" but "A slow invoice test runs on every change: keep it, or only before releases?"`;

const ALIAS = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*-';
const ALIAS_LABELS = Object.values(KINDS).filter((k) => k.prefix).map((k) => `${k.prefix}${ALIAS}${k.prefix.toLowerCase()}`).join('|');

// what a card, a batch or a task is called in the languages an owner most often writes in; the English words have rules of their own above
const CARD_WORDS = [
  'kart\\p{L}*', 'karci\\p{L}*', 'parti\\p{L}*', 'zadani\\p{L}*', 'zadań', 'zgłosze\\p{L}*', 'zgłoszeń', 'paczk\\p{L}*', 'paczce', // lawcheck-waive english-only -- card words of other languages, read on purpose
  'karte\\p{L}*', 'stapel\\p{L}*', 'charge\\p{L}*', 'aufgabe\\p{L}*', 'cartes?', 'fiches?', 'lots?', 'tâches?', 'tarjetas?', 'cartas?', 'fichas?', 'lotes?', 'tareas?', // lawcheck-waive english-only -- card words of other languages, read on purpose
  'cartão', 'cartões', 'tarefas?', 'schede?', 'lott[oi]', 'compit[oi]', 'kaart\\p{L}*', 'partij\\p{L}*', 'taak', 'taken', 'dávk\\p{L}*', 'úkol\\p{L}*', 'úloh\\p{L}*', // lawcheck-waive english-only -- card words of other languages, read on purpose
  'kortet', 'korten', 'карт\\p{L}*', 'парти\\p{L}*', 'задач\\p{L}*', 'пакет\\p{L}*', 'tasks?', 'tickets?', 'issues?', // lawcheck-waive english-only -- card words of other languages, read on purpose
];
const NOT_IN_WORD = '(?<![\\p{L}\\p{N}_])';

const JARGON = [
  [/`/, 'a backtick'],
  [/\b(?:card|cards|batch|batches)\s+#?\d+/i, 'a card or batch number'],
  [new RegExp(`\\b(?:[Cc]ards?|[Bb]atch(?:es)?)\\s+#?${ALIAS}\\d+\\b`), 'a card or batch number'],
  [new RegExp(`${NOT_IN_WORD}(?:${CARD_WORDS.join('|')})\\s+(?:nr\\.?\\s*|no\\.?\\s*|#)?\\d+(?![\\p{L}\\p{N}_]|[.,]\\d)`, 'iu'), 'a card or batch number'],
  [/(?:^|[\s(])#\d+\b/, 'a card number'],
  [new RegExp(`(?:^|[\\s(])#${ALIAS}\\d+\\b`), 'a card number'],
  [/\b[BVQLPDRXC]\d+\b/, 'a label such as B12 or V3'],
  [new RegExp(`\\b(?:${ALIAS_LABELS})\\d+\\b`), 'a label such as B12 or V3'],
  [/\b[\w-]+\.(?:mjs|cjs|js|jsx|ts|tsx|json|md|py|sh|ya?ml|html|css|toml|lock)\b/i, 'a file name'],
  [/(?:^|\s)--[a-z]/i, 'a command flag'],
  [() => new RegExp(`\\bminions\\s+(?:${Object.keys(COMMANDS).sort((x, y) => y.length - x.length).join('|')})\\b`), 'a command'],
  [/\b(?:git\s+(?:push|pull|commit|merge|rebase|checkout|switch|clone|fetch|stash|reset|revert|log|status|branch|worktree|diff|add|tag|cherry-pick)|(?:npm|npx|pnpm|yarn|node|gh|docker|devcontainer|curl)\s+(?:-{0,2}[a-z][\w.-]*))\b/, 'a command'],
  [/\b[a-z][a-z0-9_-]*(?:\.[a-z0-9_-]+)+\b/, 'a setting name', (t) => !!keySpec(t)],
  [/\b[A-Za-z_$][\w$]*\((?:\)|(?!(?:s|es|ies|ren|en|i|y|e|a|zy|cy|owie|om|ach|ami)\))[\w$]+[,)])/, 'a function call'],
];

let compiled = null;
const jargonRules = () => (compiled ??= JARGON.map(([re, what, keep]) => {
  const r = typeof re === 'function' ? re() : re;
  return { re: new RegExp(r.source, r.flags.includes('g') ? r.flags : `${r.flags}g`), what, keep: keep ?? (() => true) };
}));

// every word an agent would write and the owner could not read, each once, in the order it stands in the text
export function jargonHits(text) {
  const hits = [];
  for (const { re, what, keep } of jargonRules()) {
    re.lastIndex = 0;
    for (const m of String(text).matchAll(re)) {
      const said = m[0].trim();
      const from = m.index + m[0].indexOf(said);
      const to = from + said.length;
      if (!said || !keep(said)) continue;
      if (hits.some((h) => from < h.to && h.from < to)) continue;
      hits.push({ what, said, from, to });
    }
  }
  return hits.sort((x, y) => x.from - y.from);
}

export function jargonProblem(text) {
  const hits = jargonHits(text);
  if (!hits.length) return null;
  return `it holds ${hits.map((h) => `${h.what} ("${h.said}")`).join(', ')}: the owner reads it, not an agent`;
}

export function plainProblem(text) {
  if (text == null || !String(text).trim()) return 'it is missing';
  if (typeof text !== 'string') return 'it is not one string';
  if (!hasWords(text)) return 'it holds no letter or digit';
  if (text.length > 500) return `it is ${text.length} characters: keep it to three sentences`;
  return jargonProblem(text);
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
  works working doesn't don't it's i'm give take get gets move send try think know like done thanks thank right everything something nothing anything
  myself yourself itself ourselves themselves its own gets got very whose whether once another such many much few most everyone someone nobody can't won't isn't aren't wasn't didn't`.split(/\s+/));
const SHARED = new Set(`a an i to in on as do no go so me we my by it is are be of or for has have at all one can let must not but just up out off over under
  will was see set put run any too open show fix ship start stop still update card cards`.split(/\s+/));

// NOT_ENGLISH holds words of the languages an owner most often writes in, typed without their accents, that are not English words: a sentence with none of ENGLISH reads as English only without any of them.
const NOT_ENGLISH = new Set(`nie jest sie na w z ze za od jak tak tam juz tez tego tej ktory ktora ktore jutro jutra dzis dzisiaj bylo byc byl byla sa musi musisz mozna moze gdy kiedy
  tylko wiec oraz lub albo dla przy nad bez jako sobie mnie jej wam wy oni ona ono zrob zrobic zrobimy zrobi dodaj usun zmien popraw napraw sprawdz pokaz daj wez odpal zostaw niech tutaj
  der das und ist nicht ein eine einen einem ich du wir ihr sie es mit von zu auf fur bitte aber oder auch noch schon nur wie wenn dann dass des zum zur kein keine sehr jetzt
  alles nichts geht gibt lass lassen passt mach macht machen nach wird sind habe haben kann muss soll sollte wieder weiter het een niet en ik je wij zij maar ook nog wel geen voor naar zijn wordt moet deze dit kun kunnen graag maak maken
  har jeg og ikke det skal vil hvad brug att och inte jag ska gjort le la les une un pas avec dans sur ce cette qui que il elle nous vous ils mais ou oui faire fais merci rien
  los las por para una uno nada todo del pero muy esto esta este hacer haz gracias gli che di sono questo fai grazie uma nao isso obrigado voce fazer faz`.split(/\s+/));

const QUOTED = /"[^"]*"|“[^”]*”|„[^”“"]*[”“"]|«[^»]*»|`[^`]*`/g;

export function readsEnglish(said) {
  const wordsOf = (text) => text.normalize('NFC').toLowerCase().replace(/’/g, '\'').match(/\p{L}[\p{L}\p{M}']*/gu) ?? [];
  const own = wordsOf(said.replace(QUOTED, ' '));
  const words = own.length ? own : wordsOf(said);
  if (!words.length) return true;
  const sure = words.filter((w) => ENGLISH.has(w) || /[a-z](?:n't|'re|'ll|'ve)$/.test(w)).length;
  const hits = sure + words.filter((w) => SHARED.has(w)).length;
  const foreign = words.filter((w) => /[^a-z']/.test(w)).length;
  if (sure > 0) return hits * 4 >= words.length && hits >= foreign * 2;
  return !foreign && hits * 4 >= words.length && !words.some((w) => NOT_ENGLISH.has(w) || /rz|sz|cz/.test(w));
}

export function ownerReadsEnglish(b) {
  const said = ownerSample(b);
  return !said || readsEnglish(said);
}

export function plainHowLine(b, what = 'A card you file', { stranger = false } = {}) {
  const s = ownerSample(b);
  return `${what} carries "plain": ${stranger ? PLAIN_HOW.replace(/; no file.*$/, '') : PLAIN_HOW}.${s ? ` His words: "${s}".` : ''}`;
}

export function openPlainCall(ctx, cardId) {
  const b = ctx.board();
  const card = b.cards.get(cardId);
  if (!card || card.plain || b.column(card) === 'ideas') return;
  ctx.append([{ do: 'lead.open', no: NEXT, situation: 'plain', ref: card.id }]);
}

// what goes into a repository carries no sign of the board; the tool's own repository is the tool, and it may name it
export const NO_TRACE = 'Nothing you write into the repository names Minions, a board label (B12, P12) or a card number: no code, comment, test, file, commit message, branch or pull request; the Minions repository itself is the one exception.';
