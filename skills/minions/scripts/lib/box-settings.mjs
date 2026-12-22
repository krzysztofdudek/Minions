import fs from 'node:fs';
import path from 'node:path';

// The one place that says which projects share a dev container between their working copies. A shared one is brought up once, from the image
// named by the content of the settings, in the folder the copies lie in: so it serves only settings that image carries whole and that need
// nothing of a single checkout. Every setting named here is one it is known of; an unknown one takes the safe side.
const CARRIED = new Set([
  '$schema', 'name', 'image', 'build', 'features', 'overrideFeatureInstallOrder', 'remoteUser', 'containerUser', 'updateRemoteUserUID',
  'containerEnv', 'remoteEnv', 'mounts', 'init', 'privileged', 'capAdd', 'securityOpt', 'overrideCommand', 'shutdownAction', 'userEnvProbe',
  'customizations', 'hostRequirements', 'waitFor',
]);
// the image carries these too, but they set the single checkout up. initializeCommand is no part of an image: it runs on the machine
const SETS_UP = ['onCreateCommand', 'updateContentCommand', 'postCreateCommand', 'postStartCommand', 'postAttachCommand'];
// carried, and a sign of a server on a port of its own, which two copies in one container would both take
const PORTS = ['forwardPorts', 'portsAttributes', 'otherPortsAttributes'];
const BUILD = new Set(['dockerfile', 'context', 'args', 'target', 'cacheFrom']);
// a variable that names the checkout or its container, or the place the checkout has in a container of its own
const OF_ONE_CHECKOUT = /\$\{(?!(localEnv|containerEnv):)|\/workspaces?\b/;

// the settings may hold comments and commas at the end of a list
function parse(text) {
  const plain = text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string) => string ?? '');
  return JSON.parse(plain.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, string) => string ?? ''));
}

// the content the image is named by covers .devcontainer alone: a build that reads anything beside it gives another image for the same name
function buildsFromItsFolder({ build, features }) {
  const inside = (p) => !path.isAbsolute(p) && !p.split(/[\\/]/).includes('..');
  if (build !== undefined && !(build && Object.keys(build).every((k) => BUILD.has(k)) && ['.', './', undefined].includes(build.context) && inside(String(build.dockerfile ?? '')))) return false;
  return !/\$\{/.test(JSON.stringify([build ?? {}, features ?? {}])) && Object.keys(features ?? {}).every(inside);
}

// fromImage: the image named by the content can stand for the settings; shared: one container can serve every working copy
export function settingsAllow(checkout) {
  const own = { fromImage: false, shared: false };
  const inFolder = path.join(checkout, '.devcontainer', 'devcontainer.json');
  const besides = path.join(checkout, '.devcontainer.json');
  let settings = {};
  try {
    const file = [inFolder, besides].find((f) => fs.existsSync(f));
    if (file) settings = parse(fs.readFileSync(file, 'utf8'));
    // beside the code, a build and a local feature are read from the whole checkout
    if (file === besides && (settings.build || Object.keys(settings.features ?? {}).some((f) => f.startsWith('.')))) return own;
    const { customizations, ...read } = settings;
    const keys = Object.keys(settings);
    if (!keys.every((k) => CARRIED.has(k) || SETS_UP.includes(k) || PORTS.includes(k)) || OF_ONE_CHECKOUT.test(JSON.stringify(read)) || !buildsFromItsFolder(settings)) return own;
    return { fromImage: true, shared: keys.every((k) => CARRIED.has(k)) };
  } catch {
    return own;
  }
}

// a base image or a feature can bring a setup command of its own, which only the built image tells: `metadata` is its label devcontainer.metadata
export function setsCheckoutUp(metadata) {
  if (!metadata) return false;
  try {
    return [JSON.parse(metadata)].flat().some((entry) => SETS_UP.some((k) => entry?.[k]));
  } catch {
    return true;
  }
}
