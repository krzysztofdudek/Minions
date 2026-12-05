import { plainProblem, ownerSample } from './plain.mjs';
import { cut } from './util.mjs';
import { actJson, actText } from './optacts.mjs';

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

const opt = (choice, leads) => ({ choice, leads });

const BUDGET = {
  en: { agents: 'helpers started', tokens: 'model use', usd: 'spending' },
  pl: {
    agents: 'Dzisiejszy limit uruchomień pomocników',
    tokens: 'Dzisiejszy limit zużycia modelu',
    usd: 'Dzisiejszy limit wydatków',
  },
};

export function budgetQuestion(lang, kind) {
  if (lang === 'pl') {
    return {
      text: `${BUDGET.pl[kind]} jest wyczerpany: podnieść go czy poczekać do jutra?`,
      context: 'Dopóki limit obowiązuje, dziś nie rusza żaden nowy pomocnik, więc gotowa praca czeka do jutra. Ten limit ustawiłeś, żeby pilnować kosztu dnia.',
      options: [opt('podnieść limit', 'pomocnicy ruszają jeszcze dziś, a dzień kosztuje więcej'), opt('poczekać do jutra', 'praca idzie dalej jutro, a dziś nic więcej nie kosztuje')],
      recommend: 2,
      because: 'to limit, który sam ustawiłeś na dzień, a jeden dzień czekania niczego nie psuje',
      meanwhile: 2,
    };
  }
  return {
    text: `Today's limit on ${BUDGET.en[kind]} is reached: raise it, or wait for tomorrow?`,
    context: 'While the limit holds, no new helper starts today, so work that is ready waits until tomorrow. You set this limit to keep the cost of a day in check.',
    options: [opt('raise the limit', 'helpers start again today, and the day costs more'), opt('wait for tomorrow', 'the work goes on tomorrow, and today costs nothing more')],
    recommend: 2,
    because: 'the limit is what you chose for a day, and waiting one day loses nothing',
    meanwhile: 2,
  };
}

const BUDGET_BEFORE = (kind) => [`the daily budget of ${kind} is used: raise it or wait for tomorrow`];

export function budgetTexts(kind) {
  return [...LANGS.map((l) => budgetQuestion(l, kind).text), ...BUDGET_BEFORE(kind)];
}

const JOBS = {
  en: { worker: 'to do a piece of work', reviewer: 'to check finished work', lead: 'to make a decision', visit: 'to look after work offered as a pull request' },
  pl: { worker: 'do wykonania pracy', reviewer: 'do sprawdzenia gotowej pracy', lead: 'do podjęcia decyzji', visit: 'do dopilnowania pracy czekającej na włączenie' },
};

export function cannotStartQuestion(lang, role, cards) {
  if (lang === 'pl') {
    return {
      text: `Nie udało się uruchomić pomocnika ${JOBS.pl[role]}, więc ta praca czeka: naprawić uruchamianie pomocników na tym komputerze czy zostawić ją tak?`,
      context: `Narzędzie próbowało uruchomić pomocnika na tym komputerze i się nie udało, więc praca, do której miał ruszyć, stoi.${about(lang, cards)}`,
      options: [opt('naprawić', 'ktoś sprawdza, jak uruchamiani są tu pomocnicy, a praca rusza, gdy to działa'), opt('zostawić', 'praca czeka, aż do niej wrócisz')],
      recommend: 1,
      because: 'do tego czasu ta praca stoi w miejscu',
      meanwhile: 2,
    };
  }
  return {
    text: `A helper ${JOBS.en[role]} could not be started, so that work waits: repair how helpers start on this machine, or leave it waiting?`,
    context: `The tool tried to start a helper on this machine and it failed, so the work it was meant for stands still.${about(lang, cards)}`,
    options: [opt('repair it', 'someone looks at how helpers are started here, and the work goes on once they start'), opt('leave it waiting', 'the work stays where it is until you come back to it')],
    recommend: 1,
    because: 'until helpers start again, that work stands still',
    meanwhile: 2,
  };
}

const DECISIONS = {
  en: {
    stuck: (why) => ({
      text: 'Work stopped on a question its worker cannot answer: will you answer it, or drop that work?',
      context: `The work waits until the question is settled, and ${why}.`,
      options: [opt('answer it', 'you give the answer, and the work goes on with it'), opt('drop the work', 'it leaves the board, and nobody works on it')],
      recommend: 1,
      because: 'only an answer lets the work go on',
    }),
    escalated: (why) => ({
      text: 'Work failed several times: try again another way, split it into smaller pieces, or leave it?',
      context: `It came back unfinished each time, and ${why}.`,
      options: [opt('try another way', 'a new worker starts it again with a different approach'), opt('split it', 'it is cut into smaller pieces that are worked one by one'), opt('leave it', 'it stays unfinished until you come back to it')],
      recommend: 2,
      because: 'smaller pieces fail less often and show sooner where it goes wrong',
      meanwhile: 3,
    }),
    stalled: (why) => ({
      text: 'The check of finished work ended several times without a result: check it again, or drop that work?',
      context: `Meanwhile that work goes no further, and ${why}.`,
      options: [opt('check it again', 'a new check starts, and the work lands if it passes'), opt('drop it', 'the work is thrown away and leaves the board'), opt('leave it unchecked', 'the work stays finished but does not land')],
      recommend: 1,
      because: 'the work is finished, and only the check stands between it and landing',
      meanwhile: 3,
    }),
    shape: (why) => ({
      text: 'Accepted work does not say yet how to tell that it is done: will you say it, or should a helper do it?',
      context: `Work does not start before it says what has to be true when it is done, and ${why}.`,
      options: [opt('I will say it', 'you write what has to be true for each piece, and work starts after that'), opt('a helper does it', 'a helper is set up to write it, and work starts once it has'), opt('leave it for now', 'that work does not start')],
      recommend: 2,
      because: 'it spares your time, and you can still correct what it writes',
      meanwhile: 3,
    }),
  },
  pl: {
    stuck: (why) => ({
      text: 'Praca stanęła na pytaniu, na które wykonawca sam nie odpowie: odpowiesz na nie czy porzucić tę pracę?',
      context: `Praca czeka, aż to się rozstrzygnie, a ${why}.`,
      options: [opt('odpowiem', 'podajesz odpowiedź i praca idzie z nią dalej'), opt('porzucić', 'praca znika z tablicy i nikt jej nie robi')],
      recommend: 1,
      because: 'tylko odpowiedź pozwala pracy ruszyć dalej',
    }),
    escalated: (why) => ({
      text: 'Praca kilka razy się nie powiodła: spróbować inaczej, podzielić na mniejsze części czy zostawić?',
      context: `Za każdym razem wracała nieskończona, a ${why}.`,
      options: [opt('spróbować inaczej', 'nowy wykonawca zaczyna ją od nowa innym sposobem'), opt('podzielić', 'praca zostaje pocięta na mniejsze części robione po kolei'), opt('zostawić', 'praca zostaje nieskończona, aż do niej wrócisz')],
      recommend: 2,
      because: 'mniejsze części rzadziej się nie udają i szybciej pokazują, co idzie źle',
      meanwhile: 3,
    }),
    stalled: (why) => ({
      text: 'Sprawdzenie gotowej pracy kilka razy skończyło się bez wyniku: sprawdzić jeszcze raz czy ją porzucić?',
      context: `Do tego czasu ta praca nie idzie dalej, a ${why}.`,
      options: [opt('sprawdzić jeszcze raz', 'rusza nowe sprawdzenie, a praca wchodzi, jeśli przejdzie'), opt('porzucić', 'praca zostaje wyrzucona i znika z tablicy'), opt('zostawić niesprawdzoną', 'praca zostaje gotowa, ale nie wchodzi')],
      recommend: 1,
      because: 'praca jest gotowa i od włączenia dzieli ją tylko sprawdzenie',
      meanwhile: 3,
    }),
    shape: (why) => ({
      text: 'Przyjęte zadania nie mówią jeszcze, po czym poznać, że są zrobione: napiszesz to sam czy ustawić pomocnika, który to zrobi?',
      context: `Praca nie rusza, zanim nie powie, co ma być prawdą, gdy jest zrobiona, a ${why}.`,
      options: [opt('napiszę sam', 'piszesz, co ma być prawdą dla każdego zadania, i potem rusza praca'), opt('pomocnik', 'pomocnik dostaje to do napisania, a praca rusza, gdy skończy'), opt('na razie zostawić', 'ta praca nie rusza')],
      recommend: 2,
      because: 'oszczędza to twój czas, a to, co napisze, nadal możesz poprawić',
      meanwhile: 3,
    }),
  },
};

function workerAsked(lang, asked) {
  if (asked == null || !String(asked).trim()) return '';
  const said = cut(String(asked).replace(/\s+/g, ' ').replace(/"/g, "'").trim(), 200);
  const end = /[.?!…]$/.test(said) ? '' : '.';
  if (!plainProblem(said) && !/[$\\]/.test(said)) return lang === 'pl' ? ` Wykonawca pyta: „${said}”${end}` : ` The worker asks: “${said}”${end}`;
  return lang === 'pl'
    ? ' Wykonawca zapisał swoje pytanie technicznym językiem, więc nie jest tu powtórzone: jest zapisane przy tym pytaniu, w części dla pomocników, i każdy pomocnik na tablicy może Ci je odczytać.'
    : ' The worker wrote its question in technical words, so it is not repeated here: it is kept with this question, in the part for helpers, and any helper on the board can read it out to you.';
}

export function decisionQuestion(lang, situation, { runner, tries, asked }, cards) {
  const why = lang === 'pl'
    ? (runner ? `pomocnik od takich decyzji kończył ${times(lang, tries)} bez decyzji` : 'nikt nie jest ustawiony, żeby zdecydować za Ciebie')
    : (runner ? `the helper for such decisions ended ${times(lang, tries)} without one` : 'nobody is set up to decide it in your place');
  const q = DECISIONS[lang][situation](why);
  const worker = situation === 'stuck' ? workerAsked(lang, asked) : '';
  return { ...q, context: `${q.context}${worker}${about(lang, cards)}` };
}

export function takeoverQuestion(b, batch, lang = ownerLang(b)) {
  const n = batch.takeovers.length;
  const cards = b.cardsOf(batch.active);
  if (lang === 'pl') {
    const came = n ? `Praca wróciła po tym, jak ${times(lang, n)} przeszła do nowego wykonawcy, a więcej prób nie wolno` : 'Praca wróciła, a przekazanie jej nowemu wykonawcy nie jest dozwolone';
    return {
      text: `${came}: porzucić ją czy pozwolić na więcej prób i przekazać ją jeszcze raz?`,
      context: `${n ? 'Każdy, kto ją przejął, oddał ją nieskończoną, a dalsze przekazanie wymaga twojej zgody.' : 'Przekazywanie pracy nowemu wykonawcy jest tu wyłączone, więc praca czeka na Ciebie.'}${about(lang, cards)}`,
      options: [opt('porzucić', 'praca znika z tablicy i nikt jej nie robi'), opt('pozwolić na więcej prób', 'nowy wykonawca przejmuje ją i zaczyna od miejsca, w którym stoi')],
      recommend: 2,
      because: 'praca jest już zaczęta, a nowy wykonawca często kończy to, czego poprzedni nie zdołali',
    };
  }
  const came = n ? `Work came back after being handed to a new worker ${times(lang, n)}, the most allowed` : 'Work came back, and handing it to a new worker is not allowed';
  return {
    text: `${came}: drop it, or allow more tries and hand it over again?`,
    context: `${n ? 'Each worker who took it over sent it back unfinished, and no further handover is allowed without you.' : 'Handing work to a new worker is switched off here, so the work waits for you.'}${about(lang, cards)}`,
    options: [opt('drop it', 'it leaves the board, and nobody works on it'), opt('allow more tries', 'a new worker takes it over from where it stands')],
    recommend: 2,
    because: 'the work is under way, and a fresh worker often finishes what the earlier ones could not',
  };
}


export const PARTS_HOW = 'a question to the owner has five parts: the question, ending with one question mark; --context, what he needs to know to answer it; two to four --option "<choice> => <what it leads to>"; --recommend <n> with --because, the option you advise and why; and what happens meanwhile, exactly one of --meanwhile <n> (the work goes on with that option), --blocks <cards or references> (they wait) or --nothing-waits';

export const PARTS_TEXT = 'five parts: the question, ending with one question mark; its context, what he needs to know to answer; two to four options, each with what it leads to; the option you recommend and why; and what happens meanwhile: the work goes on with one option, named cards wait, or nothing waits';

export const WHOSE_HOW = 'ask him only what he can decide from knowing the product alone; what needs the code, the tool or the board to answer is yours or the lead\'s';

export function splitOption(raw) {
  if (raw && typeof raw === 'object') return { choice: String(raw.choice ?? '').trim(), leads: raw.leads == null ? null : String(raw.leads).trim() || null, ...(raw.act && typeof raw.act === 'object' ? { act: raw.act } : {}) };
  const s = String(raw ?? '');
  const i = s.indexOf('=>');
  if (i < 0) return { choice: s.trim(), leads: null };
  return { choice: s.slice(0, i).trim(), leads: s.slice(i + 2).trim() || null };
}

export function waitsOf(p) {
  const given = [p.meanwhile != null ? 'option' : null, p.held ? 'held' : null, p.nothing ? 'nothing' : null].filter(Boolean);
  return given;
}

export function partsProblem(p) {
  const text = String(p.text ?? '').trim();
  const say = (part, problem) => ({ part, problem });
  if (!text) return say('the question', 'it is missing');
  const q = plainProblem(text);
  if (q) return say('the question', q);
  if (!text.endsWith('?')) return say('the question', 'it does not end with a question mark: ask one thing, as a question');
  if ((text.match(/\?/g) ?? []).length > 1) return say('the question', 'it holds two questions: ask one at a time');
  if (p.context == null || !String(p.context).trim()) return say('the context', 'it is missing: say what he needs to know to answer');
  const c = plainProblem(p.context);
  if (c) return say('the context', c);
  const options = p.options ?? [];
  if (options.length < 2) return say('the number of options', `there ${options.length === 1 ? 'is one' : `are ${options.length}`}: give two to four`);
  if (options.length > 4) return say('the number of options', `there are ${options.length}: give two to four`);
  for (const [i, o] of options.entries()) {
    if (!o.choice) return say(`option ${i + 1}`, 'it has no choice before =>');
    const pc = plainProblem(o.choice);
    if (pc) return say(`option ${i + 1}`, pc);
    if (!o.leads) return say(`option ${i + 1}`, 'it does not say what it leads to: write "<choice> => <what it leads to>"');
    const pl = plainProblem(o.leads);
    if (pl) return say(`option ${i + 1}`, pl);
  }
  if (p.recommend == null || p.recommend === '') return say('the recommendation', 'it is missing: --recommend <n> names the option you advise');
  const r = Number(p.recommend);
  if (!Number.isInteger(r) || r < 1 || r > options.length) return say('the recommendation', `it is ${p.recommend}: name an option from 1 to ${options.length}`);
  if (p.because == null || !String(p.because).trim()) return say('the reason', 'it is missing: --because says why you advise that option');
  const bc = plainProblem(p.because);
  if (bc) return say('the reason', bc);
  const waits = waitsOf(p);
  if (!waits.length) return say('what happens meanwhile', 'it is not said: give one of --meanwhile <n>, --blocks <cards or references> or --nothing-waits');
  if (waits.length > 1) return say('what happens meanwhile', 'it is said more than once: give only one of --meanwhile <n>, --blocks <cards or references> or --nothing-waits');
  if (p.meanwhile != null) {
    const m = Number(p.meanwhile);
    if (!Number.isInteger(m) || m < 1 || m > options.length) return say('what happens meanwhile', `--meanwhile is ${p.meanwhile}: name an option from 1 to ${options.length}`);
  }
  return null;
}

export function partsComplete(q) {
  return !!(q.context && q.options.length >= 2 && q.options.length <= 4 && q.leads.every(Boolean) && q.recommend && q.because && q.waits);
}

export function partsJson(b, q) {
  return {
    question: q.text,
    context: q.context,
    options: q.options.map((choice, i) => ({ choice, leads: q.leads[i] ?? null, act: actJson(b, q.acts?.[i]) })),
    recommend: q.recommend,
    because: q.because,
    waits: q.waits === 'option' ? { kind: 'meanwhile', option: q.meanwhile, choice: q.options[q.meanwhile - 1] ?? null }
      : q.waits === 'held' ? { kind: 'held', refs: q.refs, cards: b.heldCards(q).map((c) => c.no) }
      : q.waits === 'nothing' ? { kind: 'nothing' } : null,
    look: q.look,
    complete: partsComplete(q),
  };
}

export function waitsText(b, q) {
  if (q.waits === 'option') return `meanwhile the work goes on with option ${q.meanwhile}: ${q.options[q.meanwhile - 1]}`;
  if (q.waits === 'held') {
    const cards = b.heldCards(q).map((c) => c.no);
    const named = [cards.length ? `${cards.length === 1 ? 'card' : 'cards'} ${cards.join(' ')}` : null, q.refs.length ? q.refs.join(' ') : null].filter(Boolean);
    if (!named.length) return 'meanwhile nothing waits';
    return `meanwhile ${named.join(' and ')} wait${cards.length + q.refs.length === 1 ? 's' : ''}`;
  }
  if (q.waits === 'nothing') return 'nothing waits for the answer';
  return null;
}

export function partsLines(b, q) {
  const out = [];
  if (q.context) out.push(`context: ${q.context}`);
  q.options.forEach((o, i) => out.push(`option ${i + 1}: ${o}${q.leads[i] ? ` => ${q.leads[i]}` : ''}${q.acts?.[i] ? ` · picking it ${actText(b, q.acts[i])}` : ''}`));
  if (q.recommend) out.push(`recommended: option ${q.recommend}${q.because ? `, because ${q.because}` : ''}`);
  const w = waitsText(b, q);
  if (w) out.push(w);
  if (q.look.length) out.push(`to look at: ${q.look.map((l) => l.url ?? `exhibit ${l.exhibit}`).join(' · ')}`);
  return out;
}

export function askCommand(ctx, p, extra = []) {
  const qt = (s) => '"' + String(s).replace(/(["\\$`])/g, '\\$1') + '"';
  const parts = ['ask', qt(p.text || '<the question>?')];
  parts.push('--context', qt(p.context || '<what he needs to know to answer>'));
  const opts = [...(p.options ?? [])];
  while (opts.length < 2) opts.push({ choice: '', leads: null });
  for (const o of opts) parts.push('--option', qt(`${o.choice || '<choice>'} => ${o.leads || '<what it leads to>'}`));
  parts.push('--recommend', p.recommend != null && p.recommend !== '' ? String(p.recommend) : '<n>');
  parts.push('--because', qt(p.because || '<why you advise it>'));
  if (p.meanwhile != null) parts.push('--meanwhile', String(p.meanwhile));
  if (p.held) parts.push('--blocks', p.held);
  if (p.nothing) parts.push('--nothing-waits');
  if (!waitsOf(p).length) parts.push('--meanwhile <n>|--blocks <cards or references>|--nothing-waits');
  for (const l of p.look ?? []) parts.push('--look', qt(l));
  for (const x of p.actSpecs ?? []) parts.push('--act', qt(x));
  parts.push(...extra);
  return ctx.cmd(parts.join(' '));
}

export function partsEvent(p) {
  const options = (p.options ?? []).map(splitOption).map((o, i) => (p.acts?.[i] ? { ...o, act: p.acts[i] } : o));
  const meanwhile = p.meanwhile != null && p.meanwhile !== '' ? Number(p.meanwhile) : undefined;
  const waits = meanwhile != null ? 'option' : p.held ? 'held' : p.nothing ? 'nothing' : undefined;
  return {
    text: p.text,
    context: p.context || undefined,
    options: options.length ? options : undefined,
    recommend: p.recommend != null && p.recommend !== '' ? Number(p.recommend) : undefined,
    because: p.because || undefined,
    waits,
    meanwhile,
    default: meanwhile != null ? options[meanwhile - 1]?.choice : undefined,
    look: p.look?.length ? p.look : undefined,
  };
}
