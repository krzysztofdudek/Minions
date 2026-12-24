## 12. Session hook

`minions hook session-start --platform <claude|codex|copilot|cursor|antigravity>` reads the platform's hook JSON on stdin and prints that platform's hook JSON on stdout.
A platform's hook file calls it as one `node` command with the script's path, with no shell syntax around it; where a platform takes separate commands for bash and PowerShell, both are given.
It must never fail a session: on any error it prints nothing and exits 0. For antigravity, what it prints instead of nothing is `{}`, the empty object Antigravity's hook takes as no-op.
It finds the record from the folder in the hook input: the `cwd`, and for antigravity the `cwd` else the first of `workspacePaths`.

No record: prints nothing (antigravity: `{}`).
A record: prints the context below, cut to 6000 characters (what the cut leaves out is set out in the paragraph that starts `When the context is too long`), in the platform's envelope (`hookSpecificOutput.additionalContext` for claude and codex, `additionalContext` for copilot, `additional_context` for cursor, `injectSteps[0].systemMessage.systemMessage` for antigravity).
A board whose files, with what this machine keeps of its own, hold 1 MB or more is not read in the session start, which must print within 2 seconds whatever the length of the record.
Its page is kept in `local/pages/<key>.json`, the key made from the caller's `MINIONS_BY` and the folder, with the copy of the tool that made it, when, and the mark of the record it was made from: its newest write, and the count of what this machine wrote of its own.
A page this copy of the tool made from the record as it stands is printed as it is.
Otherwise the start has `minions _start-page` make the page and keep it, one process at a time for a key (`local/pages/<key>.building` names it; one whose process is gone, or that ran for 10 minutes, is taken over), and waits for it until 1.5 seconds after it began.
A page not ready by then: the start prints the last page kept, with a last line that says when it was kept and how many acts came after it (or that another version of the tool made it, or that only what this machine keeps of its own changed), and that `next` prints the board as it stands; with no page kept, one line that says the page is being made and that `next` prints the board.
The process goes on after the start ends, so the next start finds the page made. At most 16 pages are kept, the oldest removed first.
Each group of rules is the newest first.
When any rule reaches the console, a line over them says how many do, those on tags and areas included, and names `rules lead`, which prints them all whole.
Each open tag that has rules in force gets one line under `rules on open tags:`, with how many rules name it and the command that prints them. A tag in a closed branch gets none.
When the context is too long, the moves are left out first, from the last up, then the lines of work in progress, from the last up. The boundaries, the rules and the tag lines are never left out: when they alone pass the limit, a line says that nothing else is left to drop. A cut context says how many moves and lines of work it left out, and its closing line names `next`, which prints the page whole.

```
The tool: <the tool's own name, as in section 5>. (where it is not `minions`: `minions` in the lines below stands for it.) Minions board at <root>. This is the state from the record, not a summary: act on it.
You are this board's console: you shape it with the owner and, when the engine is off, you may drive it. If you were raised with a worker or reviewer brief, that brief is your task, and the general rules of the person you run for hold beside it.
Goal: <goal, whole>
Tags: <tag> <done>/<total> · …
<the digest of `next` on how the loop runs: its mode and engine line, the engine's tags, its stop and record lines, the line on the engine's moves, since when and why the engine is off, the model table's rows that are not the default>
Stopping the board's agents: <…>. (the console only)
Rules that reach you: <n>. All of them, whole: <tool> rules lead
Boundaries:
- D1 (owner: "<words>"): <text>
rules for you:
- D2 (lead): <text>
rules on open tags:
- tag <tag>: <n> rules (<tool> rules tag:<tag>)
<the digest of `next` on what waits on the owner>
<the digest of `next` on the work: cards, carried cards, reviews, known red, running>
moves:
1. <move> → <command>
Use the minions skill for how to work the board. Never work a card that is not in Ready. Never change the goal or a protection without the owner's words.
```

Among the lines on how the loop runs, which `next` prints under its first lines too, the start says only what differs from the default.
With the engine off after it was on or switched off: `the engine is off since <yyyy-mm-dd hh:mm> UTC, switched off by <the owner, the session that leads the board or the caller's name>: <why>`, with `no reason was given` for an entry that holds none. An engine nobody ever switched has no such line.
Only `engine off` switches an engine off: `stop`, `hub --stop` and a setting leave it on.
Then one line for all the rows `agents.<worker or reviewer>.<difficulty>` whose value differs from the row the `t3-workflow` preset writes for that difficulty, `model table, not the default: <role>.<difficulty> = <value>, …`; a row that names no provider is compared as `claudeAgent`. A row that is not set has no line.
With no lead thread on this machine the first move says that the watch's events reach no session, with `watch thread here`. With the engine off, a start too long for its limit says it among these lines instead, which are never cut.

The first line names the tool by its full command once, when the short name is not on the PATH; every line after it says the short name. The start has no kinds table and no health line: `next` prints the health line, and `help kinds` prints the table. Its moves are the ones `next` prints (7.3), grouped the same way.

The digest carries the one line about the owner (7.3): how many questions to him are written and how many things wait to be written up, with `minions owner`.
Under it, when anything waits on him, one line names each thing by the name he answers with, at most 12: `what waits on the owner, by the name he answers with (<name>: <answer>): Q1 question "…" · 4 idea "…" · 5 own task "…"`. A pull request to merge is named with who said it can be merged and when: `B1 pull request to merge "…" (said by w1 just now)`. `next` prints the same line.
It counts nothing put off until later (7.2) and no agents' rulings.

The second line says who the caller is.
The caller's name is `MINIONS_BY` of the session, else the worker of the open batch whose worktree the session is in.
With no name, or `lead`, `console` or `owner`, the line is the one above.
The name of a worker or a reviewer of the board gives:

```
You are not this board's console: you work on it as <name>. Your brief is your task, and the general rules of the person you run for hold beside it.
```

Any other name is a session of the owner's beside the board (a pass over a tracker or his meetings, an analysis), and the line names the part of the skill and of `docs/guide.md` that is written for it:

```
You are not this board's console: this session is <name>. Before you touch the board, read the part "A session that is not the console" of the minions skill (docs/guide.md has it too). The moves below are the console's: make none of them. If you were raised with a worker or reviewer brief, that brief is your task, and the general rules of the person you run for hold beside it.
```

A session that names itself only with `--by` is not seen by the hook and gets the console's line.

`minions hook summary --platform <claude|codex|copilot|cursor>` is what a platform that announces a summary of its conversation calls then: the hook files of Claude Code and Codex on `PreCompact`, of Copilot and Cursor on `preCompact`. Antigravity documents no such event. It prints nothing and, when the caller is the console, marks the board's console as summarised in `local/summarised`, one mark for a board.
On a marked board the console's next command prints the page above, whole or cut as at a session start, before its own answer and clears the mark. A command of another caller, a command with `--json`, the engine, a server and the sync the hub runs in the background leave the mark.
A session start of the console that prints the page as the record now stands clears the mark too, unless its input's `source` is `startup` or `new`: that session is a new one, not the summarised.
