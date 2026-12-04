import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [port, root] = process.argv.slice(2);
const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'minions', 'scripts', 'minions.mjs');

http.createServer((req, res) => {
  const args = new URL(req.url, 'http://oracle').searchParams.getAll('a');
  const r = spawnSync(process.execPath, [cli, ...args, '--json', '--root', root], { encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch {}
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ code: r.status, json, out: r.stdout, err: r.stderr }));
}).listen(Number(port), '0.0.0.0', () => console.log(`oracle on ${port} for ${root}`));
