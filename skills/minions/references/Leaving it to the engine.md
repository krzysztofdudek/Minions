# Minions: Leaving it to the engine

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## Leaving it to the engine

`minions serve --drive` runs the board without a session: it dispatches, starts agents through T3 Code, lands and reviews by the policy; a single decision it raises no agent for: the watch sends it to the lead's thread. It needs a runner, and choosing one is the owner's (`minions runner preset <t3|t3-workflow> --words "…"`), because it decides what an unattended agent may do on the machine. Minions starts agents only through T3 Code: `t3-workflow` starts each agent as a step of a T3 workflow (T3 Code's runs of agents as steps of a script, kept off his thread list; T3 has a switch for them, which the refusal names when it is off), `t3` as a thread on his thread list. A board that still holds a runner of an earlier version (`claude`, `codex`, `copilot`, `cursor`) starts no agent until he switches it. The engine never invents work: when Ready is empty it waits. A card outside its window (`edit --window`) is passed over: the engine starts no worker or reviewer on it until the window opens, starts the next Ready cards meanwhile, and stops no agent already at work on it.

**Before you start it**, in this order:

1. His words choose the runner: `minions runner preset <t3|t3-workflow> --words "…"`. It is refused while T3's workflows are off for `t3-workflow`, and says how to turn them on: ask him to, or to choose `t3`, and go on with other work meanwhile.
2. `minions runner test worker` starts one short trial agent and prints what came back. When it does not answer `ready`, do not turn the engine on: tell him in one line what it printed, and `minions runner` shows what is set.
3. `minions next` prints `engine tags:`. When the work he wants done is not on that list, his words put it there: `minions set engine.tags "<tags>" --words "…"`. An empty list starts almost nothing ([The settings](<The settings.md>) under `engine.tags`).
4. A landing check is set (`minions config`). Without one, work lands unverified by a machine: ask him for one (`minions set checks.fast.cmd "<command>" --words "…"`) before you turn the engine on.

After it starts, `minions serve --status` prints the board's address and `minions next` says the engine is on and what it starts next.

**When `minions hub` runs on this machine** (`minions hub --status`), it drives every board whose engine is on: `minions engine on --words "<his words>"` is all, and you start no service and no `serve`.

**Otherwise it has to outlive your session.** A process started from your shell can end with the session, also behind `nohup` or `setsid`, so do not start the engine there. Take the first way you can.

1. **A service of the user** (Linux with systemd). In the project folder, in this order: `minions serve --stop` (a board page already served there would take the service's place), `minions engine on --words "<his words>"`, then:

   `systemd-run --user --collect --unit=minions-<project> --working-directory="$PWD" --setenv=PATH="$PATH" "$(command -v node)" "<this skill's folder>/scripts/minions.mjs" serve`

   `<project>` is the project folder's name.

   A plain `serve` drives the board while the engine is on (`engine on`), as `serve --drive` does. A moment later `minions serve --status` prints the board's address, `journalctl --user -u minions-<project>` shows what the engine did, and `minions serve --stop` ends it. The service gets your `PATH`, where the runner is found, and not the other variables of your shell: give each one the runner needs its own `--setenv`. It does not come back after a restart of the machine: after one, run `minions next` and the line above again.
2. **A terminal that stays open** is one he opens and keeps open himself. You run nothing there; you give him the line below.

**Where you cannot** (no systemd, as on macOS or Windows, or `minions serve --status` still says `not running`), give him one line to run in such a terminal, with both paths written out and his words quoted for his shell:

`cd "<project folder>" && node "<this skill's folder>/scripts/minions.mjs" serve --drive --words "<his words>"`

Run `minions serve --stop` first, so no server of yours holds the board and nothing says the engine is on before he runs it. A service on macOS (a launchd agent) was not tried, so do not set one up on this page's word.

## When the engine is silent

`minions next` and the board page say when the engine made no round for `engine.gap` minutes. Find where it should run (`minions hub --status`, or `minions serve --status`), read what it did (`journalctl --user -u minions-<project>` for the service, `minions doctor` for the machine and the record), and start it again the way it was started above; `minions engine on` again needs his words only when the record says the engine is off. When it is refused for another cause than a missing runner, the refusal names it.

## Taking the board back

`minions engine off` starts nothing new. Running agents finish and report, and a report that is green still lands by itself while `land.auto` is on. With `push.branch` set, the hub (or `serve`) still pushes what landed and reads its CI run onto the board: push nothing by hand. From then on you drive by hand ([Driving by hand](<Driving by hand.md>)): a batch that comes back or stalls is yours, and `minions next` offers its move.
