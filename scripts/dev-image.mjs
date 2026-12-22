// node scripts/dev-image.mjs: builds the image of the dev container of the checkout in this folder unless it is there, and prints its name
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { devContent, devImage } from '../skills/minions/scripts/lib/shared-box.mjs';
import { dockerSync } from '../skills/minions/scripts/lib/containers.mjs';
import { launchSpec } from '../skills/minions/scripts/lib/runners.mjs';
import { LockHeld, dirLock, pidAlive } from '../skills/minions/scripts/lib/util.mjs';

const SILENCE = Number(process.env.DEV_IMAGE_SILENCE_SECONDS) || 300;
const WAIT = Number(process.env.DEV_IMAGE_WAIT_SECONDS) || 1800;
const TRIES = 2;

const say = (line) => process.stderr.write(`${line}\n`);
const span = (seconds) => (seconds % 60 ? `${seconds} seconds` : `${seconds / 60} minutes`);
const there = (image) => dockerSync(['image', 'inspect', image], { stdio: 'ignore', timeout: 60000 }).status === 0;

// the build is a process group of its own, so that ending it ends what it started too
function build(image) {
  const launch = launchSpec(['devcontainer', 'build', '--workspace-folder', process.cwd(), '--image-name', image], process.env);
  return new Promise((done) => {
    const child = spawn(launch.argv[0], launch.argv.slice(1), { stdio: ['ignore', 'pipe', 'pipe'], detached: true, windowsHide: true, windowsVerbatimArguments: launch.verbatim });
    const end = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    };
    const stop = () => {
      end();
      process.exit(143);
    };
    for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM']) process.once(signal, stop);
    let silent = false;
    let timer;
    const sign = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        silent = true;
        end();
      }, SILENCE * 1000);
    };
    const finish = (result) => {
      clearTimeout(timer);
      for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM']) process.removeListener(signal, stop);
      done({ silent, ...result });
    };
    sign();
    child.stdout.on('data', sign);
    child.stderr.on('data', (data) => {
      sign();
      process.stderr.write(data);
    });
    child.on('error', (error) => finish({ error: error.message }));
    child.on('close', (status) => finish({ status }));
  });
}

async function ensure(image) {
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    const r = await build(image);
    if (r.status === 0) return;
    if (!r.silent) throw new Error(`the dev container image ${image} could not be built${r.error ? `: ${r.error}` : ''}`);
    say(`the build of the dev container image ${image} gave no sign for ${span(SILENCE)} and was ended${attempt < TRIES ? ': trying once more' : ''}`);
  }
  throw new Error(`the dev container image ${image} could not be built: ${TRIES} builds gave no sign`);
}

async function main() {
  const content = devContent(process.cwd());
  if (!content) return;
  const image = devImage(content);
  if (!there(image)) {
    // one lock for each image on the whole machine, clones of the repository included
    const lock = path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', `minions-dev-image-${process.getuid?.() ?? 0}-${content}.lock`);
    let holder = '';
    let release;
    try {
      release = dirLock(lock, {
        waitMs: WAIT * 1000, staleMs: null, pidCheck: true,
        onWait: (pid) => {
          holder = pid;
          say(`waiting for the dev container image ${image}, which another run builds${pid ? ` (pid ${pid})` : ''}, for at most ${span(WAIT)}`);
        },
      });
    } catch (e) {
      if (!(e instanceof LockHeld)) throw e;
      throw new Error(`the dev container image ${image} is still being built after ${span(WAIT)}${holder && pidAlive(Number(holder)) ? ` by the process ${holder}` : ''}: ${lock} is held`);
    }
    try {
      if (!there(image)) await ensure(image);
    } finally {
      release();
    }
  }
  process.stdout.write(`${image}\n`);
}

main().catch((e) => {
  say(e.message);
  process.exitCode = 1;
});
