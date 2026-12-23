## 2. Repository layout

```
bin/minions                               sh shim: exec node <repo>/skills/minions/scripts/minions.mjs "$@"
bin/minions.cmd                           the same for Windows: @node "%~dp0..\skills\minions\scripts\minions.mjs" %*
skills/minions/SKILL.md                   the console's skill, its core (written by the designer, not generated)
skills/minions/references/*.md            the skill's parts, which the core names with when to open each
skills/minions/scripts/minions.mjs        CLI entry
skills/minions/scripts/lib/*.mjs          modules
skills/minions/scripts/lib/<area>/        an area whose borders with the outside are ports (13)
  door.mjs                                the one file of the area that a module of the tool may use
  domain/*.mjs                            what the area knows and decides, with nothing from outside
  ports/<port>.mjs                        what the area needs from one thing outside it, as the list of its operations
  use-cases/*.mjs                         what the area does with its ports, which it is handed
  adapters/<port>/*.mjs                   the real side of the port
skills/minions/scripts/tests/             node:test suites, each kind in its own folder (13)
  behaviour/**/*.test.mjs                 what the tool does, asked through its commands in the test's own process
  programs/**/*.test.mjs                  tests that need a second process: the engine, the hub
  contracts/<area>/<port>.test.mjs        one suite for the real and the simulated side of a port
  sim/<area>/<port>.mjs                   the simulated side of the port
  data/*.json                             examples made outside the tool, which tests hold it to
  *.test.mjs                              test files not moved into a folder yet
  *.mjs                                   helpers that test files share
.lawcheck/                                the repository's law, its script rules and what the rules share
docs/spec.md                              this file
.devcontainer/                            Dockerfile + devcontainer.json (node 22, git)
scripts/test.sh                           runs named test files inside the dev container; the whole suite runs on GitHub
scripts/Long run.mjs                      starts a long run of a commit on GitHub (.github/workflows/long.yml) and reads its end (13)
scripts/Record trial.mjs                  runs tests of the tool on the new form of the record, against scripts/Record trial list.mjs (13)
```

The plugin's files for the five platforms sit beside this: `plugin.json` (Codex and Copilot CLI), `.claude-plugin/`, `.codex-plugin/`, `.cursor-plugin/`, `.antigravity-plugin/` with `hooks.json` at the root (Antigravity's, which no other platform reads), `.agents/plugins/` and `.github/plugin/` (marketplace files), `hooks/` (one hook file per platform, none named `hooks.json`, because two platforms would read that name by default with the wrong platform argument), `agents/` and `com.github.copilot/` (the three role definitions and Copilot's hook).
`docs/platforms.md` says how each platform installs and loads the plugin and what was checked there.

`README.md` and `CHANGELOG.md` are separate work items.

Constraints: Node.js 20 or newer, ESM (`.mjs`), no dependencies, no build step. git 2.30 or newer.

### 2.1 Three systems

Minions works on Windows, Linux and macOS: the same commands, the same record, the same texts.
This is a requirement of the owner, and these rules follow from it:

1. **No shell of one system.**
   The tool's own code never calls `sh`, `bash`, `cmd` or a Unix utility.
   Files are handled with Node's own functions. git is started as a program with an argument list.
2. **Commands a person configured** (checks, probes) are run through the system's shell by Node (`spawn` with `shell: true`: `/bin/sh` on Linux and macOS, `cmd.exe` on Windows), or through the shell named in the configuration key `shell`.
3. **Structured input needs no quoting.**
   Every brief names an inbox file.
   `report <B>`, `verdict <V>` and `add` read JSON from a file; nothing asks an agent for a here-document.
4. **Placeholders, not shell variables,** in every command the tool stores or prints for later: `{dir}`, `{root}`.
   The tool substitutes them before it runs the command; `${dir}` and `${root}`, a variable of the shell or of a program the command carries, stay as they are.
   The environment variables `MINIONS_DIR` and `MINIONS_ROOT` are set as well, and in a run of a check or a probe `MINIONS_OF_RUN`, the board that run belongs to (6.4). In a probe command only `{dir}` is substituted.
5. **Paths** are built with `path.join` and compared after `path.resolve`, without regard to case where the file system has none.
   What git prints with forward slashes is normalised before it is compared or shown.
6. **Line endings.**
   The tool writes `\n` and reads `\n` and `\r\n`.
   `init` writes `.minions/.gitattributes` with `* -text`, so git converts nothing in the record.
7. **Processes.**
   A detached run and an agent are started by Node as a child `node minions.mjs _exec <id>`, which runs the command and writes the result file; no shell wrapper carries the exit code.
   Stopping one stops its whole tree (`taskkill /T /F` on Windows, the process group elsewhere).
   A check's or a probe's processes also carry its run's mark in `MINIONS_RUN`: stopping the run, or its command ending, stops every process with that mark, also one that left the group; on Linux the engine's leftovers pass stops those of a run that is gone.
8. **Texts handed to another program.**
   A spawn prompt for a runner holds only letters, digits, spaces and `. , : - _ /`, so it needs no quoting in sh, cmd or PowerShell.
   A hook command is one `node` call of the script with its arguments; it may hold double quotes around the path and the platform's own variable for the plugin's root, or a relative path where the platform runs hooks from the plugin's folder, and nothing else that belongs to one shell.
9. **The suite runs on all three.**
   Tests use Node's functions for files and `node -e` or small node scripts as check and probe commands.
   `.github/workflows/ci.yml` runs the suite on every push to `next` and every pull request on Linux only, in the dev container with Node 22, and on every push to a branch `candidate/**` as on a push to `next`.
   A push to `main`, the release run, and a run started by hand also run it on Linux with Node 20, and on macOS and Windows with Node 20 and 22.

Code comments follow the repository owner's rule: none, unless the comment says what the code cannot (a constraint from outside, a trap someone would "fix", where a value comes from).

Suggested modules: `store` (events, lock, fold order), `state` (the fold into a board), `ids` (labels and resolution), `config`, `git`, `runs`, `probes`, `batches` (dispatch, report, land), `reviews`, `briefs`, `views` (next, show, list, owner, health, stats, gate, board), `hook`, `hub` (finds and drives the boards), `server` (what the hub answers, and how a running hub is found and stopped), `engine`, `runners`, `cli` (argument parsing, refusals).
