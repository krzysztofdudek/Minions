import { plainProblem, ownerSample } from './plain.mjs';
import { cut } from './util.mjs';

const POLISH_LETTER = /[ąćęłńśźż]/i;
const POLISH_WORDS = /(?<![\p{L}])(?:nie|jest|czy|jak|tak|dla|oraz|tylko|zrob)(?![\p{L}])/giu;

export const LANGS = ['en', 'pl'];

export function ownerLang(b) {
  const said = ownerSample(b) ?? String(b.ownerActs.findLast((e) => typeof e.words === 'string')?.words ?? '');
  return POLISH_LETTER.test(said) || (said.match(POLISH_WORDS)?.length ?? 0) >= 2 ? 'pl' : 'en';
}

const times = (lang, n) => (lang === 'pl' ? `${n} ${n === 1 ? 'raz' : 'razy'}` : `${n} ${n === 1 ? 'time' : 'times'}`);

function about(lang, cards) {
  const said = cards
    .map((c) => cut(String(c.plain ?? c.title ?? '').replace(/\s+/g, ' ').replace(/"/g, "'").trim(), 160))
    .find((s) => !plainProblem(s) && !/[$\\]/.test(s));
  if (!said) return '';
  const more = cards.length - 1;
  if (lang === 'pl') return ` Chodzi o: „${said}”${more ? ` (i jeszcze ${more})` : ''}`;
  return ` This is about: “${said}”${more ? ` (and ${more} more)` : ''}`;
}

const BUDGET = {
  agents: 'Dzisiejszy limit uruchomień pomocników',
  tokens: 'Dzisiejszy limit zużycia modelu',
  usd: 'Dzisiejszy limit wydatków',
};

export function budgetQuestion(lang, kind) {
  return lang === 'pl' ? `${BUDGET[kind]} jest wyczerpany: podnieść go czy poczekać do jutra?` : `the daily budget of ${kind} is used: raise it or wait for tomorrow`;
}

const JOBS = {
  en: { worker: 'to do a piece of work', reviewer: 'to check finished work', lead: 'to make a decision', visit: 'to look after work offered as a pull request' },
  pl: { worker: 'do wykonania pracy', reviewer: 'do sprawdzenia gotowej pracy', lead: 'do podjęcia decyzji', visit: 'do dopilnowania pracy czekającej na włączenie' },
};

export function cannotStartQuestion(lang, role, cards) {
  if (lang === 'pl') return `Nie udało się uruchomić pomocnika ${JOBS.pl[role]}, więc ta praca czeka. Czy ktoś ma naprawić sposób uruchamiania pomocników na tym komputerze, czy zostawić ją tak?${about(lang, cards)}`;
  return `A helper ${JOBS.en[role]} could not be started, so that work waits. Should someone repair how helpers are started on this machine, or should it be left waiting?${about(lang, cards)}`;
}

const DECISIONS = {
  en: {
    stuck: (why) => `Work stopped on a question that whoever does it cannot answer, and ${why}. How should it go on?`,
    escalated: (why) => `Work failed several times, and ${why}. Should it be tried again another way, split into smaller pieces, or left?`,
    stalled: (why) => `The check of finished work ended several times without a result, and ${why}. Meanwhile that work goes no further: check it again, or drop it?`,
    shape: (why) => `Accepted work does not say yet how to tell that it is done, and ${why}. Will you say what has to be true for each, or should a helper be set up to do it?`,
  },
  pl: {
    stuck: (why) => `Praca stanęła na pytaniu, na które wykonawca sam nie odpowie, a ${why}. Co dalej z tą pracą?`,
    escalated: (why) => `Praca kilka razy się nie powiodła, a ${why}. Spróbować inaczej, podzielić na mniejsze części czy zostawić?`,
    stalled: (why) => `Sprawdzenie gotowej pracy kilka razy skończyło się bez wyniku, a ${why}. Do tego czasu ta praca nie idzie dalej: sprawdzić jeszcze raz czy ją porzucić?`,
    shape: (why) => `Przyjęte zadania nie mówią jeszcze, po czym poznać, że są zrobione, a ${why}. Napiszesz to samodzielnie czy ustawić pomocnika, który to zrobi?`,
  },
};

export function decisionQuestion(lang, situation, { runner, tries }, cards) {
  const why = lang === 'pl'
    ? (runner ? `pomocnik od takich decyzji kończył ${times(lang, tries)} bez decyzji` : 'nikt nie jest ustawiony, żeby zdecydować za Ciebie')
    : (runner ? `the helper for such decisions ended ${times(lang, tries)} without one` : 'nobody is set up to decide it in your place');
  return `${DECISIONS[lang][situation](why)}${about(lang, cards)}`;
}

export function takeoverQuestion(b, batch, lang = ownerLang(b)) {
  const n = batch.takeovers.length;
  const cards = b.cardsOf(batch.active);
  if (lang === 'pl') {
    const came = n ? `Praca wróciła po tym, jak ${times(lang, n)} przeszła do nowego wykonawcy, a więcej prób nie wolno` : 'Praca wróciła, a przekazanie jej nowemu wykonawcy nie jest dozwolone';
    return `${came}: porzucić ją czy pozwolić na więcej prób i przekazać ją jeszcze raz?${about(lang, cards)}`;
  }
  const came = n ? `Work came back after being handed to a new worker ${times(lang, n)}, the most allowed` : 'Work came back, and handing it to a new worker is not allowed';
  return `${came}: drop it, or allow more tries and hand it over again?${about(lang, cards)}`;
}

export function driftDefault(lang) {
  return lang === 'pl' ? 'zostawić jak jest' : 'leave it';
}
