const FIELDS = ['calls', 'callW', 'callR', 'refused', 'other', 'otherW', 'otherR', 'files', 'filesW', 'promptW', 'promptR', 'msgW', 'msgR', 'sessions'];

export class Meter {
  constructor(roles) {
    this.roles = {};
    for (const r of roles) this.role(r);
    this.log = [];
    this.keepLog = false;
  }

  role(name) {
    if (!this.roles[name]) this.roles[name] = Object.fromEntries(FIELDS.map((f) => [f, 0]));
    return this.roles[name];
  }

  note(role, kind, written, read) {
    if (this.keepLog) this.log.push({ role, kind, written, read });
  }

  call(role, written, read, { refused = false } = {}) {
    const r = this.role(role);
    r.calls++;
    if (refused) r.refused++;
    r.callW += written.length;
    r.callR += read.length;
    this.note(role, 'call', written, read);
  }

  other(role, written, read) {
    const r = this.role(role);
    r.other++;
    r.otherW += written.length;
    r.otherR += read.length;
    this.note(role, 'other', written, read);
  }

  file(role, filePath, content) {
    const r = this.role(role);
    r.files++;
    r.filesW += filePath.length + content.length;
    this.note(role, 'file', `${filePath}\n${content}`, '');
  }

  spawn(from, to, prompt) {
    this.role(from).promptW += prompt.length;
    const t = this.role(to);
    t.promptR += prompt.length;
    t.sessions++;
    this.note(from, 'spawn', prompt, '');
  }

  message(from, to, text) {
    this.role(from).msgW += text.length;
    this.role(to).msgR += text.length;
    this.note(from, `message to ${to}`, text, '');
  }

  totals() {
    const out = {};
    for (const [name, r] of Object.entries(this.roles)) {
      out[name] = { ...r, written: r.callW + r.otherW + r.filesW + r.promptW + r.msgW, read: r.callR + r.otherR + r.promptR + r.msgR };
    }
    const all = Object.fromEntries(FIELDS.map((f) => [f, 0]));
    all.written = 0;
    all.read = 0;
    for (const r of Object.values(out)) for (const k of Object.keys(all)) all[k] += r[k];
    out.all = all;
    return out;
  }
}

export function quoteArg(a) {
  const s = String(a);
  if (s !== '' && /^[A-Za-z0-9_\-./:=,@{}+]+$/.test(s)) return s;
  return `"${s.replace(/(["\\$`])/g, '\\$1')}"`;
}

export function commandLine(words) {
  return words.map(quoteArg).join(' ');
}
