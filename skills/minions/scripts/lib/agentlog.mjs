import fs from 'node:fs';
import { cut } from './util.mjs';

export const LIMIT = 500;

const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const num = (v) => (Number.isFinite(v) ? v : 0);
const firstLine = (v) => cut(str(v).split('\n').map((l) => l.trim()).find(Boolean) ?? '', 200);

const tokens = (u) => `${num(u.input_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens)} in, ${num(u.output_tokens)} out`;

function toolText(input) {
  if (!obj(input)) return '';
  return [input.command, input.file_path, input.pattern, input.path, input.notebook_path, input.url, input.description].map(str).find(Boolean) ?? '';
}

function resultText(content) {
  if (Array.isArray(content)) return content.map((b) => str(b?.text)).filter(Boolean).join('\n');
  return str(content);
}

function claudeSaid(block) {
  if (block?.type === 'text') return str(block.text).trim() ? [['says', '', block.text]] : [];
  if (block?.type === 'tool_use') return [['does', str(block.name), toolText(block.input)]];
  if (block?.type === 'thinking' || block?.type === 'redacted_thinking') return [];
  return [['other', str(block?.type), '']];
}

function claudeGot(block) {
  if (block?.type === 'tool_result') return ['gets', '', firstLine(resultText(block.content))];
  return ['other', 'user', firstLine(block?.text)];
}

function claude(o) {
  const content = o.message?.content;
  if (o.type === 'assistant' && Array.isArray(content)) return content.flatMap(claudeSaid);
  if (o.type === 'user' && Array.isArray(content) && content.length) return content.map(claudeGot);
  if (o.type === 'result') {
    const figures = [
      Number.isFinite(o.duration_ms) ? `${Math.round(o.duration_ms / 1000)} s` : '',
      obj(o.usage) ? tokens(o.usage) : '',
      Number.isFinite(o.total_cost_usd) ? `$${Math.round(o.total_cost_usd * 10000) / 10000}` : '',
    ].filter(Boolean).join(' · ');
    return [['ends', figures, str(o.result) || str(o.subtype)]];
  }
  return [['other', str(o.type), str(o.subtype), true]];
}

const CODEX_SERVICE = new Set(['thread.started', 'turn.started', 'item.started', 'item.updated']);

function codex(o) {
  const item = obj(o.item) ? o.item : {};
  if (o.type === 'item.completed') {
    const type = str(item.type) || str(item.item_type);
    if (type === 'agent_message') return [['says', '', str(item.text)]];
    if (type === 'reasoning') return [];
    if (type === 'command_execution') {
      const output = firstLine(str(item.aggregated_output) || str(item.output));
      const does = ['does', 'command', str(item.command)];
      return output ? [does, ['gets', '', output]] : [does];
    }
    if (type === 'file_change') {
      const files = Array.isArray(item.changes) ? item.changes.map((c) => str(c?.path)).filter(Boolean).join(', ') : str(item.path);
      return [['does', 'file_change', files]];
    }
    return [['other', type || o.type, '']];
  }
  if (o.type === 'turn.completed') return [['ends', obj(o.usage) ? tokens({ input_tokens: o.usage.input_tokens, output_tokens: o.usage.output_tokens }) : '', '']];
  return [['other', str(o.type), firstLine(o.message) || firstLine(o.error?.message) || firstLine(item.command), CODEX_SERVICE.has(o.type)]];
}

function copilot(o) {
  return [['other', str(o.type) || str(o.event), firstLine([o.content, o.text, o.message].find((v) => str(v)))]];
}

function t3(o) {
  if (!['threadId', 'runId', 'status', 'reply', 'error'].some((k) => k in o)) return [['other', '', '']];
  if ((str(o.runId) || str(o.threadId)) && ['running', 'waiting'].includes(str(o.status)) && !str(o.reply) && !o.error) return [['other', `${str(o.runId) ? `run ${o.runId}` : `thread ${o.threadId}`} · ${o.status}`, '']];
  const error = str(o.error) || str(o.error?.message);
  const title = [str(o.status), str(o.threadId) ? `thread ${o.threadId}` : ''].filter(Boolean).join(' · ');
  return [['ends', title, str(o.reply) || error]];
}

const READERS = { 'claude-stream': claude, 'codex-jsonl': codex, 'copilot-jsonl': copilot, 't3-json': t3 };
const WHOLE = new Set(['t3-json']);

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

export function readLine(reader, raw, line) {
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

export function readMessages(reader, text, { after = 0, limit = Infinity, open = false } = {}) {
  const lines = String(text ?? '').split(/\r?\n/);
  // while the writer is alive, a line with no newline yet may be half of one: reading it would skip its rest for good
  if (open || lines[lines.length - 1] === '') lines.pop();
  const items = [];
  let i = after;
  let next = after;
  for (; i < lines.length; i++) {
    let end = i;
    let found;
    if (WHOLE.has(reader) && lines[i].trim().startsWith('{') && !parses(lines[i])) {
      const whole = objectEnd(lines, i);
      if (!whole && open) break;
      if (whole) {
        end = whole.end;
        found = readLine(reader, whole.raw, end + 1);
      }
    }
    found = found ?? readLine(reader, lines[i], i + 1);
    if (items.length && items.length + found.length > limit) break;
    for (const m of found.slice(0, limit)) items.push(m);
    i = end;
    next = i + 1;
  }
  return { next, items, more: i < lines.length };
}

export function printMessage(m) {
  if (m.kind === 'other' && !m.title) return [m.text];
  const body = m.text.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  const shown = body.slice(0, 2).map((l) => cut(l, 200));
  if (body.length > 2) shown[1] = `${cut(shown[1], 199)} …`;
  const head = [m.title, shown[0]].filter(Boolean).join(' · ');
  return [head ? `${m.kind}: ${head}` : m.kind, ...shown.slice(1).map((l) => `  ${l}`)];
}

function spoken(reader, lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!READERS[reader]) {
      if (lines[i].trim()) return lines[i].trim();
      continue;
    }
    const m = readLine(reader, lines[i], i + 1).reverse().find((x) => x.kind === 'says' || x.kind === 'does');
    const said = m ? firstLine(m.text) || m.title : '';
    if (said) return said;
  }
  return null;
}

export function lastLine(file, reader = 'text') {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    // one line of a stream can hold a whole file an agent read, so the window grows until it reaches something said
    for (let window = 64 * 1024; ; window *= 8) {
      const len = Math.min(size, window);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      const lines = buf.toString('utf8').split(/\r?\n/);
      if (len < size) lines.shift();
      const said = spoken(reader, lines);
      if (said) return cut(said, 160);
      if (len === size || window >= 4 * 1024 * 1024) return null;
    }
  } catch {
    return null;
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}
