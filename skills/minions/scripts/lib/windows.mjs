import { clockNow } from './clock.mjs';

const DAY = 24 * 60;
const TIME = /^(\d{1,2}):(\d{2})$/;

function minutes(text) {
  const m = TIME.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

const hhmm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

// "<from>-<to>" as two times of the day: the first is inside, the second outside; a first later than the second crosses midnight. null when it is not one
export function parseWindow(text) {
  const parts = String(text ?? '').trim().split('-');
  if (parts.length !== 2) return null;
  const from = minutes(parts[0].trim());
  const to = minutes(parts[1].trim());
  if (from == null || to == null) return null;
  return { from, to, text: `${hhmm(from)}-${hhmm(to)}` };
}

const minuteOfDay = (date) => date.getHours() * 60 + date.getMinutes();

function openAt(w, m) {
  return w.from < w.to ? m >= w.from && m < w.to : m >= w.from || m < w.to;
}

// the window is read in the local time of the machine that asks
export function windowOpen(text, date = clockNow()) {
  const w = parseWindow(text);
  return !w || openAt(w, minuteOfDay(date));
}

// the time of the day at which every one of these windows is open again, or null when they never are at once
export function opensAt(texts, date = clockNow()) {
  const ws = texts.map(parseWindow).filter(Boolean);
  const now = minuteOfDay(date);
  for (let i = 0; i < DAY; i++) {
    const m = (now + i) % DAY;
    if (ws.every((w) => openAt(w, m))) return hhmm(m);
  }
  return null;
}

// "its window, which opens at 23:00" for the holder and the plan; the windows named when there are several
export function shutText(shut, { whose = 'its' } = {}) {
  const opens = shut.opens ? `, which opens at ${shut.opens}` : ', which never opens while the others are shut';
  return `${whose} window${shut.windows.length > 1 ? 's' : ''}${opens}`;
}

export function windowsText(windows) {
  return windows.map((w) => `${w.window}${w.tag ? ` (tag ${w.tag})` : ''}`).join(' and ');
}
