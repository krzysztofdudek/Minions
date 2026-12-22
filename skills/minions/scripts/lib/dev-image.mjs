import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { dockerSync } from './containers.mjs';
import { startLimited, takeTurn } from './runs.mjs';

const seconds = (name, usual) => (Number(process.env[name]) || usual) * 1000;
// how long a build may give no sign, and how long all of it may take, which is also how long another run waits for it
const silenceMs = () => seconds('DEV_IMAGE_SILENCE_SECONDS', 300);
const waitMs = () => seconds('DEV_IMAGE_WAIT_SECONDS', 1800);
const TRIES = 2;

const say = (line) => process.stderr.write(`${line}\n`);
export const span = (ms) => (ms % 60000 ? `${ms / 1000} seconds` : `${ms / 60000} minutes`);

export const devImage = (content) => `minions-dev-box:${content}`;

export function devContent(checkout) {
  const top = path.join(checkout, '.devcontainer');
  const file = path.join(checkout, '.devcontainer.json');
  const hash = createHash('sha256');
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((p, q) => (p.name < q.name ? -1 : 1))) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) walk(at);
      else hash.update(JSON.stringify([path.relative(top, at).split(path.sep).join('/'), (fs.statSync(at).mode & 0o111) !== 0, fs.readFileSync(at, 'base64')]));
    }
  };
  if (!fs.existsSync(top) && !fs.existsSync(file)) return null;
  if (fs.existsSync(top)) walk(top);
  if (fs.existsSync(file)) hash.update(fs.readFileSync(file));
  return hash.digest('hex').slice(0, 32);
}

// the label the image carries its settings in; null when the machine has no such image
function metadataOf(image) {
  const r = dockerSync(['image', 'inspect', '-f', '{{index .Config.Labels "devcontainer.metadata"}}', image], { encoding: 'utf8', timeout: 60000 });
  return r.status === 0 ? r.stdout.trim() : null;
}

async function build(image, checkout, { gone, lock }) {
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    const r = await startLimited(['devcontainer', 'build', '--workspace-folder', checkout, '--image-name', image], { limitMs: waitMs(), silenceMs: silenceMs(), gone, of: lock });
    if (r.status === 0) return;
    if (r.ended === 'limit') throw new Error(`the dev container image ${image} could not be built in ${span(waitMs())}`);
    if (r.ended !== 'silent') throw new Error(`the dev container image ${image} could not be built${r.error ? `: ${r.error}` : ''}`);
    say(`the build of the dev container image ${image} gave no sign for ${span(silenceMs())} and was ended${attempt < TRIES ? ': trying once more' : ''}`);
  }
  throw new Error(`the dev container image ${image} could not be built: ${TRIES} builds gave no sign`);
}

// builds the image named by the content of the checkout's settings unless the machine has it, and gives the settings it carries
export async function ensureImage(checkout, content, gone) {
  const image = devImage(content);
  const there = metadataOf(image);
  if (there !== null) return there;
  // one lock for each image on the whole machine, clones of the repository included
  const lock = path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', `minions-dev-image-${process.getuid?.() ?? 0}-${content}.lock`);
  const release = await takeTurn(lock, {
    waitMs: waitMs(), gone,
    onWait: (pid) => say(`waiting for the dev container image ${image}, which another run builds${pid ? ` (pid ${pid})` : ''}, for at most ${span(waitMs())}`),
    late: (pid) => `the dev container image ${image} is still being built after ${span(waitMs())}${pid ? ` by the process ${pid}` : ''}: ${lock} is held`,
  });
  try {
    if (metadataOf(image) === null) await build(image, checkout, { gone, lock });
    return metadataOf(image) ?? '';
  } finally {
    release();
  }
}
