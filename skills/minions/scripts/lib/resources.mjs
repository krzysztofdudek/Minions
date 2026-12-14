import fs from 'node:fs';
import { userDir, readSettings, settingsFile } from './machine.mjs';
import { writeJson } from './util.mjs';

export const RESOURCE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function declared(env) {
  const r = readSettings(env).hub?.resources;
  return r && typeof r === 'object' && !Array.isArray(r) ? r : {};
}

// the resources this machine names: every board on it reaches them, with no reach of its own
export function resourceNames(env) {
  return Object.keys(declared(env)).filter((n) => RESOURCE_RE.test(n));
}

// name → the sentence that says what loads it
export function resourcesOf(env) {
  const r = declared(env);
  return Object.fromEntries(resourceNames(env).map((n) => [n, typeof r[n]?.what === 'string' ? r[n].what : '']));
}

// the hub of another machine that keeps the resource's queue; null when this machine keeps it
export function keeperOf(env, name) {
  const k = declared(env)[name]?.keeper;
  return typeof k === 'string' && k.trim() && k.trim() !== 'none' ? k.trim() : null;
}

// what null takes the resource away
export function setResource(env, name, what) {
  const s = readSettings(env);
  const resources = { ...declared(env) };
  if (what == null) delete resources[name];
  else {
    const old = resources[name];
    resources[name] = { ...(old && typeof old === 'object' ? old : {}), what };
  }
  s.hub = { ...(s.hub ?? {}), resources };
  fs.mkdirSync(userDir(env), { recursive: true });
  writeJson(settingsFile(env), s);
}
