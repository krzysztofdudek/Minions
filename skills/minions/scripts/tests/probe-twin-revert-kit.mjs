
export const HAS = (expr) => `import fs from 'node:fs';\nconst has = (f, w = '') => { try { return fs.readFileSync(f, 'utf8').includes(w); } catch { return false; } };\nprocess.exit(${expr} ? 0 : 1);\n`;
