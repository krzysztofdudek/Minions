import fs from 'node:fs';
import path from 'node:path';

// a folder that holds this file holds a simulated docker: it is never taken for the machine's own
const MARK = 'simulated-docker';
const holdsIt = (dir) => fs.existsSync(path.join(dir, MARK));
const entries = (PATH) => (PATH ?? '').split(path.delimiter).filter(Boolean);
const quoted = (text) => `'${String(text).replaceAll("'", "'\\''")}'`;

export function realDocker(PATH = process.env.PATH) {
  return entries(PATH).filter((dir) => !holdsIt(dir)).map((dir) => path.join(dir, 'docker')).find((file) => fs.existsSync(file)) ?? null;
}

export function withoutSimulatedDocker(PATH = process.env.PATH) {
  return entries(PATH).filter((dir) => !holdsIt(dir)).join(path.delimiter);
}

// The docker of a machine with nothing of a test's checkout: `ps` and `images` list nothing, and every other command goes to the real program.
// It is a shell script, not a node program, because starting node for each question costs more than asking Docker. Windows runs no such
// script, so there is none there. A command that makes a container or an image is noted, since the two lists would no longer tell the truth.
export function simulatedDocker(dir, { real = realDocker(), ps = '', images = '' } = {}) {
  if (process.platform === 'win32') return null;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, MARK), '');
  const made = path.join(dir, 'made.txt');
  const list = (lines) => (lines ? `printf '%s\\n' ${quoted(lines)}; ` : '');
  fs.writeFileSync(path.join(dir, 'docker'), `#!/bin/sh
case "\${1:-}" in
  ps) ${list(ps)}exit 0 ;;
  images) ${list(images)}exit 0 ;;
esac
# options may stand before the command, some with a value of their own
(
  asked="$*"
  while :; do
    case "\${1:-}" in
      -c|--context|--config|-H|--host|-l|--log-level|--tlscacert|--tlscert|--tlskey) shift; [ $# -eq 0 ] || shift ;;
      -*) shift ;;
      *) break ;;
    esac
  done
  case "\${1:-} \${2:-}" in
    run\\ *|create\\ *|build\\ *|pull\\ *|load\\ *|import\\ *|tag\\ *|commit\\ *|compose\\ *|"buildx build"|"buildx bake"|"builder build"|"container run"|"container create"|"container commit"|"image build"|"image pull"|"image load"|"image import"|"image tag") echo "$asked" >> ${quoted(made)} ;;
  esac
)
${real ? `exec ${quoted(real)} "$@"` : 'echo "docker: not found" >&2\nexit 127'}
`, { mode: 0o755 });
  return {
    dir,
    made() {
      try {
        return fs.readFileSync(made, 'utf8').split('\n').filter(Boolean);
      } catch {
        return [];
      }
    },
  };
}
