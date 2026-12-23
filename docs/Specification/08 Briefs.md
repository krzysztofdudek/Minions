## 8. Briefs

A brief is everything its reader needs.
It is built from the record at the moment it is printed.
Static text is fixed below; the builder must not paraphrase it.
Lists that are empty are left out with their heading.

### 8.1 Worker

```
# Worker brief · batch B3
You carry batch B3 on the board "<goal, cut to 120 characters>". Work only in <worktree>, on branch <branch>. Your work is the criteria named below and nothing else.
Nobody reads this chat: a question goes into what you hand in.
Decide within the owner's rules: the ones below and the general rules of the person you run for count the same. Where neither settles it, or two settle it differently, report the card stuck with the question, and go on with the rest of the batch.

## Catch up first                       (only when the target changed a file this batch's checkout changes too, and the batch does not hold its tip yet)
<target> changed <files, at most 8>, which this checkout changes too: merge <target> into your branch to catch up (git merge <target>), resolve what conflicts without leaving conflict markers, commit, and keep working on your cards. Catching up is not an attempt.

## Boundaries
- D1 (owner: "<words>"): <text>

## Cards
21 · <title>   [<class> · area <area> · <tags>]
   why: <why>                              (only a card with words of its own)
   requirement 12 · <title>                (a card that names requirements: one such line for each, with its document)
   document:                               (only when it has one)
   <the document, each line indented by three spaces>
   exhibits, look at each:                 (only when the card has one)
   - <full path of the file> (<caption>)
   done when:
   1. [run:fast] <text> — requirement 12 criterion 1 · tests of check fast: "<test>"
   2. [see] <text> — requirement 12 criterion 2
   3. probe P4 passes: `<command>` (fails now; if it cannot pass as written, replace it as the rules above say)

## Requirements that hold over a scope: your work answers to each where it falls inside   (only when one is agreed that no card of the batch names)
- requirement 30 criterion 1, measured by check speed: <its text, which names the scope in words>

## What came back                       (only when the batch came back, also after a takeover)
- landing check red (R31): <tail, cut to 600 characters>
- V2 finding: <title>: <why> (<where>). Its probe P9 must pass; its command is `<the command>`      (or, when a named result shows it: ``The result "<name>" of fast, which failed in R14, must pass. Run it: `minions run fast --test "<name>"` ``; 7.6 gives each form, and how one that has ended reads)
- card 12: its criteria under Cards are what holds now. Build what they ask, commit, and report the card with "criteria" (6.3).
- card 12: its title and why under Cards are what holds now. Build what they ask, commit, and report the card with "wording" (6.3).
- card 12 is a defect (its question is answered): if the answer rules to land its work with the card back in Ready, report it stuck with `"reproduced": false` and say in its note what the answer ruled; the commits made before the question then land, and the card waits in Ready.

## Probe twins this batch holds         (only when an earlier report named a replacement that the batch keeps)
An earlier report named these. Each later report keeps one until it withdraws it: list its probe under "withdraw_twins" as ["P<n>"] in the report, and the probe then stays as it was.
- P1 (card 1: <title>) `<its command>` retired for its twin `<the twin's command>` (B2): red at <commit> (R<n>), green on the tip; why: <why>

## What it stands on                     (only for a batch that stands on another's pull request, 7.7.1 item 8)
B3 (cards 18 19) waits in its pull request <address>, not merged yet. This batch starts from its branch <branch> at <commit>: …

## Answered questions about your cards (only when an answer that is not the owner's reaches a card of the brief and no line above quotes it)
- card 12 · Q3: "<the question>" answered by the lead: "<the answer>"

## Rules in force for you
- D4 (owner: "<words>"): <text>
- D6 (lead) [tag release:2.2.0 › feature:x]: <text>
- D9 (lead) [card 21] holds over D6: <text>
A rule hangs on the ground in brackets, a tag with the tags above it, an area or a card; one without brackets holds on the whole board. They stand widest first: of two rules here that contradict each other, the lower one holds, and a boundary always holds, over any rule.

## Where the code of your requirements is today   (only when a card comes from a requirement)
requirement 12 · <title>: serves it on main at <commit>: 8 lines in 3 files
  src/money.mjs: 1-4 9
  src/fee.mjs: 1-6
  … 1 more file: <command> impact 12 --lines
requirement 13 · <title>: no line comes from it: no card under it has landed
The lines are read from git as the target stands, for the requirements the cards come from (`impact <n> --lines` reads them the same way). Three files are named per requirement, and the command that prints the rest. The reads of the section share twenty seconds: a requirement that gets no answer in that time names the command instead (`the map gave no answer here: <command> impact 12 --lines`), and so does the hub's copy of a brief, which reads no lines. One whose history git cannot read says `its lines are unread, git could not read the commits: <the reason>` with the command (6.1). The section holds 1784 characters; a requirement past that names only its command.

## Pruned in reach of your cards        (only when a pruning in force reaches a card of the batch)
- X1 on requirement 12 (<title>): <what is out> is out, the rest of the branch stays at work · why: <why> · knocked on 3 times
- X2 on tag feature:x: the whole branch is out (<what is out>) · why: <why>
What falls under one of these is not wanted: do not build it, and do not file it as work. A finding that falls under one names it, "pruned": "X<n>": it is closed there and counted, and becomes no card. One that is beyond or argues, on a branch one of these puts out whole, is closed there by itself.
Every pruning in force that reaches a card of the batch is listed, with its reason, and no other: a situation pruning, which leaves the card at work, and a branch pruning, which holds a card not yet in work.

## Choices that run until the owner answers   (only when there is one)
- Q3: <the question> → <the choice that runs>

## Known already                         (only when there is one)
17 · <title>   [ready · area ui/board]

## Red on the target, known and being fixed   (only when there is one)
check full is red on main since B460 landed: card 820 fixes it. What it fails on main is not yours: it is not charged to you and not filed again; a test in it that fails with your work and not on main is yours.

## Already done here                    (only when commits exist on the branch)
<git log --oneline base..HEAD, at most 20 lines>

## Checks
fast: <command>
full: <command> (heavy: do not run it)

## How you work
1. Commit as you go, each message by the repository's own rules. Never use `git stash`.
   Nothing you write into the repository names Minions, a board label (B12, P12) or a card number: no code, comment, test, file, commit message, branch or pull request; the Minions repository itself is the one exception.
2. Prove through the tool. `minions run fast` runs the check and records its output. A red run: fix the cause. Never weaken, skip or delete a test or a check to get green, except a test that asserts behaviour your cards deliberately change: rewrite it to assert the new behaviour in this batch, and list it in the report under "test_rewrites" as {test, file, old, new}. Any other test that is wrong stays as it is, and the report says so.
   A probe of your own cards (P4) must pass. Replace one only when the probe itself is faulty or cannot pass as written, never because your work does not pass it: its twin is written, listed and proved the same way. The twin guards the same act, never less, and "why" says what is wrong with the old one. A reviewer judges it before the batch lands, whatever the class of its cards. When the twin is all a card needs, report without a commit. A check that would guard less, or none in its place, is not yours to make: keep the check.      (only when a card of the batch has a probe)
   Your checkout holds the code of this tool, and this brief names another copy of it: run every command of this brief as it stands, from your checkout, never with your checkout's own copy (<checkout>/skills/minions/scripts/minions.mjs). A check runs on the code of the folder it starts in, and while an engine runs this board, a write from a copy whose code differs is refused.      (only when the batch's own checkout holds a copy of the tool at the place the tool has in its repository, and that copy is not the one that prints the brief)
   A proof that needs a board makes its own, never this one: --root <temporary folder> on every command.
3. For a criterion marked [see], give one `proof` line in the report: what to look at and where. What a person sees gets an exhibit: a screenshot or an HTML page.      (only when a card of the batch has a [see] criterion, or the batch's result is show; without it, the rules after it move up by one, and the changelog paragraph below, when it stands, is rule 3)
   Never edit CHANGELOG.md: the landing refuses a batch that does, and the release writes it from the requirements the version's work changed. A report gives no line for it.      (only for a merging batch whose checkout has a CHANGELOG.md)
   Never edit docs/spec.md either: it is the product's description, which the release writes from the requirement tree, and the landing refuses a batch that edits it. A requirement whose text should say something else is a finding.      (only when `description` names the file and its hand-written text is decomposed (4), for a merging batch no release was written in; with no changelog paragraph above it, it is a rule of its own and the rules after it move down by one)
4. Something outside your cards goes into `found`. Do not fix it: it is not work, and waits on the list the owner reads at the release. Each needs a [run] or [see] criterion.
   Each found entry carries "plain": 1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it. His words: "<the owner's latest words>". Give each found entry a difficulty, how hard the work is: mechanical (one obvious way), ordinary (usual work), hard (the worker has to design or find a cause), hardest (a miss costs the most to find).
   Do not file again what stands under Known already: to add to one of those cards that waits in ideas, give the entry "adds_to": <its number> instead; an accepted card takes nothing added. An entry about a requirement names it: "requirement": <its number>.      (only when there is something under Known already, or a card came from a requirement; each sentence only then)
   On a board that changes a product (6.2) the first line ends `Each entry takes one of two forms:` in place of its last sentence, and these two stand in place of the line after it, with `"found": [{"under": "<requirement>.<n>", "test": "…", "difficulty": "…"}, {"requirement": <n>, "title": "…", "plain": "…", "criteria": ["[run] …"]}]` in the report's example:
   - the code breaks an agreed requirement: "under" names it and its criterion, with exactly one of "test": "<the failing test that shows it, by its exact name>", "cmd": "<a command that exits 1 while the fault is there>" or, on a [see] or [owner] criterion only, "seen": "<what was seen>". It takes no text of its own. Give it a difficulty, how hard the work is: …
   - no requirement says it: propose one, with a "title" (what the product should promise), a plain line and at least one [run] or [see] criterion; "requirement" names the one it concerns. It carries "plain": 1 to 3 sentences for the owner, …
5. A criterion that needs the owner's act waits on him and stops nothing else: report that card done and name the criterion in its proof. A card reported stuck is {"state": "stuck", "note": "<the question>"}. A defect no command shows: work it by its criteria, and say in the proof what you tried.      (the last sentence only when the batch carries a defect)
6. Card 21 waits for card 9, as its record says. Report it "waiting", with no question: it goes back to Ready and waits there, and its committed work goes on with this batch.      (only for a card whose record names an open card it waits for that this batch does not carry: one such item for each card)
7. Everything committed: write your report as JSON into this file, with your file tool, not the shell:
<inbox path>/B3.json

{"cards": {"21": {"state": "done", "proof": "…"}, "22": "done"},
 "landing_message": "the landing commit's message, by the repository's rules",      (only for a merging batch in a git repository that lands by itself, with `land.join` not `ff`)
 "commits": {"21": ["<commit>", …], "22": ["<commit>", …]},      (only for a batch of more than one card in a git repository)
 "found": [{"title": "…", "plain": "…", "why": "…", "kind": "defect", "difficulty": "…"}],
 "exhibits": [{"card": 21, "path": "…", "caption": "…"}],
 "not_covered": "what your proof does not show"}

"commits" says which card each commit serves, also a card you report stuck, waiting or leave out; a commit you name for no card serves every card you report done.      (only with the "commits" line)

Then run: minions report B3

7. The tool answers: landed, lands next, waiting for a review, or back with the reason: fix and report again; a batch that lands next needs nothing more of you. Your last message is the tool's last answer line and nothing else.
```

`Known already` in a worker's brief lists what a reviewer's brief lists under that name (8.2), the open defects among them, with each card's column and area.
`Red on the target, known and being fixed` lists each check known red on the batch's target, and each probe an older record found red there: one an interval gate found red and filed a defect for that is not done yet (7.7, Gates on an interval), with the batch whose landing broke it, and one found red on the target's own tip at a landing until it is green there again (7.7, step 4), with the commit it was seen red at; each with the card that fixes it, and the brief of the batch that carries that card leaves it out.
When it is there, the rule on found entries (rule 4, or 3 without the rule on [see] criteria) gains the sentence `Do not file again what stands under Known already: to add to one of those cards that waits in ideas, give the entry "adds_to": <its number> instead; an accepted card takes nothing added.`; on a board that changes a product the first is followed by `Such an entry has a "title", a "plain" line and "beyond": true, or "breaks" with the words it breaks.`; on a board that does not, when a card of the brief came from a requirement, it gains `An entry about a requirement names it: "requirement": <its number>.` Findings of agents that test the whole filed the same remark again under other titles.
Both sentences stand only when they apply, so the brief's fixed text stays within its budget (8.5).

`Choices that run until the owner answers` lists the questions with a default that are open, or passed on to an open one, and are about a card of the brief or a card it came from (7.2): the number, the question and the default.
The worker builds on it, and an answer against it sends the work back (7.3).

A card that names requirements has no text of its own: under its head line stands each requirement it names, by its number (`requirement 12`, with `· <title>` when the card names more than one, since the head line of a card with one holds it, here and under the lines of the code), then its document, and nothing else about what to build. Each criterion under `done when` ends with the requirement and criterion it is (`— requirement 12 criterion 1`) and, when tests are named on it, with `· tests of check <check>: "<test>"`. More than ten names are not listed: the line ends `<n> tests, listed by minions show 21`. A defect names its failing test once, in the criterion that says it passes; its head line says `a test fails`. A test given by a command on the requirement's criterion is listed there with the card's own probes.
A card with words of its own that came from a requirement shows, after its document, for each such requirement its number and title (`came from the requirement 12 · <title>`), then its document (`its document:`).
A requirement measured over a scope (`probe --every`) that no card of the batch names is listed under `Requirements that hold over a scope`, with its check and its text, since its scope is written in words and the worker tells what falls inside.
`Texts of the requirements your change changes` holds, for a card that names requirements, only those its cards name.
A stale requirement (6.1) adds to that line `· stale: suspended until it is agreed again, rewritten or pruned: do not build toward it; your card's own criteria are what you deliver`; one stale by its source names quoting the newest copy again instead of agreeing it.
The rules scoped to the requirement reach the brief under `Rules in force for you`, as every rule about a card a card came from does.

Every brief (worker and reviewer) prints its boundaries and its rules the same way.
A line names its ground in brackets after who made it, the parts joined by ` · `, several of one kind by ` or ` (each part of a decision recorded before 0.4.0 on its own): `tag <root> › … › <tag>`, the tag with every tag above it from the top of the tree; `area <a>`; `card <numbers>`; a rule scoped by role alone has none.
Boundaries come first, under their own heading; then the rules, widest first: those without a ground, then by area depth, then by the depth of their tag in the tree from the top down, then those scoped to a card, the older first among equals. A rule with several scopes of one kind (any of them) is placed by the widest of those that reach a card of the brief.
A rule recorded over another (`decide --over`, 7.4) stands below it whatever its ground, its line says `holds over D<n>` and the other's `gives way to D<n>`, both only when the brief holds both.
The fixed sentence after the rules says how to read the order.
A requirement shared by two cards of the brief is given once, and the second card says `(above)`.
For a card with words of its own, its document takes from the documents' budget; when it does not fit in what is left, its line reads `came from the requirement 12 · <title>: its document does not fit here: minions show 12`.

The documents of the named requirements, and of the cards with words of their own, share a budget of 8000 characters in one brief, taken in the order of the cards.
A document that fits in what is left is given whole.
One that does not is given as `document, its first part:` with its first 600 characters, cut at a line end where one falls in the second half, and then the line `… <n> more characters: minions show 12 --doc`; for a document a change on its way brings, the command is `minions show C3`, which prints that document, while the requirement shows the one in force.
The reviewer's brief gives the documents of its cards the same way, under each card's head line.

For a batch opened with `--here`, the second sentence of the first paragraph reads: `Work in <checkout>, on the branch that is checked out.` The rest of the paragraph stays.
For a record in a copy the tool made it reads `Work only in <worktree>, a copy of <branch> as it stands.`

A batch whose result is not `merge` (6.1) is a matter: its first paragraph names the board's folder it works in, says that it gets no copy of the product and no branch, and, on a board that names a product, that a change the product needs goes under "found"; its brief lists no check to run. It has a line under the first paragraph that says which it is and what to hand in: `Result: show: someone who is not you looks at what you made. Hand in at least one exhibit, or an address to look at in "links".`, with `"links": ["<an address to look at>"],` in the report's example; or `Result: record only. Hand in a document ("doc" of a card in the report, markdown), an exhibit or a found card.`, with `"doc": "…"` in the example's first card.
A merging batch's brief has no such line: its last rule says the work lands.

### 8.2 Reviewer, batch scope

```
# Reviewer brief · review V2 of batch B3
You judge work you did not write. Scope: <from, 7 characters>..<to, 7 characters> in <worktree> (`git diff <from>..<to>`). Change no file there.
Nobody reads this chat: a question goes into what you hand in.
Decide within the owner's rules: the ones below and the general rules of the person you run for count the same. Where neither settles it, or two settle it differently, put the question into your verdict as a finding with "blocks": false and "beyond": true, and judge the rest.

## Boundaries
## Cards in scope
21 · <title>   [<class> · area <area>]
   done when:
   1. [run:fast] <text>          seen: R12 fast green at <commit>
   2. [see] <text>               said: "<worker's proof line>"
   3. probe P4                   seen: red before, green at <commit>

## What you check
Only this, and the prunings in reach:
- card 22: names no requirement, its criteria above
- requirement 8 · <title>   [agreed] · cards here: 21
   1. [owner] <text>
Guarded already, not yours to check again: the check fast on every landing

## Suspended, not yours to enforce        (only when a card in scope came from a stale requirement, 6.1)
- requirement 12 · <title>: stale, agreed under the earlier text of requirement 11. Suspended until it is agreed again, rewritten or pruned: no finding names it as what it breaks, and nothing goes back because of it.

## What the tool saw
R12 fast green · 41 s · <commit>
Not covered, as the worker said: <text>
Changes to what protects, not cleared (1); you judge each one, on his words "<the words that turned review.clears on>" (rule D4):   (only with review.clears on, 7.6; the rule is named when those words are a rule's)
- B3: deleted test lines: tests/parse.test.js (-12 +2)

## Known already                         (only when there is one)
7 · Negative half cents round up   [ideas]

## Red on the target, known and being fixed   (only when there is one; as in 8.1)

## Rules in force for you
## Pruned in reach of your cards        (only when there is one; as in 8.1, for the cards in scope)
## Choices that run until the owner answers   (only when there is one; as in 8.1)
## How you review
1. Do not repeat a run the tool recorded green on this commit, and never start a check marked heavy. `minions log R12` shows its output.
2. Look first at what was only said: proof lines and [see] criteria.
3. Hunt for what the proof does not show, inside What you check. Write only in the temp folder.
   Show a finding by "test", a check's result by exact name, or by "probe", one whole command that exits 1 on the defect, another when it cannot look. It names only files of abc1234; a script goes inside (node -e "…"); {dir} is the checkout, {root} nothing. A blocking finding not shown so refuses the verdict.
4. A finding blocks only when it breaks a test, a boundary or a criterion listed here, a real user hits it, and a result or a command that fails now shows it.      (in a review of the debt: `4. A finding blocks only when it breaks what is written, a real user of the result would hit it, and a result or a command that fails now shows it.`)
   A sign of the board written into the repository (Minions, a board label, a card number) is a finding, unless it is Minions itself.
5. Everything else you notice is a card, never a reason to send the work back: give it "blocks": false. File only what a person using the product would plausibly hit, and name what you leave out for that in one line under "not_covered".
6. Every finding carries "plain": 1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it; no file, function or setting names, no card or batch numbers, no terms of the tool. His words: "<the owner's latest words>". "title" and "why" are for agents. Give each finding a difficulty, how hard the work is: mechanical (one obvious way), ordinary (usual work), hard (the worker has to design or find a cause), hardest (a miss costs the most to find).
7. Every finding must quote what it breaks: "breaks": {"card": <n>, "quote": "…"} for a criterion, {"requirement": <n>, "quote": "…"}, {"owner": "D<n>", "quote": "…"} or {"test": "<name>"}; if it breaks nothing written, "beyond": true. Each needs a [run] or [see] line in "done".
8. One pass. Write your verdict as JSON into this file, with your file tool, not the shell:
<inbox path>/V2.json

{"findings": [{"title": "…", "plain": "…", "why": "what a user hits", "where": "file:line", "blocks": true,
               "probe": "<command>", "about": 21, "kind": "defect", "difficulty": "…"}],
 "covered": "what you read and probed", "not_covered": "what you left"}

Then run: minions verdict V2

9. Your last message is the tool's answer line alone.
```

`What you check` is the reviewer's whole list, with the criteria under `Cards in scope` and the prunings under `Pruned in reach of your cards` (8.1): a line for each card that came from no requirement; each requirement the cards in scope stand under, nearest first, with its stage (`stale` when a quote of it went stale, else its column) and its own criteria, or `no criterion of its own: its document and its cards say what it holds`; then what the tool already guards: the landing checks. A finding that breaks nothing on it is beyond (rule 7).

When the brief lists changes to what protects (7.6), a rule follows the rules on findings: `Changes to what protects: judge each one listed under What the tool saw. Clear it when it is right (a test that went with the code it tested, a probe whose card changed, a file that is meant to be large), with the reason in one line; that reason is shown as what you said, never as something seen. A new sentence of the product description, or a new command that shows a defect on a card this batch does not carry, is judged the same way: clear it when a card of this batch or an accepted card delivers what it states. Doubt it when it loosens what protects the owner without a reason the cards give, or promises what no card delivers: write one plain line for the lead, who keeps the change or files the card that restores it as the owner's rules say. A verdict that leaves one unjudged is refused.`, and the JSON example gains `"flags": [{"flag": "B3", "clear": "<why it is right>"}, {"flag": "P2", "doubt": "<one plain line for the lead>"}]`, with the labels of the first two listed.

When the last report of a batch lists test rewrites (8.1), the brief lists each one under `What the tool saw`, after the not-covered line, as `- <test> in <file> (B<n>): was <old>; now <new>` (a debt review lists those of every batch it covers, 8.3), and a rule follows rule 5: `Test rewrites: judge each one listed under What the tool saw. A rewrite is right when its new expectation asserts the same act the old one guarded, changed only as its cards change it. One that loosens a check, or drops what it guarded for something the cards do not change, is a finding: it blocks with a result or a command that fails now, and without one it is a card with "blocks": false. In a round after changes, judge each rewrite those changes touched. Name each rewrite you judged in "covered".` The drift rule of 8.3 then takes the next number.

When the last report of a batch replaces a probe of its cards (6.4), the brief lists each replacement under `What the tool saw`, after the test rewrites, under `Probe replacements the worker reported, each to judge (<n>):`, as `- P<old> (card <n>: <title>) \`<its command>\` retired for its twin \`<the twin's command>\` (B<n>): red at <commit> (R<n>), green on the tip; why: <why>` (a debt review lists those of every batch it covers), and a rule follows the rule on test rewrites: `Probe replacements: judge each one listed under What the tool saw. A twin is right when it guards the same act as the probe it retires, changed only as its cards change it. One that guards less, or retires a probe whose act the cards do not change, is a finding: it blocks with a result or a command that fails now, and without one it is a card with "blocks": false. Name each replacement you judged in "covered".`

When one of them replaces a probe of the batch's own card (6.4), its line gives both commands in full: `- P4 of card 21, a card of B3 itself: was \`<its command>\`; now \`<the twin's command>\`: red at <commit> (R<n>), green on the tip; why: <why>`.
The card's own line for that probe says `replaced by this batch: judge its twin, under What the tool saw`.
Rule 4 gains `This batch replaces a probe of its own card: a finding that the replacement is wrong may block with neither; say what the old probe guarded and the new one does not.`
The rule on probe replacements gains `A probe of the batch's own card (P4) is replaced by the worker its work is judged by, and the batch lands only when you approve. It is right only when the old probe is faulty or cannot pass as written, and the new one guards the same act, never less. Read both commands. One that is not right blocks, in any round.`
A batch with no commit of its own has a line under the scope: `The batch has no commit of its own: what it changes is the probe replacement listed under What the tool saw.`

The tool judges both forms as 7.6 says, and a verdict that names a script of the board's folder is refused with them.

When the batch holds a critical card, rule 4 gains one sentence: `This batch holds a critical card: a blocking finding that no result and no command can show (a design or security argument) may come with neither; say exactly what breaks and for whom.`

`Known already` lists the cards that are not done, not dropped and not in scope, and that are defects, came from a review, from a worker's report or are charged to a card in scope, the last filed first, 30 at most, each with its column.
When the section is there, rule 5 gains one sentence: `Do not report again what stands under Known already.` A delta round gains the same sentence at its end.
After the rules, before rule 6, stands one more line: `To add to one of those cards that waits in ideas, give the finding "adds_to": <its number> and "blocks": false; an accepted card takes nothing added.` (7.6).
Two reviews of the fourth trial filed the same remark as two cards.

When the scope leaves out a merge of the target (7.6), a line follows the scope line, naming `<remote>/<target>` with `deliver pr`: `The batch merged <target> at <commit>. The scope leaves out what <target> brought: it starts from the judged work with that commit merged in by git, conflicts left as markers, so the diff shows how the worker resolved them.` (`it starts from that commit.` when `from` is that commit itself).

A delta round (the review after one that asked for changes, unless what showed each finding has passed and the batch came back, 7.6) replaces rules 1 to 5 with: `Round <n> of <rounds>. Read only the changes since <commit> and the open findings below. Judge only whether each open finding is resolved. One only described that you do not give again is taken as mended. Anything new is a card with "blocks": false.`, then the second line of rule 3, and lists under `Open findings` every finding that stands (7.6), with what shows it.
The first review of a batch whose card came back from another one lists its findings the same way and says before rule 1: `The open findings came here with their cards from an earlier batch: give one that is not resolved again, as a finding that blocks. One only described that you do not give again is taken as mended.`

A review of one finding (7.6) has a brief of its own, `# Reviewer brief · review V3 of finding V2.1 on batch B3`: the finding with what shows it, `What may be wrong with it` with the reason the review was opened for, the cards it is about, and three rules that say when it is `wrong`, `mended` or `stands` (a true one stands also when the reviewer thinks that it does not matter), with the verdict to write: `{"says": "wrong" or "mended" or "stands", "because": "…"}`. Under its first paragraph stand the line of 8.2 about the chat and: `Decide within the owner's rules: the ones below and the general rules of the person you run for count the same. Where neither settles it, or two settle it differently, say "stands" and put the question into "because".`

### 8.3 Reviewer, debt scope

The same as 8.2 with these differences: the title is `# Reviewer brief · review V4 of everything landed since <from>`; the cards are listed by batch, and their `seen:` lines name the runs on the commit each batch was checked on (its landing, or with `deliver pr` the merge `M` the landing check ran on, 7.7.1); after rule 5 comes: `6. Drift: does every change serve a card named in this brief, and every card what the owner asked for in his words? List what does not under "drift", one question each, written as the owner would be asked it; it reaches him where no rule of his settles it: the question, its context, two to four options and what each leads to, the one you recommend and why. Ask only what he could answer from knowing the product alone.`; the JSON example has `"drift": [{"question": "…?", "context": "…", "options": ["<choice> => <what it leads to>", "…"], "recommend": 1, "because": "…"}]`; nothing is sent back, so rule 4 ends: `A confirmed blocking finding waits on the list the owner reads and holds the release.` The cards that wait for a look (6.3) come after the cards in scope, under `## Waiting for a look`: one line each, with the look it waits for and when its batch landed.
Its first line says that this review gives each of them its look, unless a confirmed blocking finding is about the card (7.6, rule 8).
The cards the review takes outside its batches (6.6) follow the batches under `Outside those batches, each waiting for a look. …`, each with what was said when it was finished, who finished it and when, and its exhibits.
Batches that landed inside the range and are not in the debt (reviewed before they landed, or needing no review) are listed after the cards under `## Also in this range, not yours to judge`, one line each with their cards (`B3, landed at 0a585a5: 4 Invoice numbers never repeat`), so that their changes are not reported as drift.
When the record is in a folder under the top of the repository it reviews (a topic folder of a larger repository), the scope is that folder, its record left out, and the files the batches in the debt changed: the diff in the scope line ends with `-- "<folder>" ":(exclude)<folder>/.minions" <files>`, and the brief says so, so commits of other work in that repository are not judged.
The rule about `plain` ends with: `A drift entry may reach the owner as a question: write each of its parts the same way.` and the rule on writing to him as to a stranger (6.1); its first sentence leaves out the clause on names and numbers, which that rule holds.

### 8.4 No lead brief

No agent is raised to decide one thing, so there is no lead brief (the owner's word of 2026-12-15: every board has a lead thread).
What the engine once raised a lead call for is a matter of the session that leads the board (11.5): the watch sends it to the lead's thread once as `decide`, with what to decide and the command that settles it, and `next` lists it among the moves.
The lead settles it within the owner's rules, the board's and the general ones of the person it runs for; what they do not settle, or two settle differently, is a question to him that the card waits on (`ask … --blocks <card>`), and that runs on its choice only when a sentence of his lets such work go on (`--meanwhile <n> --allowed-by "…"`), written for a stranger (6.1); what is never its alone stays his: the goal, a protection, taking a card he did not let in into work, anything that leaves the machine, money.
`brief` takes a batch or a review.

### 8.5 Budgets

The static text of a worker's brief stays under 3300 characters and of a reviewer's under 3200; the cards' documents are not static text and have their own budget (8.1).
A test asserts it, leaving out what differs from one machine to another: the board's folder, the tool's path and full commit ids.
The digest of `next` for a board of 200 cards stays under 3000 characters.
A test asserts it.

### 8.6 Caretaking visit

`visit <B>` prints the brief of a visit of the batch's pull request (7.7.1, item 10).
It is refused for a batch that does not wait for its pull request.

```
# Visit brief · the pull request of batch B3
You look after the pull request of batch B3 on the board "<goal, cut to 120 characters>" once: look, act, record what you saw, and stop. Work only in <worktree>, on branch <branch>. A visit is no attempt and nobody waits on you: what you leave undone, the next visit takes.
Nobody reads this chat: a question goes into what you hand in.
Decide within the owner's rules: the ones below and the general rules of the person you run for count the same. Where neither settles it, or two settle it differently, ask it as step 4 says, and go on.

## Boundaries
## The pull request
<address> into <base>                   (or: not open yet: it goes into <base>)
cards: 21 <title>; 22 <title>
the owner merges it (merge.by)          (or: its worker merges it (merge.by.<name>))
last look: <said by w3 | seen by the tool (pr.status)> <age>: gates <g> · <n> remarks · <can be merged | cannot be merged yet>
joined since the last report: 23 <title> (from the remark <address>): its criteria are in minions show 23
remarks filed already, never again: <address> …

## Rules in force for you
## Checks
## How you visit
1. Look once, with your own means on the forge: the required gates, the remarks not resolved, and whether the forge lets it be merged now.
2. Not open yet: push <branch>, open the pull request into <base>, its title and description written by the repository's own rules (its guide, its templates, the rules of this machine), and record it: minions pr B3 <address>
   Nothing you write into the repository names Minions, a board label (B12, P12) or a card number: no code, comment, test, file, commit message, branch or pull request; the Minions repository itself is the one exception.
3. A gate red, or a card joined since the last report: fix it here, commit (the message by the repository's own rules), push, and report again with every card of the batch, as minions brief B3 says in its rules 6 and 7.
4. Each remark not filed yet, once, with its address: a change it asks for that you would make goes on the board, where it joins this pull request when the owner or the session that leads the board lets it in: minions add --under <requirement>.<n> --from B3 --remark <address> --again (on a board that changes no product: minions add "<title>" --plain "…" --c "…" --from B3 --remark <address>); anything else, a change no requirement says among it, is one question in five parts, the answer you propose being the option you recommend, and his to answer: minions ask "<what the person asks>?" --context "…" --option "<choice> => <what it leads to>" --option "<choice> => <what it leads to>" --recommend <n> --because "…" --blocks <cards or references>|--nothing-waits --from B3 --remark <address>. One question to him at a time: the rest wait for a later visit
5. Never write under the pull request: no comment, reply, review, resolved or closed thread, and no closing of the pull request. The owner answers people.
6. (merge.by worker) Merge it only when the forge reports that it can be merged: every required check green, every required approval given, no conflict. Use the forge's own merge with the method the repository requires; never bypass a rule of the forge. Then: minions land B3 (after a squash or a rebase: minions land B3 --commit <commit>); the tool lands it only when it finds the work in origin/main.
6. (merge.by owner) Never merge it: the owner merges it. When the forge reports that it can be merged, record that (step 7) and stop.
7. Last, record what you saw: minions pr B3 --seen --gates green|red|pending --remark <address>… --mergeable yes|no, one --remark for each remark not resolved. Your last message is the tool's answer line and nothing else.
```

The lines `last look` (only once the pull request is recorded), `joined since the last report` and `remarks filed already` are left out when there is nothing to say.
The budget of 8.5 holds for it.
