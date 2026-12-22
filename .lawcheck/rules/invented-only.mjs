// what is reserved for examples, and the machine itself; www.w3.org names a format, not a place
const NAMES = /(^|\.)(example\.(com|net|org)|example|test|invalid|localhost)$|^www\.w3\.org$/i;
const NUMBERS = /^(127\.0\.0\.1|0\.0\.0\.0|\[::1\]|192\.0\.2\.\d+|198\.51\.100\.\d+|203\.0\.113\.\d+)$/;
const PLACES = [
  /\b(?:https?|wss?|ssh|git|ftp):\/\/(?:[^\s'"`/@]*@)?(\[[^\]]+\]|[\w.-]+)/gi,
  /[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g,
  /(?<![\d./])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])/g,
];
const PHONE = /\+\d[\d ()-]{7,}\d/g;

export function check({ files: [file] }) {
  const found = new Map();
  file.lines.forEach((text, index) => {
    const flag = (what) => found.set(index, { line: index + 1, message: `${what} could be real; use this machine or a name reserved for examples, such as example.com` });
    for (const pattern of PLACES) for (const [whole, place] of text.matchAll(pattern)) if (!NAMES.test(place) && !NUMBERS.test(place)) flag(whole);
    for (const [number] of text.matchAll(PHONE)) if (!/^\+1\d{3}55501\d\d$/.test(number.replace(/[ ()-]/g, ''))) flag(number);
  });
  return [...found.values()];
}
