import fs from 'node:fs';
import { cut } from './util.mjs';

const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
function t3(o) {
  if (!['threadId', 'runId', 'status', 'reply', 'error'].some((k) => k in o)) return [['other', '', '']];
  if ((str(o.runId) || str(o.threadId)) && ['running', 'waiting'].includes(str(o.status)) && !str(o.reply) && !o.error) return [['other', `${str(o.runId) ? `run ${o.runId}` : `thread ${o.threadId}`} · ${o.status}`, '']];
  const error = str(o.error) || str(o.error?.message);
  const title = [str(o.status), str(o.threadId) ? `thread ${o.threadId}` : ''].filter(Boolean).join(' · ');
  return [['ends', title, str(o.reply) || error]];
}

const READERS = { 't3-json': t3 };

function parses(text) {
  try {
    return obj(JSON.parse(text));
  } catch {
    return false;
  }
}

function objectEnd(lines, i) {
  let buf = lines[i];
  for (let j = i + 1; j < lines.length; j++) {
    buf += '\n' + lines[j];
    if (parses(buf)) return { end: j, raw: buf };
  }
  return null;
}

export const OUTPUTS = [...Object.keys(READERS), 'text'];

function readLine(reader, raw, line) {
  const read = READERS[reader];
  const message = ([kind, title, text, service]) => ({ line, kind, title, text, raw, service: !!service });
  if (!read) return [message(['other', '', raw])];
  if (!raw.trim()) return [];
  try {
    const o = JSON.parse(raw);
    if (obj(o)) return read(o).map(([kind, title, text, service]) => message(kind === 'other' && !title && !text ? [kind, title, raw, service] : [kind, title, text, service]));
  } catch {}
  return [message(['other', '', raw])];
}

export function readMessages(reader, text) {
  const lines = String(text ?? '').split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  const items = [];
  for (let i = 0; i < lines.length; i++) {
    let end = i;
    let found;
    if (READERS[reader] && lines[i].trim().startsWith('{') && !parses(lines[i])) {
      const whole = objectEnd(lines, i);
      if (whole) {
        end = whole.end;
        found = readLine(reader, whole.raw, end + 1);
      }
    }
    found = found ?? readLine(reader, lines[i], i + 1);
    items.push(...found);
    i = end;
  }
  return { items };
}

export function printMessage(m) {
  if (m.kind === 'other' && !m.title) return [m.text];
  const body = m.text.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  const shown = body.slice(0, 2).map((l) => cut(l, 200));
  if (body.length > 2) shown[1] = `${cut(shown[1], 199)} …`;
  const head = [m.title, shown[0]].filter(Boolean).join(' · ');
  return [head ? `${m.kind}: ${head}` : m.kind, ...shown.slice(1).map((l) => `  ${l}`)];
}

export function lastLine(file, reader = 'text') {
  if (READERS[reader]) return null;
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    // one line can hold a whole file an agent read, so the window grows until it reaches a whole line with text
    for (let window = 64 * 1024; ; window *= 8) {
      const len = Math.min(size, window);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      const lines = buf.toString('utf8').split(/\r?\n/);
      if (len < size) lines.shift();
      const said = lines.map((l) => l.trim()).filter(Boolean).pop();
      if (said) return cut(said, 160);
      if (len === size || window >= 4 * 1024 * 1024) return null;
    }
  } catch {
    return null;
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}
