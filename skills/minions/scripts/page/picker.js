(function () {
'use strict';
if (window.Picker) return;

const NARROW = 760;
const defs = new Map();
const P = { id: null, q: '', act: -1, sheet: false, touch: false, listKey: '', raf: 0 };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CHEV = '<svg class="pk-c" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3 4.5l3 3 3-3"/></svg>';

const css = `
.pk-t, .pk-o, .pk-b, .pk-chip { touch-action: manipulation; }
.pk-t { display: inline-flex; align-items: center; gap: 7px; height: 30px; max-width: 260px; min-width: 0; padding: 0 9px 0 11px; border-radius: 9px; border: 1px solid var(--lit); background: var(--panel2); color: var(--bone); font: 500 12.5px var(--sans); cursor: pointer; flex: 0 1 auto; white-space: nowrap; }
.pk-t:hover { border-color: var(--gold-dim); }
.pk-t[aria-expanded="true"] { border-color: var(--gold-dim); }
.pk-t .pk-l { color: var(--gray); flex: none; }
.pk-t .pk-v { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.pk-t.on .pk-v { color: var(--gold); }
.pk-t .pk-n { flex: none; display: inline-grid; place-items: center; min-width: 18px; height: 17px; padding: 0 5px; border-radius: 20px; background: var(--gold); color: var(--ink); font: 600 max(10.5px, var(--t-min, 0px)) var(--mono); }
.pk-c { width: 12px; height: 12px; flex: none; fill: none; stroke: var(--gray); stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.pk-t.wide { display: flex; width: 100%; max-width: none; height: 40px; }
.pk-t.wide .pk-v { flex: 1 1 auto; text-align: left; }
.pk-root { position: fixed; inset: 0; z-index: 90; display: none; }
.pk-root.on { display: block; }
.pk-back { position: absolute; inset: 0; background: transparent; }
.pk-root.sheet .pk-back { background: rgba(6,6,8,.62); }
.pk-p { position: absolute; display: flex; flex-direction: column; min-height: 0; background: var(--panel); border: 1px solid var(--lit); border-radius: 12px; box-shadow: 0 18px 50px rgba(0,0,0,.6); color: var(--bone); font: 14px/1.45 var(--sans); overflow: hidden; outline: none; }
.pk-root.sheet .pk-p { left: 0; right: 0; bottom: 0; top: auto !important; width: auto !important; border-radius: 16px 16px 0 0; padding-bottom: env(safe-area-inset-bottom); box-shadow: 0 -20px 60px rgba(0,0,0,.6); }
.pk-h { display: flex; align-items: center; gap: 8px; padding: 10px 10px 6px 14px; flex: none; }
.pk-h b { font-size: 14px; font-weight: 650; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pk-h .pk-cnt { font: 500 12px var(--mono); color: var(--gray); white-space: nowrap; }
.pk-h .pk-g { flex: 1 1 auto; }
.pk-b { display: inline-flex; align-items: center; justify-content: center; height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--lit); background: var(--panel2); color: var(--bone); font: 500 12.5px var(--sans); cursor: pointer; white-space: nowrap; }
.pk-b:hover { border-color: var(--gold-dim); }
.pk-b.quiet { background: none; border-color: transparent; color: var(--gray); }
.pk-b.quiet:hover { color: var(--bone); border-color: var(--lit); }
.pk-b[disabled] { opacity: .45; cursor: default; }
.pk-s { display: flex; align-items: center; gap: 8px; margin: 0 10px 8px; padding: 0 10px; height: 34px; border: 1px solid var(--lit); border-radius: 9px; background: var(--ink); flex: none; }
.pk-s:focus-within { border-color: var(--gold-dim); }
.pk-s svg { width: 14px; height: 14px; flex: none; fill: none; stroke: var(--gray); stroke-width: 2; stroke-linecap: round; }
.pk-s input { flex: 1 1 auto; min-width: 0; height: 100%; background: none; border: 0; outline: none; color: var(--bone); font: 13px var(--sans); }
.pk-s input::-webkit-search-cancel-button { display: none; }
.pk-chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 10px 8px; flex: none; max-height: 96px; overflow-y: auto; }
.pk-chips .pk-none { font-size: 12.5px; color: var(--gray); padding: 0 4px; }
.pk-chip { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; height: 26px; padding: 0 6px 0 10px; border-radius: 20px; border: 1px solid rgba(248,215,148,.5); background: rgba(248,215,148,.07); color: var(--gold); font: 500 12px var(--mono); cursor: pointer; }
.pk-chip span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pk-chip svg { width: 12px; height: 12px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
.pk-l { list-style: none; margin: 0; padding: 4px 6px 6px; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; flex: 1 1 auto; min-height: 0; border-top: 1px solid var(--border); -webkit-overflow-scrolling: touch; }
.pk-o { display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 5px 8px; border-radius: 8px; cursor: pointer; user-select: none; -webkit-user-select: none; }
.pk-o.act { background: var(--panel2); box-shadow: inset 0 0 0 1px var(--lit); }
.pk-o .pk-x { width: 16px; height: 16px; flex: none; border-radius: 4px; border: 1.5px solid var(--gray2, var(--gray)); display: grid; place-items: center; }
.pk-o.one .pk-x { border-radius: 50%; }
.pk-o[aria-selected="true"] .pk-x { border-color: var(--gold); background: var(--gold); }
.pk-o .pk-x svg { width: 11px; height: 11px; fill: none; stroke: var(--ink); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; visibility: hidden; }
.pk-o[aria-selected="true"] .pk-x svg { visibility: visible; }
.pk-o .pk-ot { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.pk-o .pk-ov { font-size: 13.5px; overflow-wrap: anywhere; }
.pk-o[aria-selected="true"] .pk-ov { color: var(--gold); }
.pk-o .pk-on { font-size: 12px; color: var(--gray); overflow-wrap: anywhere; }
.pk-o .pk-m { width: 34px; height: 3px; flex: none; border-radius: 2px; background: var(--border); overflow: hidden; }
.pk-o .pk-m i { display: block; height: 100%; background: var(--gold-dim); }
.pk-empty { padding: 14px 10px; font-size: 13px; color: var(--gray); }
@media (pointer: coarse) {
  .pk-t { min-height: 44px; min-width: 44px; }
  .pk-b { min-height: 44px; min-width: 44px; }
  .pk-chip { min-height: 44px; }
  .pk-s { height: 48px; }
  .pk-s input { font-size: 16px; }
  .pk-o { min-height: 48px; }
}
.pk-root.sheet .pk-o { min-height: 48px; }
.pk-root.sheet .pk-s input { font-size: 16px; }
`;

function spec(id) { const get = defs.get(id); return get ? get() : null; }
function chosen(sp) { return sp.multi ? (sp.value || []).slice() : sp.value == null || sp.value === '' ? [] : [sp.value]; }
function optionsOf(sp) {
  const list = (sp.options || []).slice();
  const have = new Set(list.map((o) => o.value));
  for (const v of chosen(sp)) if (!have.has(v)) list.push({ value: v, label: v, note: 'nothing carries it now' });
  return list;
}
function labelOf(sp, v) { const o = optionsOf(sp).find((x) => x.value === v); return o ? o.label : v; }
function summary(sp) {
  const vals = chosen(sp);
  if (!vals.length) return sp.all || 'All';
  return labelOf(sp, vals[0]) + (vals.length > 1 ? ' +' + (vals.length - 1) : '');
}
function fullSummary(sp) { const vals = chosen(sp); return vals.length ? vals.map((v) => labelOf(sp, v)).join(', ') : sp.all || 'All'; }
function useSearch(sp) { return sp.multi || (sp.options || []).length > 6; }

function trigger(id, cls) {
  const sp = spec(id);
  if (!sp) return '';
  const n = sp.multi ? chosen(sp).length : 0;
  return '<button type="button" class="pk-t' + (n ? ' on' : '') + (cls ? ' ' + cls : '') + '" data-pk="' + esc(id) + '" data-k="pk-' + esc(id) + '" aria-haspopup="dialog" aria-expanded="' + (P.id === id) + '" aria-label="' + esc(sp.label + ': ' + fullSummary(sp)) + '" title="' + esc(sp.label + ': ' + fullSummary(sp)) + '"><span class="pk-l">' + esc(sp.label) + '</span><span class="pk-v">' + esc(summary(sp)) + '</span>' + (n ? '<span class="pk-n" aria-hidden="true">' + n + '</span>' : '') + CHEV + '</button>';
}
function triggers(id) { return Array.from(document.querySelectorAll('[data-pk]')).filter((t) => t.getAttribute('data-pk') === id); }
function seen(el) { if (!el.isConnected || el.closest('[hidden]')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
function anchor(id) { const all = triggers(id); return all.find(seen) || all[0] || null; }
function refresh(id) {
  triggers(id).forEach((t) => {
    const cls = Array.from(t.classList).filter((c) => c !== 'pk-t' && c !== 'on').join(' ');
    const hadFocus = document.activeElement === t;
    const box = document.createElement('div');
    box.innerHTML = trigger(id, cls);
    const fresh = box.firstChild;
    t.replaceWith(fresh);
    if (hadFocus) fresh.focus({ preventScroll: true });
  });
}

let root = null, back = null, panel = null;
function style() {
  if (document.getElementById('pk-style')) return;
  const st = document.createElement('style');
  st.id = 'pk-style';
  st.textContent = css;
  document.head.appendChild(st);
}
function mount() {
  if (root) return;
  style();
  root = document.createElement('div');
  root.className = 'pk-root';
  root.innerHTML = '<div class="pk-back"></div><div class="pk-p" role="dialog" aria-modal="true" tabindex="-1"></div>';
  back = root.firstChild;
  panel = root.lastChild;
  document.body.appendChild(root);
  back.addEventListener('click', (e) => { e.preventDefault(); close(false); });
  panel.addEventListener('mousedown', (e) => {
    const inp = panel.querySelector('input');
    if (inp && document.activeElement === inp && e.target !== inp && e.target.closest('.pk-o, .pk-chip')) e.preventDefault();
  });
  panel.addEventListener('click', onPanelClick);
  panel.addEventListener('input', (e) => { if (e.target.matches('.pk-s input')) { P.q = e.target.value; P.act = -1; fill(); } });
  panel.addEventListener('keydown', onKey);
  new MutationObserver((recs) => { if (P.id && recs.some((r) => !root.contains(r.target))) schedule(); }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', (e) => { if (P.id && !root.contains(e.target)) schedule(); }, true);
  if (window.visualViewport) { visualViewport.addEventListener('resize', schedule); visualViewport.addEventListener('scroll', schedule); }
}

function schedule() { if (!P.id || P.raf) return; P.raf = requestAnimationFrame(() => { P.raf = 0; sync(); }); }
function sync() {
  if (!P.id) return;
  const t = anchor(P.id);
  if (!t || !spec(P.id)) { close(false); return; }
  triggers(P.id).forEach((x) => x.setAttribute('aria-expanded', 'true'));
  place();
  fill();
}

function open(id) {
  mount();
  if (P.id) close(false);
  if (!spec(id)) return;
  P.id = id; P.q = ''; P.act = -1; P.listKey = '';
  const sp = spec(id);
  panel.setAttribute('aria-label', sp.label);
  panel.innerHTML = '<div class="pk-h"><b>' + esc(sp.label) + '</b><span class="pk-cnt"></span><span class="pk-g"></span>' +
    (sp.multi ? '<button type="button" class="pk-b quiet pk-clear">Clear all</button>' : '') +
    '<button type="button" class="pk-b pk-done">Done</button></div>' +
    (useSearch(sp) ? '<label class="pk-s"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg><input type="search" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="pk-list" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Search ' + esc(sp.label.toLowerCase()) + '" aria-label="Search ' + esc(sp.label.toLowerCase()) + '"></label>' : '') +
    (sp.multi ? '<div class="pk-chips" aria-label="Chosen"></div>' : '') +
    '<ul class="pk-l" id="pk-list" role="listbox" aria-label="' + esc(sp.label) + '"' + (sp.multi ? ' aria-multiselectable="true"' : '') + '></ul>';
  root.classList.add('on');
  triggers(id).forEach((x) => x.setAttribute('aria-expanded', 'true'));
  place();
  fill();
  const inp = panel.querySelector('input');
  if (inp && !P.touch) inp.focus({ preventScroll: true });
  else panel.focus({ preventScroll: true });
}
function close(giveBack) {
  if (!P.id) return;
  const id = P.id;
  P.id = null; P.q = ''; P.listKey = '';
  if (P.raf) { cancelAnimationFrame(P.raf); P.raf = 0; }
  const hadFocus = root.contains(document.activeElement);
  root.classList.remove('on', 'sheet');
  panel.innerHTML = '';
  triggers(id).forEach((x) => x.setAttribute('aria-expanded', 'false'));
  if (giveBack || hadFocus) { const t = anchor(id); if (t) t.focus({ preventScroll: true }); }
}

function place() {
  const t = anchor(P.id);
  const vv = window.visualViewport;
  const vh = vv ? vv.height : innerHeight;
  const top0 = vv ? vv.offsetTop : 0;
  P.sheet = innerWidth < NARROW;
  root.classList.toggle('sheet', P.sheet);
  const s = panel.style;
  if (P.sheet) {
    s.left = ''; s.top = ''; s.width = '';
    s.bottom = Math.max(0, innerHeight - vh - top0) + 'px';
    s.maxHeight = Math.round(vh * 0.85) + 'px';
    return;
  }
  if (!t) return;
  const r = t.getBoundingClientRect();
  const w = Math.min(360, innerWidth - 16);
  s.width = w + 'px';
  s.left = Math.round(Math.max(8, Math.min(r.left, innerWidth - w - 8))) + 'px';
  const below = top0 + vh - r.bottom - 12;
  const above = r.top - top0 - 12;
  if (below >= 280 || below >= above) { s.top = Math.round(r.bottom + 6) + 'px'; s.bottom = ''; s.maxHeight = Math.max(160, Math.min(460, below)) + 'px'; }
  else { s.top = ''; s.bottom = Math.round(innerHeight - r.top + 6) + 'px'; s.maxHeight = Math.max(160, Math.min(460, above)) + 'px'; }
}

function matches(o, q) {
  if (!q) return true;
  const hay = (o.label + ' ' + (o.note || '') + ' ' + o.value).toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
function shownOptions(sp) { return optionsOf(sp).filter((o) => matches(o, P.q)); }
const TICK = '<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2.5 6.2l2.3 2.3 4.7-4.9"/></svg>';
const XMARK = '<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3 3l6 6M9 3L3 9"/></svg>';
function fill() {
  const sp = spec(P.id);
  if (!sp) return;
  const vals = chosen(sp);
  const on = new Set(vals);
  const cnt = panel.querySelector('.pk-cnt');
  if (cnt) cnt.textContent = sp.multi ? (vals.length ? '· ' + vals.length + ' chosen' : '· all') : '';
  const clr = panel.querySelector('.pk-clear');
  if (clr) clr.disabled = !vals.length;
  const chips = panel.querySelector('.pk-chips');
  if (chips) {
    const html = vals.length ? vals.map((v) => '<button type="button" class="pk-chip" data-pkx="' + esc(v) + '" aria-label="Remove ' + esc(labelOf(sp, v)) + '"><span>' + esc(labelOf(sp, v)) + '</span>' + XMARK + '</button>').join('') : '<span class="pk-none">Nothing chosen: ' + esc((sp.all || 'all').toLowerCase()) + ' shown.</span>';
    if (chips.innerHTML !== html) chips.innerHTML = html;
  }
  const list = panel.querySelector('.pk-l');
  const opts = shownOptions(sp);
  if (P.act >= opts.length) P.act = opts.length - 1;
  const key = P.q + '\u0000' + opts.map((o) => o.value + '\u0001' + o.label + '\u0001' + (o.note || '') + '\u0001' + (o.meter == null ? '' : Math.round(o.meter * 100))).join('\u0000');
  if (key !== P.listKey) {
    P.listKey = key;
    const top = list.scrollTop;
    list.innerHTML = opts.length ? opts.map((o, i) => '<li class="pk-o' + (sp.multi ? '' : ' one') + '" role="option" id="pk-o-' + i + '" data-pkv="' + esc(o.value) + '" aria-selected="false"><span class="pk-x">' + TICK + '</span><span class="pk-ot"><span class="pk-ov">' + esc(o.label) + '</span>' + (o.note ? '<span class="pk-on">' + esc(o.note) + '</span>' : '') + '</span>' + (o.meter == null ? '' : '<span class="pk-m" aria-hidden="true"><i style="width:' + Math.round(Math.max(0, Math.min(1, o.meter)) * 100) + '%"></i></span>') + '</li>').join('') : '<li class="pk-empty" role="presentation">' + (P.q ? 'Nothing matches “' + esc(P.q) + '”.' : esc(sp.empty || 'Nothing to choose here yet.')) + '</li>';
    list.scrollTop = top;
  }
  Array.from(list.querySelectorAll('.pk-o')).forEach((li, i) => {
    const sel = String(on.has(li.getAttribute('data-pkv')));
    if (li.getAttribute('aria-selected') !== sel) li.setAttribute('aria-selected', sel);
    li.classList.toggle('act', i === P.act);
  });
  const inp = panel.querySelector('input');
  if (inp) { if (P.act >= 0) inp.setAttribute('aria-activedescendant', 'pk-o-' + P.act); else inp.removeAttribute('aria-activedescendant'); }
}

function commit(next) {
  const id = P.id;
  const sp = spec(id);
  if (!sp) return;
  if (sp.multi) sp.onChange(next);
  else sp.onChange(next[0]);
  if (P.id !== id) return;
  refresh(id);
  if (!sp.multi) { close(true); return; }
  fill();
}
function toggle(v) {
  const sp = spec(P.id);
  if (!sp) return;
  const vals = chosen(sp);
  if (!sp.multi) { commit([v]); return; }
  commit(vals.includes(v) ? vals.filter((x) => x !== v) : vals.concat(v));
}
function onPanelClick(e) {
  const o = e.target.closest('.pk-o');
  if (o) { const opts = Array.from(panel.querySelectorAll('.pk-o')); P.act = opts.indexOf(o); toggle(o.getAttribute('data-pkv')); return; }
  const x = e.target.closest('[data-pkx]');
  if (x) { const sp = spec(P.id); commit(chosen(sp).filter((v) => v !== x.getAttribute('data-pkx'))); return; }
  if (e.target.closest('.pk-clear')) { commit([]); return; }
  if (e.target.closest('.pk-done')) { const sp = spec(P.id); close(true); if (sp && sp.onDone) sp.onDone(); }
}
function onKey(e) {
  e.stopPropagation();
  const opts = Array.from(panel.querySelectorAll('.pk-o'));
  const k = e.key;
  const inInput = e.target.matches && e.target.matches('input');
  const move = (to) => { e.preventDefault(); P.act = Math.max(0, Math.min(opts.length - 1, to)); fill(); const el = opts[P.act]; if (el) el.scrollIntoView({ block: 'nearest' }); };
  if (k === 'Escape') { e.preventDefault(); close(true); return; }
  if (k === 'ArrowDown') { move(P.act + 1); return; }
  if (k === 'ArrowUp') { move(P.act <= 0 ? 0 : P.act - 1); return; }
  if ((k === 'Home' || k === 'End') && !inInput) { move(k === 'Home' ? 0 : opts.length - 1); return; }
  if (k === 'Enter' && (inInput || e.target === panel)) {
    e.preventDefault();
    if (P.act >= 0 && opts[P.act]) toggle(opts[P.act].getAttribute('data-pkv'));
    else if (opts.length === 1) toggle(opts[0].getAttribute('data-pkv'));
    return;
  }
  if (k === ' ' && e.target === panel && P.act >= 0 && opts[P.act]) { e.preventDefault(); toggle(opts[P.act].getAttribute('data-pkv')); return; }
  if (k === 'Tab') {
    const f = Array.from(panel.querySelectorAll('button:not([disabled]), input')).filter((x) => x.offsetParent !== null);
    if (!f.length) { e.preventDefault(); return; }
    const i = f.indexOf(document.activeElement);
    e.preventDefault();
    f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
  }
}

document.addEventListener('pointerdown', (e) => { P.touch = e.pointerType === 'touch' || e.pointerType === 'pen'; }, true);
document.addEventListener('keydown', (e) => {
  P.touch = false;
  if (P.id && e.key === 'Escape' && !root.contains(e.target)) { e.preventDefault(); e.stopPropagation(); close(true); }
}, true);
document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('[data-pk]');
  if (!t || (root && root.contains(t))) return;
  e.preventDefault();
  const id = t.getAttribute('data-pk');
  if (P.id === id) close(true); else open(id);
});
document.addEventListener('keydown', (e) => {
  const t = e.target;
  if (e.key === 'ArrowDown' && t && t.matches && t.matches('[data-pk]') && !(root && root.contains(t))) { e.preventDefault(); e.stopPropagation(); open(t.getAttribute('data-pk')); }
}, true);

style();
window.Picker = {
  define(id, get) { defs.set(id, get); },
  trigger,
  refresh,
  open,
  close() { close(false); },
  get openId() { return P.id; }
};
})();
