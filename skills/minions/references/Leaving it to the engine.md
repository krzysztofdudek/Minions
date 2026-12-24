# Minions: Leaving it to the engine

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## Leaving it to the engine

With the engine on (`minions engine on`), the machine's hub (`minions hub`) runs the board without a session: it dispatches, starts agents through T3 Code, lands and reviews by the policy; a single decision it raises no agent for: the watch sends it to the lead's thread. It needs a runner, and choosing one is the owner's (`minions runner preset t3-workflow --words "…"`), because it decides what an unattended agent may do on the machine. Minions starts agents only through T3 Code: `t3-workflow` starts each agent as a step of a T3 workflow (T3 Code's runs of agents as steps of a script, kept off his thread list; T3 has a switch for them, which the refusal names when it is off). A board that still holds a runner of an earlier version (`claude`, `codex`, `copilot`, `cursor`) starts no agent until he switches it. The engine never invents work: where the target does not meet a criterion of an agreed requirement under its tags, and no unfinished card names it, it files the card itself (at most two criteria a card); when Ready is empty it waits. A card outside its window (`edit --window`) is passed over: the engine starts no worker or reviewer on it until the window opens, starts the next Ready cards meanwhile, and stops no agent already at work on it.

**Before you start it**, in this order:

1. His words set the runner: `minions runner preset t3-workflow --words "…"`. It is refused while T3's workflows are off, and says how to turn them on: ask him to, and go on with other work meanwhile.
2. `minions runner test worker` starts one short trial agent and prints what came back. When it does not answer `ready`, do not turn the engine on: tell him in one line what it printed, and `minions runner` shows what is set.
3. `minions next` prints `engine tags:`, those of this machine: each machine of a shared board sets its own and turns its own engine on. When the work he wants done is not on that list, his words put it there: `minions set engine.tags "<tags>" --words "…"`. An empty list starts almost nothing ([The settings](<The settings.md>) under `engine.tags`).
4. A landing check is set (`minions config`). Without one, work lands unverified by a machine: ask him for one (`minions set checks.fast.cmd "<command>" --words "…"`) before you turn the engine on.

**When `minions hub` runs on this machine** (`minions hub --status`), it drives every board whose engine is on: `minions engine on --words "<his words>"` is all, and you start nothing. When `--status` does not name this board, tell the hub where it lies: `minions hub find add "<project folder>"`. Within a few seconds `minions hub --status` says the hub drives it, and `minions next` says the engine is on and what it starts next.

**Otherwise start the hub, and it has to outlive your session.** It drives every board under its patterns whose engine is on, so `minions hub find list` first: a pattern that brings in other boards with their engine on starts their work too. A process started from your shell can end with the session, also behind `nohup` or `setsid`, so do not start the hub there. In both ways below, first `minions hub find add "<project folder>"` and `minions engine on --words "<his words>"`. Take the first way you can.

1. **A service of the user** (Linux with systemd):

   `systemd-run --user --collect --unit=minions-hub --setenv=PATH="$PATH" "$(command -v node)" "<this skill's folder>/scripts/minions.mjs" hub`

   A moment later `minions hub --status` prints the hub's address and the board's line, `journalctl --user -u minions-hub` shows what the engine did, and `minions hub --stop` ends it. The service gets your `PATH`, where the runner is found, and not the other variables of your shell: give each one the runner needs its own `--setenv`. It does not come back after a restart of the machine: after one, run `minions next` and the line above again.
2. **A terminal that stays open** is one he opens and keeps open himself. You run nothing there; you give him the line below.

**Where you cannot** (no systemd, as on macOS or Windows, or `minions hub --status` still says `not running`), give him one line to run in such a terminal, with the path written out:

`node "<this skill's folder>/scripts/minions.mjs" hub`

A service on macOS (a launchd agent) was not tried, so do not set one up on this page's word.

## When the engine is silent

`minions next` says when the engine made no round for `engine.gap` minutes. Find where it should run (`minions hub --status`), read what it did (`journalctl --user -u minions-hub` for the service, `minions doctor` for the machine and the record), and start it again the way it was started above; `minions engine on` again needs his words only when the record says the engine is off. When it is refused for another cause than a missing runner, the refusal names it.

## Taking the board back

`minions engine off --why "<one line>"` starts nothing new. Running agents finish and report, and a report that is green still lands by itself while `land.auto` is on. With `push.branch` set, the hub still pushes what landed and reads its CI run onto the board: push nothing by hand. From then on you drive by hand ([Driving by hand](<Driving by hand.md>)): a batch that comes back or stalls is yours, and `minions next` offers its move.
