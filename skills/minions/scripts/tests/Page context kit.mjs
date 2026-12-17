import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const PAGE = (file) => fileURLToPath(new URL(`../page/${file}`, import.meta.url));

export function pageContext(file) {
  const html = fs.readFileSync(PAGE(file), 'utf8').replace(/\r\n/g, '\n');
  const start = html.indexOf('\n', html.indexOf('<script>', html.indexOf('picker.js'))) + 1;
  const blocks = [];
  for (const l of html.slice(start, html.indexOf('</script>', start)).split('\n')) {
    if (/^[^\s})\]]/.test(l)) blocks.push([l]);
    else if (blocks.length) blocks[blocks.length - 1].push(l);
  }
  const stub = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : stub), apply: () => stub, construct: () => stub });
  const ctx = vm.createContext({ document: stub, window: stub, localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', pathname: '/' }, matchMedia: () => ({ matches: false, addEventListener() {} }), navigator: {}, console });
  for (const b of blocks.filter((x) => /^(function|const|let|var) /.test(x[0]))) {
    try { vm.runInContext(b.join('\n'), ctx); } catch { /* a block that needs the browser is not needed here */ }
  }
  return ctx;
}
