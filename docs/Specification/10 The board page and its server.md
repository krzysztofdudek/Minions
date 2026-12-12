## 10. The board page and its server

### 10.1 Server

`serve [--port <n>] [--host <h>] [--drive]` starts one process for this record: the HTTP server, and the engine when `--drive` is given or the `engine` event says on.
Default host `127.0.0.1`, default port the first free one from 4517.
It writes `local/server.json`, prints the URL, and runs until stopped.
`serve --stop` stops it and records the engine as off (`stopped the server at <url>; the engine is off`), also when no server runs, so a later plain `serve`, which a console runs to show the board, starts no agent; only `serve --drive` or `engine on` with the owner's words turns it on again.
`serve --status` prints the URL or `not running`.
A second `serve` for the same record prints the running one's URL and exits.
With `--drive` it first turns the engine on, under the same conditions as for the first, and says so after the URL (`; the engine is on now`, or `; the engine was on already`): the running server's engine picks it up.

Nothing runs in the background unless someone starts `serve`.

| Route | Answer |
|---|---|
| `GET /` | the page |
| `GET /icon.svg` | the page's icon, `image/svg+xml` |
| `GET /state` | the JSON of 10.2, with what changed counted from the start of today; `GET /state?since=<time>` counts it from that moment instead (4.1), and records nothing |
| `GET /events` | a server-sent event stream; one `change` event whenever the record's event files or a run's or agent's log change (file watching with a 2 s polling fallback), carrying the highest `n` |
| `GET /done` | what an earlier page recorded as done on it, kept by the board in `local/done.json` for two days; nothing adds to it now |
| `GET /log/<R or A>?tail=<n>` | the tail of a run's or an agent's output as text |
| `GET /log/<A>?as=messages&after=<line>` | an agent's output as messages, from the line after `after`: `{ "next": <last line read>, "items": [ { "line", "kind", "title", "text", "raw", "service" } ] }` (11.2) |
| `GET /log/<A>?as=text` | the same messages as plain text a person reads, without the service rows: each message's kind and title on one line, its text under it |
| `GET /exhibit/<card>/<file>` | an exhibit file; the JSON gives its address relative to the page, `exhibit/<card>/<file>` |
| `POST /act` | the engine's switch, `{ "do": "engine", "on": true or false }`; the answer is `{ "ok": true, "said": "<the tool's answer line>" }` or `{ "ok": false, "said": "<refusal>" }`; any other act answers 404 |

The page changes nothing on the board but the engine's switch (the owner's word of 2026-12-07): `engine` is recorded `by: "owner"`, `via: "board"`, with `words` the text the owner typed, or `Pause` or `Resume` when he typed none. Every other act is said to an agent or run as a command, and `POST /act` answers any other `do`, and any other `POST`, with 404, under the hub too.

The server acts for the owner, so it makes sure a request comes from its own page:

- It binds to the loopback address unless told otherwise, and answers only requests whose `Host` header names the loopback (`127.0.0.1`, `localhost`, `[::1]`) or a name given with `--allow-host <name>` (for a share under another name).
  Others get 403.
  This also stops a foreign site that points its own name at the loopback address.
- The server makes a token at start and writes it into the page it serves.
  `POST /act` needs the token in the header `X-Minions-Token`, a JSON content type, and, when the browser sends an `Origin`, an origin whose host is the request's `Host`.
  The server sends no CORS headers, so a page of another site can neither read the token nor send the header.
- An exhibit is served with `Content-Security-Policy: sandbox allow-scripts` and `X-Content-Type-Options: nosniff`: a page an agent attached runs apart from the board and cannot act on it.
  The page shows exhibits in a sandboxed frame.
- The `add` action takes no probe.
  Probes are registered from the command line.
- Every answer but an exhibit carries `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'`, so no other site can put the board in a frame and steer the owner's clicks.
  An exhibit carries `frame-ancestors 'self'` beside its sandbox.
- A name or address given with `--host` is allowed as a `Host` too, so the address `serve` prints always answers.
- `serve --stop` ends the server and the engine it started, on every system, and returns only when both are gone, so the record's folder can be removed right after.
- `serve --status` and `serve --stop` do not trust a recorded process number alone: `server.json` also holds a random id that `GET /ping` returns, and they ask it first, at the address `serve` printed.
  A server that does not answer is not called gone while its process lives: `--status` prints `no answer from <url>; its process <pid> still runs`, and `--stop` fails, keeps `server.json` and says what to do (it still records the engine as off).
  When another server answers at that address, the recorded one is gone.
  `hub --status` and `hub --stop` do the same with `hub.json`.

### 10.1.1 One page for every board of the machine

`hub [--port <n>] [--host <h>] [--allow-host <name>]… [--sync-every <seconds>]` starts one process that serves every board it finds, with the same code and page as `serve`, and drives every one of them whose record says the engine is on, and carries every shared record it holds with `sync` (7.12).
It finds boards under folder patterns kept in the user's own settings, `settings.json` in `$MINIONS_HOME`, else `$XDG_CONFIG_HOME/minions` or `~/.config/minions` (`%APPDATA%\minions` on Windows), under `hub.find`.
`hub find add <pattern>`, `hub find remove <pattern>` and `hub find list` change and show them; `list` gives the number of boards each finds.
A pattern names folders: `~` is the home folder, `*` and `?` match within one folder name, `**` any depth up to eight (never into `.git`, `node_modules` or a hidden folder).
A matched folder that holds a record is a board; a worktree's copy of a record counts as its main checkout's.
The hub looks again every 5 seconds, so a record made after it started appears.
It listens on one fixed port: `--port`, else `hub.port` in the settings, else 4516; when that port is taken it refuses, and names the hub there when it is one (`another hub runs on port 4516: <url> (pid <n>)`).
It writes `hub.json` beside the settings (`pid`, `port`, `url`, `started`, `id`), prints the URL, and runs until stopped.
It keeps no state of its own: the settings and the records are all it reads, so it fits a user service (the guide gives the lines for Linux and macOS; the tool installs none).
`hub --status` prints the URL, the number of boards it holds and drives, the machine's line of what the work stands on, one line per board (`- <name>: <who drives it> · stands on <line>`) and the stale work with its moves, or `not running`; `hub --stop` ends it and every engine it started, and records nothing: each board's engine stays on in its record, and the next `hub` goes on from there.
A second `hub` with the same settings prints the running one's URL.
`hub agents <n>` sets `hub.agents` in the settings: at most that many agents run at once on the machine, over every board whose engine reads those settings; `hub agents none` removes it, and `hub agents` alone prints the limit, the agents running and the boards waiting.

`hub suites <n>` sets `hub.suites` in the settings: at most that many runs of configured checks (full suites) run at once on the machine, over every board that reads those settings; the default is 1, and `hub suites none` removes the limit. A run beyond it waits in a queue kept beside the settings and says once that it waits, naming what runs now; a landing's check, a gate's and a release's go ahead of the others, then the queue keeps the order of arrival. A run that waits has not started its time limit. A run the check's own command starts (a test board's check inside a suite) never waits for it. Probes do not take a place.
Every engine takes a seat in `agents.json` beside the settings, under a lock, before it dispatches or starts an agent; a seat stays taken while the agent's process lives.
An engine that finds no seat starts nothing more in that round and joins the line; it leaves the line at the end of a round in which it was not refused.
A free seat goes to the waiting board that holds the fewest seats, then to the one given a seat longest ago, then to the one that has waited longest.
While a board waits, its next moves wait for `a seat on this machine (<running> of <n> agents at once)`, its line of what the work stands on says so, its health has the indicator `seats` (`agents at once on this machine`), and the hub's first line and `hub --status` show the seats taken and the boards waiting.

**Driving.**
At every look (every 5 seconds) the hub starts, for each board whose last `engine` event says on, an engine process of its own (`_engine --root <board> --parent <hub pid> --via hub --url <board's address in the hub>`), the same engine `serve` starts (11), so a board whose tick is slow never delays another.
Each line an engine prints goes to the hub's output after the board's folder name.
When a board's engine is turned off, its record is no longer found, or it is driven on another machine, the hub stops that board's engine.
While an agent or a run that this record started is still open, a board turned off or moved keeps its engine, or gets one, until their ends are recorded; such an engine starts no work.
An engine that ends before 30 seconds is started again after a pause that doubles from 2 seconds up to a minute.

**One driver per board.**
An engine holds `local/engine.lock` while it runs and writes there `holder.json` (`pid`, `via`: `hub` or `serve`, `url`, `parent`, `machine`, `started`).
The hub starts no engine for a board whose lock a live process holds.
`serve` on a board whose engine another live process holds prints `<the hub at <address> | a server at <address>> (pid <n>) drives this board; nothing more is started` and starts nothing; with `--drive` it still turns the engine on first.
An engine that cannot take the lock because a live process holds it prints who holds it and ends.
An engine whose hub or server is gone (its input ended, or the parent's process is dead), or that gets SIGTERM, ends after the step it is in (11.1) and lets go of the lock; until then it is named `the engine of a stopped hub (pid <n>)`, and a new hub starts its own engine once the lock is free.
A hub whose code changed, or whose plugin has a newer installed copy, first pauses its engines: each ends the step and the landing it is in, begins no other round or landing, and keeps its lock; the hub starts no engine meanwhile, restarts once nothing runs, and the new hub's engines go on with the agents at work and the batches that wait.
It waits for a round only when the engine that holds the lock makes it and that engine's hub or server lives; a landing it always waits for.
A lock that names no live holder (one being taken, or left by a process stopped while it took it) is waited for, up to 15 s, and then taken.

**The machine that drives a shared board.**
`engine on` and `serve --drive` record the machine's name in the `engine` event (`machine`): `machine` in the settings, else the host name.
On a board started with `--shared`, an engine on a machine of another name makes no move, not even the reconciling of agents and runs, and prints `the engine of this shared board runs on <machine>: this machine does not drive it; the owner's words move it here (engine on --words "…")`; the engine's `why` is `it runs on <machine>` and `lead` is `the engine on <machine>`.
An engine on a shared board whose record names no machine writes its own name there.
Such a claim by the engine counts only while the board is on and names no machine, so it never outranks the owner's own move, whatever order the records meet in.
`engine on` with the owner's words on that machine moves it (`engine on: moved here from <machine>`).

**What the work stands on.**
Each board in `/state` carries `stands`: `on` (`owner`, `gates`, `credit`, `outside`, `away` or `nothing`), `line`, `counts` (things on the owner, pull requests waited for, credit, questions outside, repositories with no checkout here), `agents` at work and `stale` (each stale batch and stalled review with `label`, `text` and its `move`).
With the engine off the board stands on the owner.
With it on: credit when agents cannot run for credit or a daily budget, nothing while agents work or work is starting, else the first of the owner, the gates, people outside and a place this machine cannot reach that holds anything; the others that hold something follow after `· also`.
The owner's count is what his queue holds (7.3); a board that stands on nothing while things wait for whoever leads it says so (`nothing on the owner: 2 things wait for whoever leads the board`, with the engine off `nothing on the owner: the engine is off; 2 things wait for whoever leads the board`), so a board never says it waits on him for what an agent has to write first.
`machine` in `/state` gives the same for the machine (`name`, `on`, `line`, `head`, `counts`, `agents`, `driven`, `stale`): `<name> stands on <line> · holds <k> of <n> boards`, where only boards whose engine is on decide what it stands on.
The first line of the hub page's `Boards` screen is `head` of `machine`, a short form without the machine's name (`8 agents at work · 39 things wait on you`, then credit, boards with the engine off or undriven, and a place that cannot be reached, each only when it holds), with the stale work under it; each board's card carries its own.

| Route | Answer |
|---|---|
| `GET /` | the hub page |
| `GET /state` | `{ "at", "patterns", "machine", "boards": [ { "key", "name", "root", "url", "goal", "columns": { "<column>": <count> }, "batches", "lead": { "who", "line", "at" }, "waiting", "stops", "engine": { "on", "machine", "elsewhere", "driver": { "via", "url", "pid", "here", "text" }, "process" }, "stands", "tags", "turn", "error" } ], "later": [put off…], "items": [item…], "answered": [ { "words", "via", "at", "became": [line…] } ] }` (`later` is listed board by board in the order of `boards`, and within a board as `owner` lists it: questions, then pull requests, then his own tasks, each in the order the board holds them; the second at which each was put off never orders it, so two things put off in the same second always stand the same way); `?scan` looks for boards first and starts or stops their engines before it answers; `process` is the pid of the engine process this hub runs for the board, or `null` |
| `GET /events` | a `change` event whenever a board appears, goes, or its record, runs, agents or server change |
| `* /b/<key>/…` | the routes of 10.1 for that board, answered by the board server's own code; `/b/<key>` moves to `/b/<key>/` |

A board's `key` is its folder name with a short hash of its path.
`lead` says who leads the board now, by the same answer as the board's own page (10.2): the engine (on another machine for a shared board driven there), else the sessions that hold work or open reviews, else nobody, which with the engine on says that nothing drives it.
A board whose record cannot be read carries `error` with the reason and holds no items; the others are not affected.

An item is one thing that waits on the owner, with its board.
`items` holds, for every board, the entries of `waiting` (10.2: questions with their five parts, and pull requests that wait only on his merge) and his own tasks (`kind` `task`, with `holds` the number of cards that wait for it and `waits` their numbers), each with `board`, `boardName`, `titles` (the titles of the cards it names, by number), `roles` (the role of whoever wrote it) and `open` (the hub address that opens it, `#/b/<key>/turn/<id>`).
Nothing else is an item: no idea, card in consideration or agreed requirement unless a question was written about it, nothing that waits for whoever leads a board (7.3) and nothing put off.
`items` is ordered by `holds`, highest first, then by `since`.
The hub counts a board's stops in `stops`: an engine that is off with work left, and credit that is used up.
Its `waiting` is the items plus those stops.
The page does not add them.
`turn` holds what the stops are made of: `engine` (`on`, `why`), `engineAt`, `wip`, `holds`, `lead`, `ready` and `doing`.

The page's first screen is the board page's `For you` (10.2) across every board: the same list, layout, order, names, keys and folded lines, with the board's name on each row and over the open item.
It has no board filter and posts no act: the owner answers to an agent by the name each item carries.
`answered` is what agents recorded in his name today on every board, newest first.
The second screen, `Boards` (`#/boards`), holds the machine's first line with the stale work and its moves, the boards, and what he put off, each with what to tell an agent to bring it back now (`Q3: now`).
The hub puts its page together when it serves it, from the board page's own style and code.
A board opens in a frame under the hub's bar, with its own page and its engine's switch, which reaches only its record.
The guards of 10.1 hold for the hub and for every board in it: the `Host` check, the token of the hub page and of each board page, the JSON and origin checks of `POST /act`, the exhibit sandbox.
The hub page carries `frame-ancestors 'none'`; a board's answers inside the hub carry `X-Frame-Options: SAMEORIGIN` and `frame-ancestors 'self'`, so only the hub frames them.
The board page reaches its server by relative addresses, so the same page works at `/` and under `/b/<key>/`.

`serve` on a board that a running hub holds prints `the hub holds this board: <address>` and starts nothing, unless `--drive` is given or the board's engine is on.

### 10.2 State JSON

`board --json` and `GET /state` return one object:

```
{ "n": <highest n>, "at": "<time>",
  "board": { "goal", "root", "loop", "mode", "intake", "target", "landCheck",
             "engine": { "on", "idle", "why", "waitsOnOwner": <how many things in the owner's queue hold work: questions that hold cards, his own tasks that hold cards, pull requests he merges> }, "lead": { "who": "engine|session|nobody", "sessions": [<name>] }, "budget": { "agents", each as { "used", "limit" } }, "credit", "holds": [ … 11.4 ] },
  "tags": [ { "tag", "family" (null without one), "title", "declared", "done", "total", "state", "notes": ["1 rule pinned", …] } … every tag that exists; a tag with criteria or a title is `declared` ],
  "families": [ "<family>", … every family a tag of the board has, by name ],
  "plan": { "tags": [ { "tag", "family" (null without one), "title", "state": "open|parked|closed", "criteria", "hold" } … every tag that exists ],
            "cards": [ { "no", "plain", "kind", "column", "word", "tags", "refs", "area", "after", "from", "to", "waits": [ { "card" } or { "text" } ], "look" } … every card ],
            "changes": { "since", "start", "counts": { "new", "reworded", "moved", "state", "dropped" }, "others": { "rules", "settings", "engine", "other" },
                         "cards": [ { "no", "kinds", "reworded", "diff", "more", "moved", "states", "was", "struck", "before", "n", "at" } … the newest first ] } },
  "tree": { "tags": [ { "tag", "parent", "title", "state", "all", "done", "left", "owner", "back", "work" } … every tag, in the order of its first card not done ],
            "order": [<no>, … every card not done, dropped or put away, work in hand first, then the whole order ],
            "cards": { "<no>": { "text", "tone": "work|back|owner|done|plain", "agent", "holds" } … every card } },
  "columns": { "ideas": [card…], "considering": [card… with "plain", "exhibits": [ { "file", "caption", "url" } ], "considered"], "ready": [card…], "doing": [ { "batch", "session", "worker", "model", "secs", "line", "alive", "attempt", "cards": [card…] } ],
               "checking": [card…], "done": { "count", "latest": [card…30] }, "parked": { "count", "latest": [card…10] } },
  "reviews": [ { "label", "kind": "batch|debt", "repo", "area", "reviewer", "since", "batches": ["B1", …], "cards": [<no>, …] } … every open review ],
  "handed": [ { "batch", "text", "worker", "session", "model", "at", "cards": [<no>], "line" } … every batch a session handed out and still holds ],
  "intake": { "label": "the lead's intake of the last day", "cards": [ { "no", "title", "did": "taken|put|dropped|handed", "undo": "drop|bring back|null" } ], "lines": [ { "text": "<the lead's --line sentence>", "cards": [<no>] } ], "rules": [ { "no", "label": "D<n>", "text", "by", "was", "now", "back", "reach": "<its reach before and now, or taken back>", "undo": "back|null", "say": "D<n>: take the narrowing back|null" } ] } or null when the lead took, put away and dropped nothing and no agent narrowed a rule of the owner in the last 24 hours (`owner --json` carries the same object under `intake`),
  "waiting": [ { "kind": "question|merge", "item" (what `later` takes), "label", "title", "default", "options", "parts" (a question), "since", "holds": <cards held>, "exhibits": […], "ref", "cards", "by", "card", "name" (what the owner says to an agent, 10.3), "say": [ { "said", "means" } ], "tick" (the card whose tick a question asks, or `null`) } ],
  "settle": [ { "kind": "tick|ideas|considering|markers|refs|away|stalled", "line", "cards": [<no>], "lead": "L<n>" (its open lead call) or null, "console": <true when no lead will take it> } … what waits for whoever leads the board (7.3) ],
  "outside": [ { "label", "title", "who", "default", "since", "holds", "cards", "line", "cmd" } ],
  "order": [<no>, … every card not started, in the whole order (6.1) ],
  "own": [ { "no", "title", "plain", "why", "proposed", "by", "since", "holds": [<no>…], "refs", "from", "related", "place", "name", "say" } … the owner's own tasks not done ],
  "answered": [ { "words", "via", "at", "became": [line…] } … each sentence recorded in the owner's name today, newest first ],
  "branches": { "periods": { "day", "week", "all" } (where each period starts: 24 hours and 7 days back, `null` for everything),
                "tops": [ { "no", "title", "plain", "under": [<no>…], "requirements", "cards", "waiting", "atWork", "periods" } … every top branch of the requirement tree, by number ],
                "subs": [ { "no", "title", "plain", "top", "requirements", "cards", "waiting", "atWork", "periods" } … every branch right under a top branch ],
                "none": { "cards", "waiting", "atWork", "periods" } (the cards with no place yet) } (null while the tree has no branch),
  "requirements": [ card… with "plain", "column" (`agreed`, `delivered`), "line", "done", "seen", "delivered", "delivered_by", "cut_finished", "changed", "diff", "cut": [ { "no", "title", "column", "earlier" } ] ],
  "merges": { "count", "areas": ["<area>", …], "batches": [ { "batch", "url", "base", "area", "repo", "on", "cards": [<no>] } ] },
  "owed": [ { "label", "no", "ref", "system", "key", "moment", "when", "text", "since", "cards", "state", "closed" } ],
  "agents": [ { "label", "by": "engine|session", "role", "on", "model", "secs", "tokens", "line", "alive" } … every agent at work, and the last 20 of the others ],
  "health": { each indicator of 9 as { "value", "level": "ok|warn|bad|plain", "detail" } },
  "words": [ { "words", "what", "via", "at" } ],
  "feed": [ { "at", "text", "level" } … the last 50 events as lines ] }
```

`feed` is the record's last 50 events, newest first, except the state of a reference (`ref.state`), each read as one line:
`at` is when it was recorded;
`text` says what happened in one sentence, names its batch, question, run, review or card by its label and says who did it;
`level` is `ok` for what went through (a landing, a passed run, a tick, a release), `warn` for what needs a look or waits (a question, a return, a stop or a pause, a lead call, a remote that cannot be reached), `bad` for what failed (a failed run, a batch that failed, a revert), and `plain` otherwise;
`cards` are the numbers of the cards it concerns, its own or those of its batch, review or question;
`rule` is the number of a decision, `D<n>`, recorded with the scope `once` (7.2) that is still in force, when the line is that decision.

`branches` is what a page of the requirement tree reads: for each branch, the cards whose place is in it (6.1) counted once each, a top branch with every branch under it.
`cards` counts its cards; `waiting` the things that wait on the owner (`waiting` and `own`) that hold one of them; `atWork` the labels of the agents at work now on one of them; `requirements` its requirements by how each is proven, one kind each: `reprove` (delivered and to re-prove), `noTest` (a `[run]` criterion with no test of its own), `tick` (delivered by the owner's tick), `test` (delivered by its own proof) and `open` (not delivered yet); a requirement that only holds others is not counted.
`periods` holds, for `day`, `week` and `all`: `secs`, the agent time of its cards; `grownSecs` and `grown`, that time spent on cards that grew from other cards and its share (`null` with no time); `perDay`, that time per local day, `[["<YYYY-MM-DD>", <secs>], …]`, only the days with time; `new` and `done`, its cards filed and done in the period; `red`, the check runs that went red in the period on its cards.
The **agent time** of a card is the seconds recorded when each agent raised for it ended (`agent.end`), shared evenly among the cards that agent was raised for (a worker's batch, a reviewer's batch or the batches its debt review covers, a lead's batch), counted in the period it ended.
A card **grew** from other work when it came from another card that is not a requirement (`--from`, `caused_by`), or was filed from a batch, a review, a run, a question or a lead; a card the owner filed or accepted from nothing, and a card cut from a requirement, is **ordered**.
A check run **went red** when it ended with an exit other than 0 while it was meant to pass; it counts on the cards of its probe or of its batch.
`wall` is what the wall reads beside `branches` (10.3), `null` with no tree: `places`, for each branch by its number and `none` for the cards with no place, the things that wait on the owner on its cards (`wait`: `name`, `kind`, `card`, `title`), the agents at work now on them (`live`: `agent`, `role`, `model`, `since`, `card`, `on`), the standing probes whose runs went red on them (`red`: `probe`, `card`, `at`), its open defects (`faults`), its ready cards (`ready`), the counts of its cards `done`, `dropped` and put `away` with the latest 30 of them (`history`), the rules in force scoped to its cards (`rules`), the prunings in force on its requirements (`pruned`), and its own requirements (`reqs`: `no`, `proof` as in `branches`, `day` and `commit` of the delivery, `since`, the batch that sent it to re-prove); `grew`, for each period, the cards ordered from nothing (no requirement) ranked by the agent time of everything that grew from them, through cards that themselves grew, the first 30 of the board and the first 30 of each branch, each with `secs` (that agent time in the period), `n` (how many of those cards were new or worked in the period) and `places` (the branches it counts in: a branch's ranking is the rows that name it); `kin`, for each card that others grew from, those cards with their state (`[number, column]`); and `cards`, one line for every card these name: `title`, `plain`, `kind`, `column`, `by`, `at`, `grown`, `from`, `to` and `home`.
`decidedWithout` names, for each matter, the cards its questions are about (`cards`).

`plan` is what Work reads for its rows, its search and its marks of change (10.3).
Its `cards` hold every card of the board: first the cards in work and in Checking, then the cards not started in the whole order (6.1), then the done, delivered and dropped ones (a card put away keeps its place in the order).
A row leaves out a field that is empty (no plain line, no area, no tags, `kind` `task`, `look` 0) and takes its title from `titles`.
`word` is its state in one word: `idea`, `being considered`, `agreed`, `changed since agreed`, `ready` (the owner's own task once his; `idea` while proposed), `in work`, `checking`, `done`, `delivered`, `put away`, `dropped`.
`after` holds the cards it waits for that are not dropped, `from` and `to` its links both ways (`to` without dropped cards: for a requirement, the cards cut from it).
`waits` says what holds it: `{ "card": 12 }` for a card it waits for, `{ "text" }` for anything else (`the answer to Q3`, `requirement 12 to be agreed again`, `your tick`, `a look by someone else`, `a green run of fast`, `probe P4 to pass`, `your agreement again`, `you to do it`, `a criterion`).
`look` counts its exhibits.
A tag's `criteria` counts its own criteria and `hold` those ticked.

`tree` is what the tree of Work reads, and the page computes no count, order or reach of its own.
A tag's counts take its whole branch, each card once however many of its tags stand in it: `all` the cards not dropped, `done` and `left`, `owner` the cards left that wait on the owner, `back` the batches whose work came back, `work` the agents at work on its cards.
A card's `text` is its state in words: `in work · 12 min`, `in review · 3 min`, `the lead decides · 2 min` (with `agent`, its label), `came back · attempt 2 of 3`, what waits on the owner (`your answer to Q31`, `your tick`, `idea · yours to accept`, `your task`, `your merge of B12`), `in pull request #40 · checks running`, `next · waits for <what the engine waits for>`, `ready · waits for card 12`, or the word of its column; `holds` counts the cards that wait on it, when two or more do; `wait` says why a card that was taken in does not move: `owner` (it waits on the owner), `card` (on another card), `slot` (on a free slot), `outside` (on the answer of someone outside), and is absent on an idea nobody took in and on a card that moves.
The state of a card (`GET /state?card=<no>`) carries `rules`: the rules in force that reach it as worker, reviewer or lead, as `boundaries` and `rules` in the order a brief prints them, each with `label`, `text`, `by`, `words`, `via`, `from` (`On this card`, `From <the nearest tag>`, `From area <area>`, `Everywhere`), `where`, `kinds` and which rule it holds over; for a done card `built` is true and they are the rules of the last brief that built it, each that has ended since with `ended`.
The Requirements screen reads `GET /state?requirements=<branch>`, where the branch is empty for the whole tree, `tag:<tag>` or a requirement's number: `tree` (each tag that holds a requirement or a pruning, and each requirement under the nearest requirements it came from, else under its tags, each with `key`, its `stage` or the tag's `state`, and `marks`: `you`, what waits on the owner in it, as on For you; `defects`, the open accepted defects in it; `pruned`, the prunings in force in it; `requirements`, how many stand under it), `own` (the cards that came from no requirement), `totals`, and `branch`: for a chosen branch its `waits`, `prunings` (those in force in it, each with `knocks` and the last findings closed under it) and `above` (those reaching it from higher up), `defects` (each with what it breaks), `requirements` (each with its `stage` and `source`: `by`, `words`, `day`, `refs`, the review or batch whose finding filed it, what it breaks, beyond or argues with, who agreed it, what it came from) `impact` (the requirements a pruning there would withdraw, the open cards in work and waiting it would stop, the checks of its cards that would retire) and, for a requirement the decision model answered about (4.2), `sifted` (as on a card); with no branch, what waits on the owner about a requirement, every pruning in force and every defect inside a requirement. An unknown branch answers 404.
The state of a tag (`GET /state?tag=<tag>`) carries its `parent`, its `ancestors` nearest first, and `reach`: `here` (the rules that hang on it), `above` (the rules that reach it from its ancestors or from everywhere) and `below` (how many hang on its branches, on its cards and on the areas of its cards).

`plan.changes` is what changed in the shape of the plan since the moment of 4.1.
`since` is that moment; `start` is true when the board started after it, and then the baseline is an empty board.
`happened` lists, beside the changes of the plan, each card done since the moment (`kind: "done"`) and each card whose batch came back since (`kind: "back"`), with `n` and `at`, the newest first.
Each card that changed has `kinds`, one or more of:

- `new`: the card was filed since;
- `reworded`: its title, plain line, criteria or document changed; `reworded` names those parts, and `diff` holds the lines before and after as `show` prints a requirement changed since agreed (`- ` before, `+ ` after; `more` counts the lines left out past 40);
- `moved`: its place in the order, its tags, the requirement it was cut from or the cards it waits for changed; `moved` names which (`order`, `tags`, `requirement`, `after`);
- `state`: it was taken into consideration, accepted (a requirement: agreed, or agreed again), returned, put away or brought back; `states` names which;
- `dropped`: it was dropped.

`was` holds the earlier values of what changed: `title`, `plain`, `criteria`, `doc`, `place` (`{ "after": <card> }` or `{ "first": true }`, among the cards whose place did not change), `tags`, `requirement`, `after` and `word`, the card's state word then.
A card that goes into work, lands or gets done is not a change of the plan: only its `word` changes.
Nor is what the worker of its open batch writes on it, such as the document a report hands in; `reworded` measures the card as last seen against every other edit since.
A card dropped or put away since has `struck`; a dropped one also has `before`, the card not started that it stood before in the order (null at the end), so the page keeps it at its place.
`n` and `at` are those of the last event that changed it, and `cards` is ordered by them, the newest first.
`counts` counts the cards by kind, and `others` counts the owner's acts since the same moment that are not changes of the plan: rules, settings, the engine and the rest.

A card in the JSON: `{ "no", "title", "class", "kind", "area", "tags", "refs", "by", "blocked", "unshaped", "evidence": [ { "level": "seen|said|pending|failed", "text" } ], "links": { "from", "to", "related" } }`, where `links` holds the numbers of the cards it came from, the cards that came from it, and the related cards. A card the decision model answered about (4.2) also has `sifted`: `[ { "level": "sifted", "task", "text", "at", "tokens", "calls" } ]`, the newest answer of each kind, kept apart from `evidence`.
The details of a card show them under `Sifted · <n>`, right after `Done when`, and the details of a requirement on the Requirements screen under `Sifted` (Details) and `Sifted against its places` (Code), each with the line `Answers of the decision model this project turned on. They are not proof: they create, close and change nothing. The lead or you decide.` and the `sifted` mark, never the mark of seen or failed.
While the requirement tree has a branch, a card also has `home`, its place in the tree (6.1): `{ "requirement", "top", "sub" (the branch right under the top, `null` for a top branch), "by": "requirement|came|hand|sifted", "p" (with `sifted`) }`, or `null` when it has none yet.
A card not started also has `place`, its place in the whole order (6.1), which `order` lists in full, also the cards put away that `parked.latest` leaves out.
A card taken from another board also has `origin` (one line naming the board and its card there), and a card another board has answered about has `said` (`[{ board, state, proof, note, done_when, at }]`, 7.10).
`seen` is what the tool observed green, `failed` what it observed red, `said` what an agent or the owner stated, `pending` what is still missing.
`waiting` is ordered by `holds`, highest first, and holds nothing that is put off until later (7.2); `own` leaves such a task out too.
`outside` holds the open questions to someone outside (7.2), in the order they were asked, each with `who` and its default; they are never in `waiting`.
`owed` holds the open duties owed outside (6.8), the oldest first, each with the filled text, `when` (the moment in words) and the numbers of the cards that carried the reference; they are never in `waiting` either.
`waiting` holds only what waits on the owner himself: questions in the five parts and pull requests that wait only on his merge.
Ticks, ideas, cards in consideration, batches held for conflict markers, cards with no one reference, cards with no checkout here and stalled reviews are in `settle`, never in `waiting`.

**Who is at work.**
A batch is held by the session that handed it out on the same condition under which the engine leaves it alone (11.1, step 5).
While it is, it is listed in `handed`, its `doing` entry names the `session` (`null` otherwise), `next` prints `running: B1 · cards … · worker … · led by the session <name>, which handed it out` and `next --json` carries `handed`.
The session's name is who dispatched; for a dispatch in the owner's words, who relayed them.
`lead` says who leads: `engine` when it is on and a server or the hub runs it, or a shared board is driven on another machine; else `session` when sessions hold batches, or reviews they opened within `stale` and without a verdict; else `nobody`.
While a session leads with the engine off, what is coming next waits for `the session to hand it out` (a dispatch) or `the session`, unless it waits for something nearer, and never for the engine; an entry for a held batch carries `hand: true` and keeps its own reason.

### 10.3 The page

The page is an application of five screens, designed in `docs/board-interface.md`, which is part of this contract: Work, Requirements, For you, Rules and Health, in a fixed shell that never scrolls as a whole.
The menu holds the five, and only For you counts in it (the decisions that wait).
The bare address opens the wall when the board has a requirement tree (6.1), and Work when it has none.

The **wall** is the first screen, as requirement 1853's document describes it, beside the five, which leave in a later step; the menu holds it first.
Its header gives the board's name, the period's counts of cards done, cards new and checks that went red, a field that opens a card or a branch by its number, the period (the last 24 hours, the last 7 days, or everything, kept by the browser), a pill of the agents at work now and one of what waits on the owner, and a pill for each open tag with a title and its progress; each pill opens its list as a sheet under the header.
Under it stand a row for the matters decided without him in the period, when there are any, at most three rows of where to look (a busy branch whose work mostly grew from other work, one that gets more new cards than it lands, one with delivered requirements to prove again, one whose checks went red), one tile per top branch, all of one height, with its number, the owner's line, what waits on him, who is at work and what went red, its agent time and the share that grew, its time per day, a fill against the busiest branch and a line of how its requirements are proven, then one tile for the cards with no place; then the matters decided without him, what grew the most, and how to read the page.
A tile opens its branch, `#/wall/<number>` (`#/wall/none` for the cards with no place): one sentence for the period, the tiles of the branches under it, or for a branch under a top branch its requirements with how each is proven and when it was delivered, then what waits on him, who is at work, what went red, what was decided without him, what grew (its first five with a bar for the hours against the largest, the rest on request), the open defects, the ready cards, the prunings, the rules, and a line of its history; a section with nothing in it is not shown.
A row opens its details as a sheet that leaves the header in sight: a card's line, state, who filed it and from what, where it hangs and the family that grew from it, indented, each with its state, folded past ten; a matter's write-up, how the decision model read it and how it was decided.
A matter's row gives its handle, its reason, how often it was asked, the day and hour, what it was about and what was decided, from the write-up for the owner and never from the agents' own text; a matter with no write-up says so in one line.
The sheet of what waits on the owner lists every waiting thing in the sentences the tool builds for him, those the decision model read as his and hard to undo first, then his and easy to undo, each with that reading (without the other questions of its matter) and what to tell an agent, and what he put off as one line at its end.
The wall records nothing.
Every address of the screens Board, Plan and Live of release 0.3 opens the same thing on Work (`#/board/<card>` and `#/plan/<group>/<card>` the card, `#/plan/<tag>` the focus on that tag, `#/plan/changes` the changes, `#/live` who is at work open, `#/live/<agent>` the agent); `#/series/<tag>` and `#/series` open as `#/plan/<tag>` and `#/plan` did, and no label, message or address the page shows says series.
For you is one list of what the owner can decide or answer, and what stopped all work for a reason only he can lift: the questions to him, his own tasks, the ideas and proposed requirements that reached him (6.2), the changes above that only his words apply, `C<n>` (6.1), the pull requests that wait only on his merge, and what stopped all work (agents cannot run for lack of credit, or the engine is off while cards in Ready or in work wait; a used daily budget is the engine's question).
Above that list, and only when there is any, the day line shows the lead's intake of the last 24 hours: the cards it took into Ready, put away and dropped, each with what to tell an agent to undo it (`to undo: 12: drop`) where the card still stands as the line says; the owner's tasks an agent gave back to the agents (`handed`, no undo: 6.1) come with them; then the plain sentences the lead gave with `--line` (10.2 `intake`). It is information, not a decision, so it is never counted on the For you rail or in its header.
For you is read only: it has no button that records, no focus, no view and no field, and a focus, a view or words set on Work or Rules do not reach it; its count on the rail is the count of the whole board.
Every item carries the name the owner says to an agent (`<name>: <answer>`): a question its label (`Q31`), a tick, an idea and his own task the card's number, a pull request its batch; `minions owner` and the session start print the same names.
A question about one card that is the only open question on that card is named by the card's number (`1`), as the put-off list names it; while two open questions are about one card, each keeps its own label (`Q1`, `Q2`).
The first item is open and the others are folded to their name, question and how many cards wait on them.
They are ordered by the questions the decision model read as his and hard to undo (4.2), then by what stopped all work, then by how many cards each holds, then by how long each has run on an assumed answer, then by age.
Its header says how many decisions wait and nothing more; it gives no account since the last visit.
A question the decision model read shows its reading with the sifted mark, folded under its question and open under `Sifted` after its context (the item's `sifted` in the state, as `owner --json` gives it).
A question filed marked as hard to follow (4.2) carries `Hard to follow` under its question in the list, and, open, a section `Hard to follow` before `Sifted`: `After three tries the decision model still read <parts> as not understandable to someone who has read nothing of the board. Ask the agent what it means before you pick.` (the item's `unclear` in the state).
An open item shows, in order, what to look at first, the question, its context, the reading of the decision model, every option whole and numbered from 1 in the record's order with what it leads to, the recommended option with its reason, what happens meanwhile, and one box of what he can say and what each does; options are text, with no hover and no pointer.
A tick offers `tick`, `back <what is wrong>` and `later`; an idea `accept`, `put away` and `drop`; his own task `done` (`accept` while proposed), `not mine` and `later`; a question its numbers, his own words and `later`; a pull request shows its address as a link, and what stopped all work says what lifts it.
Under the list stand two folded lines: what he put off (until when, his words, and `<name>: now` to bring it back) and what was answered today (`answered` in the state: each sentence recorded in his name today, with who relayed it, when, and what it became).
With nothing to decide it says so, with the number of agents at work as a link that opens who is at work on Work.
The questions to someone outside and the pull requests in care are never counted on For you: each shows in the state of the card it holds on Work (`waits for the answer to Q3`, `in pull request #40 · checks running`).

- One HTML file with inline CSS and JS, served by the server, with no request to another host.
  The two fonts (Inter and JetBrains Mono, both under the SIL Open Font License) ship in `page/fonts/` with their licence files and are served from `/fonts/`.
- It loads `/state`, renders, listens on `/events` and loads `/state` again on every `change`.
  Timers of running agents tick locally between changes.
  On Work a value changes in place (a timer, the words of a row, a count, a tile of who is at work); a row that would appear, leave or move while the pointer is on the tree or a card, branch or agent is chosen waits behind `n updates · show`, and a press on it shows them all.
- The page records nothing, with one exception: `Pause…` and `Resume…` of the engine on the line of who is at work (the owner's word of 2026-12-07).
  It asks first, names how many agents finish what they hold, posts `engine` to `/act`, and shows the tool's answer line as a note; to undo it the owner presses the switch again, which asks again.
  It is there while the engine leads or is off, and absent while a session leads.
  No other control posts anything: no dialog, held act, `Undo` or note of an act is left, and the palette and the keys only move and open.
  A note hides after a few seconds and when the screen is left.
- Work shows the work as a tree of tags, read from `tree` of the state (10.2): the roots are the tags with no parent, in the order of their first card not done, and under them stand `No tag`, `Put away` and `Finished` (the closed roots), each only when it holds something.
  Every card that is not done, dropped or put away stands in the tree; a card with two tags stands under each, says so, and counts once in every branch above both.
  On a board where no tag has a parent the roots are the flat list of tags under a line that says so; an empty board says `No cards yet.`
  Every branch starts closed and is one line: its tag and title, a gold count of the cards below it that wait on the owner, a red count of the agents below whose work came back, a pulsing count of the agents at work below it, a bar and done/all; the branches open are kept per board in that browser.
  Inside a branch stand its branches, then its cards in the order work would be taken: twelve, then `Show n more`; each card shows its evidence, and the done ones stand behind `n done · show` with their landing and proof.
  A requirement is a row with a chevron, and the cards cut from it stand under it; a card built to the earlier text of its requirement (6.1) says so on its row until someone confirms it.
  A card row says its state in words as `tree.cards` gives it: who is at work on it and for how long, `came back · attempt a of n`, what waits on the owner (his own task reads `your task`, and `your task · yours to take` while proposed), its pull request, what it waits for, or the word of its column; a card that just got done reads `done · just now` until it leaves the tree.
  Every card opens on Work, wherever an address or a link names it.
  `#/work/<tag>` is a focus: that branch is the whole tree, the header shows the path back to all the work, and the line of who is at work counts only the agents of that branch; a focus on a tag that is gone says so and shows everything.
- The line of who is at work stands under the header of Work.
  It gives who leads (`Engine on`, `Engine off`, `Led by the session <name>`, `Nobody leads this board`, or in amber what holds every agent back and when the board tries again), the agents at work counted by kind (`5 agents at work: 3 workers, 1 reviewer, 1 lead`, inside a focus `2 of 8 agents work here`), how many came back and how many start next; with nobody at work it says `Nobody is at work` and what is left waits on, and with the engine off how many agents finish what they hold.
  Pressed, or with `&now` in the address, it opens in place: a tile for each agent at work (its kind, its time, its card with its plain line, its last line; an agent with no card says what it does), a tile for each batch a session handed out, a tile for each batch that came back with why and its attempt, and `Starts next`: the first five entries of `next` that start a worker, each with what it waits for, and a button for the rest.
  A tile opens its card on Work, or the details of an agent with no card.
- The details of a chosen card say its plain line, where it hangs, who works it (with its last line, its attempt, `Open its thread`, which opens `GET /log/<A>?as=text`, and `What it was told`, which opens its brief) or what it waits for, and the rules that reach it (`rules` of the card's state, in the order a brief prints them), shown nearest first and grouped by where each hangs; a done card shows the rules its worker was told instead, marking the ones ended since.
  The details of a chosen branch say what is left in it by state, its criteria, the rules that hang on it, the ones that reach it from above (`reach` of the tag's state) and how many hang below it; those of an agent with no card say what it does.
  Every detail ends in a line that names what to tell an agent, with `Copy link`.
- Work has three views, one at a time, `All`, `Waiting` and `Changed`, and one field.
  `Waiting` holds the cards that were taken in and do not move, and what is the owner's to decide, each with its reason in `tree.cards` (`wait`: `owner`, `card`, `slot`, `outside`); one toggle per reason limits it, an idea nobody took in is never in it, and the line names the card that holds the most others when it holds three or more.
  `Changed` holds the cards in `plan.changes` and in `plan.changes.happened`, counted from the page's moment (4.1), or from the start of today when the owner asks; the board records nothing for it.
  The field finds a card by its number, its words and its references, done cards too, and offers the areas, the references and the branches that match.
  While a view or the field limits it, the tree shows only the branches with a match, joins a chain of branches that each hold one matching branch into one row, lists the matching done cards in place, and opens by itself when forty cards or fewer match; above that the branches stay closed with their counts.
  One line under the toolbar says what limits the tree, with `×` on each part and `Clear`.
  A focus holds on Work and on Rules alike, and moving between them keeps it; it never reaches For you.
  A changed row carries its marks since the moment of 4.1: `new`, `reworded` with the parts, `moved` with where it was, its new state with the state it was in, `dropped`, and in `Changed` also `done` and `came back`; the details of a changed card show what changed, a reworded part before and after.
  The addresses of Work are `#/work`, `#/work/<tag>`, `#/work/<tag>/<card>`, `#/work/-/<card>`, `?branch=<tag>`, `?agent=<label>`, `?view=waiting` or `changed`, `&reason=<reasons>`, `&area=<area>`, `&ref=<reference>`, `&q=<words>`, `&since=today` and `&now`; the address holds all of it, so a copied link opens the same thing, a colon in a tag stays a colon, and the branches above what an address names open by themselves.
  Below 760 px a branch row keeps its marks and done/all, a chosen card, branch or agent opens as a page with Back, every control is 44 px or more, and at 320 px nothing is wider than the screen.
- Health holds, beside its eight indicators, what the engine runs with (its state and since when, the worker slots, the reviews running, the attempts per batch, the review mode, the landing check), the budget of the day as meters, today's counts (`today`), the last ten landings (`landings`, each with `by`), the board's feed (its lines, `feed` in 10.2), and `Recorded in your name` (`words` and the rulings decided without asking since the moment of 4.1).
- The state object of 10.2 grows by what the screens need, and `board --json` stays equal to `/state`: `reviews` (the open ones, each with `stalled`, the text of 9 or `null`) and `away` (for each repository with no checkout here: `repo`, the numbers of its `cards` in Ready, `since` the oldest was filed); a change of what `repo add` recorded reaches an open page like a change of the record; for who is at work, `next` (what the engine would start and what each waits for; it names no review opened by hand; a review that has used its `attempts` appears as its lead call `stalled` until one is open, and a batch out of `attempts` or `rounds` as its lead call and not as its worker, a lead call that no agent will take waits for an answer from the owner, or for `whoever leads the board` when it is one of the things of 7.3, and a worker over `wip` waits for a free slot), `finished` (agents ended today with their outcome, and what sessions finished today without an agent record: a batch they handed out, once reported or cancelled, and a review they opened, once it has its verdict; each says `by`, `engine` or `session`) and, for Health, `landings` (the last ten, each with `by`); for Rules, `rules` (every decision in force: text, scope, the owner's words, `via`, when, and from the tree of rules `hang` (`boundary`, `card`, `tag`, `area` or `all`), the `tags`, `areas`, `cards` and `kinds` it hangs on, `where`, `over` (the rules it holds over), `givesTo` (each rule held over it, with where that one hangs), `reached` (the numbers of the open cards it reaches now and the labels of the agents at work on them), `ended` (why, for a rule of cards that are all done, dropped or put away) and `change` since the owner's last `seen` (`new`, `narrowed` with `before`, the reach it had, `replaced` or `ended`)) and `rulesEnded` (the rules that ended with their card or branch, and the ones replaced or ended since that `seen`, in the same shape); for the details of a branch, `GET /state?tag=<tag>` returns its register rows; for the details of a card, `GET /state?card=<no>` returns one card with its criteria and evidence, its links to cards of other boards (`far`: `rel` `from`, `to` or `related`, `name`, `no`, and in the hub `url`, `title`, `column`), probes, exhibits, history and batch.
- The details of a card show its document under Document, rendered from its markdown (headings, paragraphs, lists, quotes, tables, code, bold, italic, and links only to `http` and `https` addresses).
  Every character of the document is escaped before it is rendered: no tag, script or handler in it runs.
- A question's things to look at stand under "Look at this first" on its item of For you and of the hub.
  An exhibit or an address is a link; a branch of Work (`--look plan:<tag>`) and the changes of Work (`--look plan-changes`) open in place, as the list of the cards that branch holds (each with its number, title, plain line and state) or of the cards marked as changed (each with the kinds of its change), with `Open it on Work`, which opens that branch or `?view=changed` on Work.
- Every item of For you except what stopped all work can be put off: the owner tells an agent `<name>: later`, and the agent records the `later` act.
  Rules draws every rule where it hangs (design 4.3): the boundaries, `Everywhere`, one flat branch per area, the tree of tags with the rules on each branch and those of single cards folded into one line per branch, the rules ended with their card or branch folded into one line, and `rulings recorded once: N`; its views are `All`, `By agents`, `Reach nobody` and `Changed`.
  A rule is recorded, replaced, narrowed, ended or overturned by an agent; a ruling about a card, a question, a batch or a review shows in the history of the card it concerns, with its label, which opens it on Rules (`#/rules/<label>`).
- For you does not list the ideas about work he commissioned, the ideas without a plain line, or cards in consideration: they wait for whoever leads the board (7.3), and the owner meets them on Work. The other ideas are his to accept or put away in `owner` (10.2).
- The page's texts are English.
