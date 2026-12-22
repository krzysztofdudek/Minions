# Minions in T3 Code

Minions runs its agents only through T3 Code. The thread you talk to leads the board. Every worker and reviewer is a T3 thread, in a checkout T3 makes for it. A board without T3 Code can still be read and steered from any session, but no agent is started for it.

T3 runs each thread with one provider's agent: Claude Code, Codex, Copilot CLI and the others T3 lists. That agent loads Minions through its own plugin. That is why this repository keeps a plugin manifest for each of them. The second half of this page says how each one gets the plugin.

The status lines below say how each part was checked:

- **verified live**: a session ran with the plugin and showed the part working.
- **verified by structure**: the files match the platform's documentation and a working plugin, but no session of that platform ran.
- **unverified**: the documentation does not settle it.

No session was run on Windows or macOS. The tool's own tests pass on both. On Windows a board's folder cannot be removed while its server or its engine runs: stop them first with `minions serve --stop`.

## Threads, checkouts and the engine

T3 gives a thread a checkout of its own, a new worktree on a new branch. Minions needs nothing installed in T3 itself. The plugin of the agent that the thread runs is enough.

The engine starts agents with one of two runners. Choosing one is the owner's:

- `minions runner preset t3-workflow --words "…"` starts each agent as a step of a T3 workflow, so its thread stays off your thread list. T3 groups it under its run on the Workflows page.
- `minions runner preset t3 --words "…"` starts each agent as a thread of its own, on your thread list.

A board that still holds a runner of an earlier version (`claude`, `codex`, `copilot` or `cursor`) starts no agent. The engine and the board page name the command that switches it, and turning the engine on is refused until then.

A thread as the console, its child threads as the crew, without the engine:

1. In the thread that leads the board, make a platform's checkout the default once: `minions set dispatch.bring true --words "<your words>"`. Or pass `--bring` to each `minions dispatch`.
2. `minions dispatch <cards>` then makes no branch and no worktree. Start a child thread in a worktree of its own with exactly the prompt it prints. The child's first `minions brief` takes that checkout for the batch, and `minions report` lands the batch from there and removes the checkout with its branch.
3. `minions review <batch>` prints the reviewer's prompt with the folder to go to and the one-time code. Start a child thread with it in the project folder, not in a new worktree.

| Part | Status |
|---|---|
| a child thread takes its own checkout for a batch, and the batch lands from it | verified live, on Linux, with Claude Code threads |
| a reviewer thread hands in its verdict with the code from its prompt, and the batch lands | verified live |
| a remark from a worker or a reviewer arrives on the board of the thread that leads | verified live |
| `minions runner preset t3`, with which the engine starts threads by itself | verified live, on Linux: an engine run as a service started three workers and one reviewer as threads, and their batches landed |
| `minions runner preset t3-workflow`, with which the engine starts each agent as a step of a T3 workflow, off the thread list | verified live, on Linux, on a T3 server of its own with workflows on: an agent ran in a new worktree and its reply came back; a step that failed came back with T3's reason. The engine's part is verified by the tool's own tests, with a stand-in for T3 |

Pull requests in care. With `deliver pr` a batch that is green waits for its pull request, and nobody stays with it in a living thread: the record holds its state. The engine starts a short caretaking visit for it with the worker runner, whatever runner that is: it opens the pull request when it is not open, fixes a red gate, files each remark as a card or as a question for you, records what it saw, and ends. The engine starts the first visit for a recorded pull request. With `pr.status` the tool looks by itself, and a visit starts only for what the look asks; while that command cannot answer, visits look after the pull request every `pr.visit` minutes. Without `pr.status`, nothing starts another visit on a clock: a card that joins the pull request brings the next one, and so does a wake. What a platform adds is the wake: when it can watch a pull request, it tells the board that something changed there, and the next visit comes at once.

- In T3 Code, a thread that watches the pull request (`watch_pull_request`) is woken when its checks or reviews change; its answer to that is one command: `minions pr <B> --wake --why "<what changed>"`.
- A forge's webhook, or a scheduled job of yours, can run the same command.
- In T3 Code the runner gives every thread a new checkout (`--worktree {ref}`), and a visit works in the batch's own checkout instead. The tool notes the checkout T3 made when the visit reads its brief there, and removes it with its branch when the visit ends. It keeps them, and says so, when they hold uncommitted changes or commits that are nowhere else.
- An agent's checkout is removed the same way when the agent ends, with its branch and its dev container, unless it holds uncommitted changes or commits that are nowhere else. When the engine starts on a machine, it removes the checkouts that finished agents left there, and says how many.
- With `pr.status` set to a command of yours that answers a pull request's state (a board in a GitHub repository gets the ready script `GitHub pull request.mjs` when `init` makes it; another host needs a command of its own that prints the JSON of the spec), the tool itself looks on every period and on every wake, and starts a visit only when there is something to do.

| Part | Status |
|---|---|
| visits through any runner, on a join, a wake or the look's period | verified by the tool's own tests, with a script as the runner |
| the checkout T3 makes for a visit, removed when the visit ends | verified by the tool's own tests, with a script that makes a checkout as T3 does; not yet seen with T3 itself |
| the wake from T3's watch | unverified: no T3 thread was woken by a pull request in a test |

The engine in T3. T3 on Linux keeps every process a thread starts in that thread's own group and ends them when the thread goes quiet. An engine started from a thread's shell with `minions serve --drive` stops there. Start it outside the thread: in a terminal of your own, or as a service of your user.

A thread's agent runs the version of the plugin that was installed when its session began. A board led by one thread and worked by others can therefore be read by two versions of the tool at once. Update the plugin between pieces of work, not in the middle of one.

## How each provider's thread gets the plugin

Every agent gets the same parts from the plugin:

- **The skill** `skills/minions/SKILL.md`, which turns the session into the board's console.
- **The session-start hook.** It runs `minions hook session-start --platform <name>` through `node`. When the folder holds a Minions record, the agent's first context is the board's state, whose first line holds the tool's full command and `Minions board at <path>`. Without a record it prints nothing. When the tool fails, it prints nothing and exits 0. If the script itself is missing, `node` exits with an error. Claude Code and Cursor document that a failed session-start hook does not stop the session; the Copilot and Codex documentation does not say.
- **The summary hook.** When the program announces a summary of the conversation, it runs `minions hook summary --platform <name>`, and the console's next command prints the board's state again before its answer. Claude Code and Codex announce it (`PreCompact`) and also start the session hook after it (`source: "compact"`); Copilot and Cursor announce it (`preCompact`, notification only) and start no session after it. Antigravity documents no such event, so it gets nothing. Read from each program's hook documentation on 22 December 2026, not yet tried live.
- **The tool.** The first line of the session-start context gives its full command, `node "<plugin folder>/skills/minions/scripts/minions.mjs"`. In Claude Code you can also run it as plain `minions`.
- **Two agents**, `worker` and `reviewer`, for the agents that take them from a plugin. Each one tells the agent to run the brief command named in its prompt and follow only the brief. They name no model: whoever raises the agent picks it.

The checks below were made on 4 December 2026, on Linux, unless a line says otherwise.

### Claude Code

Install from this repository:

```
claude plugin marketplace add krzysztofdudek/Minions
claude plugin install minions@minions-marketplace
```

To load it for one session without installing, start Claude Code with `claude --plugin-dir <path to a clone of this repository>`.

| Part | Where it comes from | Status |
|---|---|---|
| manifest | `.claude-plugin/plugin.json`, marketplace `.claude-plugin/marketplace.json` | verified live; `claude plugin validate` passes |
| hook | `hooks/claude-hooks.json`, with `${CLAUDE_PLUGIN_ROOT}` in the path | verified live: the context began `Minions board at <the test folder>` |
| skill | `skills/minions` | verified live: listed as `minions:minions` |
| agents | `agents/worker.md`, `agents/reviewer.md` | verified live: listed as `minions:worker`, `minions:reviewer` |
| tool | `bin/minions` joins the PATH of the Bash tool | verified live: `command -v minions` found `bin/minions` and `minions next` printed the board |

Checked with Claude Code 2.1.333, `--plugin-dir` and `-p`. The two install commands were run in a container with Claude Code 2.1.336: the marketplace was added from this repository and the plugin installed as version 0.1.0-alpha.

### OpenAI Codex

Install from this repository:

```
codex plugin marketplace add krzysztofdudek/Minions
codex plugin add minions@minions-marketplace
```

To turn it on for one project only, add this to the project's `.codex/config.toml` (the project must be trusted):

```
[plugins."minions@minions-marketplace"]
enabled = true
```

A flag that loads a plugin for one session is not documented. Without the plugin, you can copy `skills/minions` to `.agents/skills/minions` in the project. That gives you the skill and the tool (`node .agents/skills/minions/scripts/minions.mjs`), but no session-start hook.

Codex runs plugin hooks only after you trust them.

| Part | Where it comes from | Status |
|---|---|---|
| manifest | `plugin.json` at the root, marketplace `.agents/plugins/marketplace.json` | verified by structure |
| hook | `hooks/codex-hooks.json`, named in `extensions."com.openai".hooks`, with `${PLUGIN_ROOT}` in the path | verified by structure |
| skill | `skills/minions`, found without a listing | verified by structure |
| agents | none: Codex takes no agents from a plugin, so the prompt that raises an agent carries the brief command alone | not possible on this platform |
| tool | by its full path, from the session-start context | verified by structure |

Codex is not installed on the test machine, so none of this was run. On Windows, it is unverified whether Codex runs hook commands through PowerShell and whether `${PLUGIN_ROOT}` works there.

### GitHub Copilot CLI

Install from this repository:

```
copilot plugin marketplace add krzysztofdudek/Minions
copilot plugin install minions@minions-marketplace
```

To load it for one session without installing, start Copilot with `copilot --plugin-dir <path to a clone of this repository>`.

| Part | Where it comes from | Status |
|---|---|---|
| manifest | `plugin.json` at the root, marketplace `.github/plugin/marketplace.json` | verified live |
| hook | `com.github.copilot/hooks/hooks.json`, a relative path for bash and for PowerShell | verified live: the hook printed `Minions board at <the test folder>` and the model quoted it |
| skill | `skills/minions` | verified live: listed and loaded as `minions` |
| agents | `com.github.copilot/agents/*.agent.md` | verified live: listed as `minions:worker`, `minions:reviewer` |
| tool | by its full path, from the session-start context | the model took the command from the context; Copilot asks before it runs it, see below |

Copilot runs a plugin's hook from the plugin's own folder. That is why the hook names the script by a relative path, which works the same in bash and PowerShell.

`minions` is not on Copilot's PATH. The model takes the full command from the session-start context. Copilot asks before it runs that command, because the script lives outside the project folder. You approve it once.

Checked with Copilot CLI 1.0.114, `--plugin-dir` and `-p`, on its default model: an explicit `--model` was refused for the test account. The install commands were not run. On Windows, it is unverified which PowerShell runs the hook.

### Cursor

Install from a clone:

```
git clone https://github.com/krzysztofdudek/Minions.git
ln -s "$(pwd)/Minions" ~/.cursor/plugins/local/minions
```

Then run **Developer: Reload Window**. The repository also holds `.cursor-plugin/marketplace.json`, but how Cursor adds a repository as a marketplace was not checked.

To use Minions in one project without installing, copy `skills/minions` to `.cursor/skills/minions` and `agents/*.md` to `.cursor/agents/`. A project hook in `.cursor/hooks.json` runs from the project folder, so its command would be `node .cursor/skills/minions/scripts/minions.mjs hook session-start --platform cursor`. That project setup is unverified.

| Part | Where it comes from | Status |
|---|---|---|
| manifest | `.cursor-plugin/plugin.json`, marketplace `.cursor-plugin/marketplace.json` | verified by structure, against Cursor's published schema |
| hook | `hooks/cursor-hooks.json`, a relative path | verified by structure |
| skill | `skills/minions` | verified by structure |
| agents | `agents/*.md`, the same files Claude Code reads | verified by structure |
| tool | by its full path, from the session-start context | verified by structure |

Cursor's documentation says a plugin's hooks run from the plugin's folder and, in the desktop app on Windows, through PowerShell. That is why the hook names the script by a relative path. Cursor is not installed on the test machine, so none of this was run. Whether hooks run in Cursor's command-line agent is unverified.

### Google Antigravity

Install from this repository, or from the path of a clone:

```
agy plugin install https://github.com/krzysztofdudek/Minions
agy plugin install <path to a clone of this repository>
```

`agy plugin list` then shows `minions`. The same plugin serves the Antigravity app, its command line and its IDE.

| Part | Where it comes from | Status |
|---|---|---|
| manifest | `.antigravity-plugin/plugin.json`, which Antigravity reads before the `plugin.json` at the root | verified by structure: `agy plugin validate` finds the plugin with no error |
| hook | `hooks.json` at the root, a relative path: Antigravity runs a plugin's hook from the plugin's folder | verified by structure: the tool's tests run the command and read the context it gives |
| skill | `skills/minions`: its core `SKILL.md` and the parts in `references/` | verified by structure: the core is under the 24,000 bytes Antigravity loads |
| agents | `agents/worker.md`, `agents/reviewer.md`, the same files Claude Code reads | verified by structure: `agy plugin validate` counts each agent |
| tool | by its full path, from the session-start context | verified by structure |

Antigravity gives the hook the session's folder in its input, not as the folder the hook runs in. The hook looks for a board there. When the session has no folder or the folder holds no board, the hook prints an empty object, and Antigravity adds nothing to the session.

Antigravity loads the first 24,000 bytes of a skill. The skill is therefore split, on every platform. `SKILL.md` is the core, under that size: what never bends, the console's first moves, how it takes in what the owner says and asks him. Every other part sits in `references/`, and the core names each one with the moment to open it, such as before a release or before the engine is turned on.

`agy plugin validate --strict` gives one warning: Antigravity ignores the `plugin.json` at the root, because `.antigravity-plugin/plugin.json` comes first. That is on purpose, since the root file is for Codex and Copilot. Antigravity's documentation calls this warning expected in a repository that serves several agents. The check I run fails on any error and on any other warning:

```
agy plugin validate --json . | jq -e '.manifest == ".antigravity-plugin/plugin.json" and ([.findings[] | select(.severity != "note") | select((.severity == "warning" and .file == "plugin.json" and (.message | test("takes precedence")))|not)] | length == 0)'
```

Checked with `agy` 1.5.29 on Linux, in this repository's dev container. A session needs a Google sign-in, which the test machine does not have, so no Antigravity session ran with the plugin.
