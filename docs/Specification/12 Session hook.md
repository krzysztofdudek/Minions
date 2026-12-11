## 12. Session hook

`minions hook session-start --platform <claude|codex|copilot|cursor|antigravity>` reads the platform's hook JSON on stdin and prints that platform's hook JSON on stdout.
A platform's hook file calls it as one `node` command with the script's path, with no shell syntax around it; where a platform takes separate commands for bash and PowerShell, both are given.
It must never fail a session: on any error it prints nothing and exits 0. For antigravity, what it prints instead of nothing is `{}`, the empty object Antigravity's hook takes as no-op.
It finds the record from the folder in the hook input: the `cwd`, and for antigravity the `cwd` else the first of `workspacePaths`.

No record: prints nothing (antigravity: `{}`).
A record: prints the context below, cut to 6000 characters, in the platform's envelope (`hookSpecificOutput.additionalContext` for claude and codex, `additionalContext` for copilot, `additional_context` for cursor, `injectSteps[0].systemMessage.systemMessage` for antigravity).
Each group of rules is the newest first.
Each open tag that has rules in force gets one line under `rules on open tags:`, with how many rules name it and the command that prints them. A tag in a closed branch gets none.
When the context is too long, tag lines are left out first, then rule lines, the oldest first, then the boundaries; a line says how many more `list tags` or `list decisions` prints.

```
Minions board at <root>. This is the state from the record, not a summary: act on it.
You are this board's console: you shape it with the owner and, when the engine is off, you may drive it. If you were raised with a worker, reviewer or lead brief, follow only that brief.
Goal: <goal, whole>
Tags: <tag> <done>/<total> · …
Boundaries:
- D1 (owner: "<words>"): <text>
<the digest of `next` from the line "cards:" on, without its rules>
rules for you:
- D2 (lead): <text>
rules on open tags:
- tag <tag>: <n> rules (<tool> rules tag:<tag>)
Use the minions skill for how to work the board. Never work a card that is not in Ready. Never change the goal, the intake or a protection without the owner's words.
The tool: <the tool's own name, as in section 5>
```

The digest carries the one line about the owner (7.3): how many questions to him are written and how many things wait to be written up, with `minions owner`.
Under it, when anything waits on him, one line names each thing by the name he answers with, at most 12: `what waits on the owner, by the name he answers with (<name>: <answer>): Q1 question "…" · 4 idea "…" · 5 own task "…"`. A pull request to merge is named with who said it can be merged and when: `B1 pull request to merge "…" (said by w1 just now)`; a delivered requirement to re-prove with what it waits for: `1 requirement to re-prove "…" (waits for your tick)`, or `(waits for a look)`. `next` prints the same line.
It counts nothing put off until later (7.2) and no agents' rulings.

The second line says who the caller is.
The caller's name is `MINIONS_BY` of the session, else the worker of the open batch whose worktree the session is in.
With no name, or `lead`, `console` or `owner`, the line is the one above.
The name of a worker or a reviewer of the board gives:

```
You are not this board's console: you work on it as <name>. Follow only your brief.
```

Any other name is a session of the owner's beside the board (a pass over a tracker or his meetings, an analysis), and the line names the part of the skill and of `docs/guide.md` that is written for it:

```
You are not this board's console: this session is <name>. Before you touch the board, read the part "A session that is not the console" of the minions skill (docs/guide.md has it too). The moves below are the console's: make none of them. If you were raised with a worker, reviewer or lead brief, follow only that brief.
```

A session that names itself only with `--by` is not seen by the hook and gets the console's line.
