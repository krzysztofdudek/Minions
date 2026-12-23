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
  `--words` with at least one letter or digit marks the act as the owner's (`by: "owner"`, `via` the caller); from an agent of the board it is refused (4.1).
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
  An option a command does not use is refused and named, never dropped, also one that only another form of the command takes, and the `try:` line is the call without it.
  `--words` is such an option on a command that records nothing (`filed` searches by it), `--file` on one that reads no file, and `--version` beside any command.
- **Refusals.**
  The tool refuses for meaning, never for form.
  A refusal prints `minions: <what is wrong>` and a line `try: <the corrected command with the caller's values filled in>`, on stderr.
  The `try:` line is a command that works as printed from where the caller stands, so it carries `--root` when the caller gave one.
  The line stays one line: a value that holds a line break is written as `$'…'`, which bash and zsh read back as it was given.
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
  The session start is the exception: where `minions` on `PATH` does not resolve to this installation, it writes the long form once, in its first line, which also holds the board, and says in one sentence that `minions` in the lines below stands for it, since the console runs each command as written.
  A brief and a visit never shorten: they print the long form in every command when `minions` on `PATH` is another installation, since the agent that reads them runs each command as written.
  A prompt the engine hands an agent names the tool the engine runs, as `node <absolute path>/minions.mjs`, never the bare name, because a remote agent finds `minions` on its own `PATH`.
  A path with a space or another character outside letters, digits and `. , : - _ /` (a folder such as `Jan Kowalski` on Windows) goes in single quotes, `node '<absolute path>/minions.mjs'`, which a POSIX shell and PowerShell both read as they stand; only a path that holds a single quote or a control character stops the agent from starting, and the owner is asked.
- **Another copy of the tool.**
  Two copies of the tool can report the same version and still run different code, so a copy is told by its code: a hash of `minions.mjs` and the files beside it in `lib/`, line ends left out, so a checkout of the same commit at another path is the same copy.
  An engine writes its copy (its path and code) into its lock when it takes it, and every write to the record notes the copy that made it in `local/tool.json`.
  While an engine runs on this machine, a command that writes to the record, run from a copy whose code differs from the engine's, is refused and records nothing; its `try:` line is the same command with the engine's tool.
  With no engine running, such a command from a copy whose code differs from the copy that last wrote to the record is recorded and prints one warning on stderr naming both copies.
  The read commands (those that print and change nothing of their own: `show`, `next`, `brief`, `health`, `owner` and the rest) are never refused or warned for the copy they run from, nor is the engine itself.
- **Small things.**
  Counts are worded in the singular and the plural (`1 card`, `2 cards`).
  A part that would read `0 of 0` is left out.
