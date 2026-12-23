## 10. The hub

### 10.1 What the hub answers

Nothing runs in the background unless someone starts `hub`, the one program of the machine (10.1.1).
It serves no page and no state of a board: who wants to see a board asks the tool (7).

| Route | Answer |
|---|---|
| `GET /ping` | `{ "id", "hub": true, "pid" }`: that this hub runs, by the id `hub.json` holds |

Every other request answers 404.

- The hub binds to the loopback address unless `--host` says otherwise, and answers only requests whose `Host` header names the loopback (`127.0.0.1`, `localhost`, `[::1]`), the address given with `--host`, or a name given with `--allow-host <name>`.
  Others get 403, which also stops a foreign site that points its own name at the loopback address.
  The hub sends no CORS headers.
- `hub --status` and `hub --stop` do not trust a recorded process number alone: `hub.json` also holds a random id that `GET /ping` returns, and they ask it first, at the address `hub` printed.
  A hub that does not answer is not called gone while its process lives: `--status` prints `no answer from <url>; its process <pid> still runs`, and `--stop` fails, keeps `hub.json` and says what to do.
- `hub --stop` returns only when the hub, the process that runs each restarted hub, and every engine and pass the hub started are gone, on every system, so a board's folder can be removed right after.
  It ends no engine: each ends by itself after the step it is in (Driving, below), and after two seconds the stop says which it waits for and what each is doing (`the hub is stopped; waiting for the step its engine is in to end: <board> (pid <n>): the push of main`), and that Ctrl-C ends only the wait; it says so again when what it waits for changes.
  It knows them by a file each has in `hub-started/` beside the settings (`pid`, `root`), which the hub writes when it starts one and into which that process beats while it lives. So the stop waits for each that still runs, whatever became of its board meanwhile: the pattern taken off the hub, the folder moved, the engine switched off, the hub restarted on new code, or an earlier hub ended outright.
  A process that only reuses the number of one that is gone beats into no such file, and is neither waited for nor ended.

### 10.1.1 One hub for every board of the machine

`hub [--port <n>] [--host <h>] [--allow-host <name>]… [--sync-every <seconds>]` starts one process that finds the boards of the machine, drives every one of them whose record says the engine is on, and carries every shared record it holds with `sync` (7.11).
It finds boards under folder patterns kept in the user's own settings, `settings.json` in `$MINIONS_HOME`, else `$XDG_CONFIG_HOME/minions` or `~/.config/minions` (`%APPDATA%\minions` on Windows), under `hub.find`.
`hub find add <pattern>`, `hub find remove <pattern>` and `hub find list` change and show them; `list` gives the number of boards each finds.
A pattern names folders: `~` is the home folder, `*` and `?` match within one folder name, `**` any depth up to eight (never into `.git`, `node_modules` or a hidden folder).
A matched folder that holds a record is a board; a worktree's copy of a record counts as its main checkout's.
The hub looks again every 5 seconds, so a record made after it started appears.
It listens on one fixed port: `--port`, else `hub.port` in the settings, else 4516; when that port is taken it refuses, and names the hub there when it is one (`another hub runs on port 4516: <url> (pid <n>)`).
It writes `hub.json` beside the settings (`pid`, `port`, `url`, `started`, `id`), prints the URL, and runs until stopped.
It keeps no state of its own: the settings and the records are all it reads, so it fits a user service (the guide gives the lines for Linux and macOS; the tool installs none).
`hub --status` prints the URL, the number of boards it holds and drives, the machine's line of what the work stands on, one line per board (`- <name>: <who drives it> · stands on <line>`) and the stale work with its moves, or `not running`; `hub --stop` ends it and every engine it started (10.1), and records nothing: each board's engine stays on in its record, and the next `hub` goes on from there.
A second `hub` with the same settings prints the running one's URL.
`hub agents <n>` sets `hub.agents` in the settings: at most that many agents run at once on the machine, over every board whose engine reads those settings; `hub agents none` removes it, and `hub agents` alone prints the limit, the agents running and the boards waiting.

`hub suites <n>` sets `hub.suites` in the settings: at most that many runs of configured checks (full suites) run at once on the machine, over every board that reads those settings; the default is 1, and `hub suites none` removes the limit. A run beyond it waits in a queue kept beside the settings and says once that it waits, naming what runs now; a landing's check, a gate's and a release's go ahead of the others, then the queue keeps the order of arrival. A run that waits has not started its time limit. A run the check's own command starts (a test board's check inside a suite) never waits for it. Probes do not take a place, and neither does a check whose command keeps its own time (`checks.<name>.queues`). The places say how many may stand in front of the runs: the checks that do not queue still run one at a time (7.5).
The places are those of the resource `suites`, which every machine has without naming it. Its line works as that of a `use`, beat included, and is kept in `suites.json` beside the settings; a command that waits in a line reads the table at each look and takes its lock only to write its place, a beat that is due or the resource, and a look that finds the lock busy saw nothing, so the command goes on waiting; `use suites -- <command>` stands in the same line. A full run started under a `use` of another resource takes its place among the suites; inside a full run a `use` of a resource not held yet is refused. `hub resource suites --keeper <address>` hands the line to a keeper, whose own `hub suites` sets the places; `--what` and `--drop` are refused for it. `hub suites` prints the limit, what runs and what waits, and names the machine of each run when runs of more than one machine, or of another one, stand in the line.
Every engine takes a seat in `agents.json` beside the settings, under a lock, before it dispatches or starts an agent; a seat stays taken while the agent's process lives.
An engine that finds no seat starts nothing more in that round and joins the line; it leaves the line at the end of a round in which it was not refused.
A free seat goes to the waiting board that holds the fewest seats, then to the one given a seat longest ago, then to the one that has waited longest.
While a board waits, its next moves wait for `a seat on this machine (<running> of <n> agents at once)`, its line of what the work stands on says so, its health has the indicator `seats` (`agents at once on this machine`), and `hub --status` shows the seats taken and the boards waiting.

`hub resource <name> --what "<what loads it>"` names a resource the machine shares, such as a GPU, and records it in the same settings under `hub.resources`; `hub resource <name> --drop` removes it, and `hub resource` alone lists each one with its sentence. Every board on the machine reaches a named resource with no `reach` of its own: a card filed with `--needs <name>` is dispatched on any of them, and is refused on a machine that neither names nor reaches the resource.

`hub key --new` makes the machine's key and keeps it in the settings as `hub.key`, in a file only the user reads; `hub key -` reads one from standard input, `hub key --drop` removes it, and `hub key` alone says only whether one is set. The key is never printed and never taken as an argument. `MINIONS_HUB_KEY` holds over the file.
`hub --door <host>` opens the door for other machines on an address of its own, on the port `--door-port` (default 4517), and records its address in `hub.json` as `door`. The door answers only requests under `/peer/<version>/`; this hub speaks `v1`, and a request of another version is refused with the versions it speaks. Every request there carries the key in `x-minions-key`: with no key set the hub refuses all of them, and a request with no key or another is refused without a part of the key. No board or act of the hub answers on the door, and the hub's own address answers no request of the door.
`GET /peer/v1/hello` answers the machine's name, the tool's version and the resources the hub keeps: those it names and hands on to no keeper.
`POST /peer/v1/resources/<name>/take` carries an entry (`id`, `machine`, and the `board`, `batch`, `folder` and `cmd` to show, `holds` when it holds already, `first` when it goes ahead) and puts it into the same `resources.json` the machine's own `use` writes, so both stand in one line; it is found again by its id and its machine, and each take is its beat. It answers `granted`, `waiting` with the number ahead and what uses the resource, or `lost` for an entry that says it holds and is no longer in the table, which takes no place; while the lock of the table is busy an entry that waits is told `waiting` and one that holds is told `granted`. `POST /peer/v1/resources/<name>/free` ends the entry. A resource the machine does not name is refused as `unknown` (`suites` never is), one it hands on to a keeper of its own as `kept-elsewhere`. An entry whose takes stopped is dropped once its beat stood still for six beats, counted by the hub's own clock and only over time the hub ran: a jump of its clock gives every entry a fresh lease.
`hub resource <name> --keeper <address>` records in the resource's settings the door of the hub of another machine that keeps its queue (`keeper`), and `--keeper none` takes it away; `--unreachable wait` records `unreachable: wait`, and `--unreachable run`, the default, takes it away. A `use` of a kept resource stands in the keeper's line through the door: it sends `take` every fifth of a beat while it waits and every beat while its command runs, with `holds` once it holds, and `free` at the end; a call with no answer within half a beat counts as unanswered. While it waits or holds there, its own machine keeps an entry for it in its own `resources.json`, marked with the keeper, which takes no place in that machine's line. A keeper with no answer at the first call, or a refusal (`key`, `no-key`, `unknown`, `kept-elsewhere`, or an answer that is not the door's), is told in one line that names the cause; then `run` puts the command in the machine's own line, and `wait` asks again until the keeper lets it in, saying the line again when the cause changes and every 60 beats. A keeper that answered and then goes silent while the command waits gets three beats before the setting applies. While the command runs, a keeper that does not answer changes nothing, and one that answers `lost` is told once and sent no `free`.
`hub resource` alone, for a kept resource, asks the keeper's `hello` and says whether it answers or why not, and lists this machine's own entries that hold or wait there.

**Driving.**
At every look (every 5 seconds) the hub starts, for each board whose last `engine` event says on, an engine process of its own (`_engine --root <board> --parent <hub pid> --via hub --url <the hub's address>`, 11), so a board whose tick is slow never delays another.
Each line an engine prints goes to the hub's output after the board's folder name.
When a board's engine is turned off, its record is no longer found, or it is driven on another machine, the hub stops that board's engine.
While an agent or a run that this record started is still open, a board turned off or moved keeps its engine, or gets one, until their ends are recorded; such an engine starts no work.
An engine that ends before 30 seconds is started again after a pause that doubles from 2 seconds up to a minute.
A board whose engine is off and that has `push.branch` set gets a pass of its own instead, at most once a minute and while no engine process holds it (`_engine --carry --root <board>`): it pushes what landed and reads the CI run of what it pushed (11, step 2), then ends.
A pass that left a push or a CI run to wait for exits 3, and the next one comes a minute later. After one that exits 0 the next comes once the record has changed, or after five minutes, for a target moved outside the board.
One pass runs on a board at a time (`local/carry.lock`). A hub that waits to restart on new code goes on starting these passes, so what lands meanwhile is pushed.
A file the hub cannot write for an engine or a pass it starts (`hub-started/`, beside the settings) stops nothing: the hub says in its output that `hub --stop` cannot wait for that process, and goes on.

**Reading the records.**
One reader, in a thread of its own beside the hub's answers, holds the record of each board, and everything in the hub that asks about a board asks it: what drives the engines, the passes that push, the watch's messages to a lead, the clearing of logs.
It reads an entry once, at the hub's start or when it comes, and adds it to the board it holds; it reads a record whole again only when a file of it was rewritten or an entry came that belongs before the last one, as another clone's may.
A look at a record that did not change reads nothing.
Only a board with a lead thread is held whole; of another board the reader holds its entries, and builds the board once a day to clear its logs.
The reader also finds the boards, so what has to be waited for in place, such as git or a slow disk, is waited for there: the hub answers while the reader works or waits, and at its start it needs no part of a record before its first answer.
A look of the reader that has not come back within a minute is told in the hub's output and by `hub --status` (`its look at the boards that began at <time> has not come back: until it does, no event of a watch is sent to a lead, and no engine starts or stops for what came since`; `lookSince` in `hub.json` and in `--json`), and the output says when it came back.

**One driver per board.**
An engine holds `local/engine.lock` while it runs and writes there `holder.json` (`pid`, `via`: `hub`, `url`, `parent`, `machine`, `started`).
The hub starts no engine for a board whose lock a live process holds.
An engine that cannot take the lock because a live process holds it prints who holds it and ends.
An engine whose hub is gone (its input ended, or the parent's process is dead), or that gets SIGTERM, ends after the step it is in (11.1) and lets go of the lock; until then it is named `the engine of a stopped hub (pid <n>)`, and a new hub starts its own engine once the lock is free.
A hub whose code changed, or whose plugin has a newer installed copy, first pauses its engines: each ends the step and the landing it is in, begins no other round or landing, and keeps its lock; the hub starts no engine meanwhile, restarts once nothing runs, and the new hub's engines go on with the agents at work and the batches that wait.
It waits for a round only when the engine that holds the lock makes it and that engine's hub lives; a landing it always waits for.
A lock that names no live holder (one being taken, or left by a process stopped while it took it) is waited for, up to 15 s, and then taken.

**The machine that drives a shared board.**
`engine on` records the machine's name in the `engine` event (`machine`): `machine` in the settings, else the host name.
On a board started with `--shared`, an engine on a machine of another name makes no move, not even the reconciling of agents and runs, and prints `the engine of this shared board runs on <machine>: this machine does not drive it; the owner's words move it here (engine on --words "…")`; the engine's `why` is `it runs on <machine>` and `lead` is `the engine on <machine>`.
An engine on a shared board whose record names no machine writes its own name there.
Such a claim by the engine counts only while the board is on and names no machine, so it never outranks the owner's own move, whatever order the records meet in.
`engine on` with the owner's words on that machine moves it (`engine on: moved here from <machine>`).

**What the work stands on.**
For each board `hub --status --json` gives `stands`: `on` (`owner`, `gates`, `credit`, `outside`, `away` or `nothing`), `line`, `counts` (things on the owner, pull requests waited for, credit, questions outside, repositories with no checkout here), `agents` at work and `stale` (each stale batch and stalled review with `label`, `text` and its `move`).
With the engine off the board stands on the owner.
With it on: credit when agents cannot run for credit or a daily budget, nothing while agents work or work is starting, else the first of the owner, the gates, people outside and a place this machine cannot reach that holds anything; the others that hold something follow after `· also`.
The owner's count is what his queue holds (7.3); a board that stands on nothing while things wait for whoever leads it says so (`nothing on the owner: 2 things wait for whoever leads the board`, with the engine off `nothing on the owner: the engine is off; 2 things wait for whoever leads the board`), so a board never says it waits on him for what an agent has to write first.
`machine` there gives the same for the machine (`name`, `on`, `line`, `head`, `counts`, `agents`, `driven`, `stale`): `<name> stands on <line> · holds <k> of <n> boards`, where only boards whose engine is on decide what it stands on.
`head` of `machine` is, a short form without the machine's name (`8 agents at work · 39 things wait on you`, then credit, boards with the engine off or undriven, and a place that cannot be reached, each only when it holds).

A board whose record cannot be read is named with the reason (`- <name>: cannot be read: <reason>`), and the others are not affected.
What stops a board counts among what waits on the owner in `head`: an engine that is off with work left while no session leads, and credit that is used up.
A board's `key` is its folder name with a short hash of its path.
