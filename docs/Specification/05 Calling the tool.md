## 5. Calling the tool

```
minions <command> [arguments] [--root <dir>] [--record <id>] [--by <name>] [--words "<owner's exact words>"] [--json]
```

- **Root.**
  The record is found, in order: `--root`; `--record <id>`, which a runner prompt carries in place of a path it cannot hold (11); `MINIONS_ROOT`; the file `minions-root` in the git directory of the current checkout (`git rev-parse --git-dir`), which `dispatch` and `review` write into the worktrees they create; `.minions/` in the current directory or a parent; `.minions/` at the top of the main checkout when the current directory is a linked worktree.
  A record found inside a linked worktree is the copy git made of a shared record, never the record: the tool then uses the record at the same place in the main checkout.
  Inside a check or a probe (`MINIONS_DIR` is set) `MINIONS_ROOT` moves to the end: a record found from the current directory wins, so a board the check builds for itself is the one it writes to, and `MINIONS_ROOT` serves only where nothing else is found.
  When none is found and records exist below the current directory (searched four levels deep), the refusal lists them.
- **Who.**
  `--words` with at least one letter or digit marks the act as the owner's (`by: "owner"`, `via` the caller).
  Otherwise `--by`, else `MINIONS_BY`, else the worker of the batch whose worktree the call runs in, else `lead`; the name `owner` is refused there.
  `verdict` is by the reviewer named in the review and needs the review's code (7.6).
- **Structured input.**
  Commands that take JSON read it from `--file <path>`, from stdin when the argument `-` is given, and otherwise from the inbox: `report B3` reads `<root>/.minions/local/inbox/B3.json`, `verdict V2` reads `…/inbox/V2.json`.
  When the inbox path holds a space, a brief names instead a file of the same label in the system's temporary directory (`minions-inbox-<hash of the root>-B3.json`), whose path holds none, and `report` and `verdict` then read that file and no other: an agent that splits a path at spaces still writes where the tool reads, and a file that someone left in the record's own inbox is never taken for the one the brief asked for.
  The tool never reads stdin without `-`.
  A read inbox file is removed after the command succeeded.
- **Loose input.**
  Card lists accept `12`, `#12`, `12,13`, `12 13`, `12-15`, `tag:<t>`, `all`.
  Labels are case-insensitive.
  A criterion without a marker is accepted (6.3).
  When the tool had to interpret something it prints one line starting `read as:`.
- **Refusals.**
  The tool refuses for meaning, never for form.
  A refusal prints `minions: <what is wrong>` and a line `try: <the corrected command with the caller's values filled in>`, on stderr.
  The `try:` line is a command that works as printed from where the caller stands, so it carries `--root` when the caller gave one.
  When no single command sets it right, the line starts with `do:` and says what to do in words.
  Exit codes: 0 done, 1 refused, 2 unknown command or missing argument.
  `run` also exits 1 when the check it ran was red, and `gate` when the board is not ready.
- **Output.**
  Short.
  A command that changes the board prints one line of what happened and, where there is an obvious next move, a line `next: <command>`.
  `--json` prints the result as one JSON object for the read commands.
- **Own name.**
  When the tool prints a command for an agent to run, it prints `minions …` if a `minions` on `PATH` resolves to this installation, and `node "<absolute path>/minions.mjs" …` otherwise.
  An output of several lines (a digest, `owner`, `health`) says the long form once, in a first line `minions below is: node "<absolute path>/minions.mjs"`, and writes `minions` in the rest.
  A brief and a visit never shorten: they print the long form in every command when `minions` on `PATH` is another installation, since the agent that reads them runs each command as written.
  A prompt the engine hands an agent names the tool the engine runs, as `node <absolute path>/minions.mjs`, with no quote marks (a prompt takes none), never the bare name, because a remote agent finds `minions` on its own `PATH`.
  A tool path that does not fit that form (a space, or a character outside letters, digits and `. , : - _ /`) stops the agent from starting, and the owner is asked.
- **Small things.**
  Counts are worded in the singular and the plural (`1 card`, `2 cards`).
  A part that would read `0 of 0` is left out.
