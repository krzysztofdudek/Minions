import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates');

const READY = JSON.parse(fs.readFileSync(path.join(TEMPLATES, 'Ready settings.json'), 'utf8'));

export function expandTemplates(cmd) {
  return String(cmd).split('{templates}').join(TEMPLATES);
}

function hostOf(url) {
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^@/]+@)?([^/:\s]+)/i.exec(String(url ?? '').trim());
  return m ? m[1].toLowerCase() : null;
}

export function readySettings(remoteUrl) {
  const host = hostOf(remoteUrl);
  return host && Object.hasOwn(READY, host) ? { ...READY[host] } : null;
}
