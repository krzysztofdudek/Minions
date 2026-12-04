# Results: the cost of running the process

Run on 2026-12-04 in the dev container (Node 22.23.5, linux arm64). Minions at commit 22b4be0. Jarl 6.4.0, read from `/jarl`.

Seed 7. 188 tasks in 20 packets (10 design, 2 usability, 8 review), carried in 56 packages of 1 to 4 tasks. Classes of the tasks: 42 routine, 134 standard, 12 critical (Jarl tiers light, standard, strong). 31 tasks carry a line that needs judgement. 17 packages (30 percent) hold one review finding that sends work back. Three packages in flight at once.

Characters are counted as JavaScript string length. Four characters are roughly one token.

## 1. Calls to the tool, by role

Written: the command line, or the MCP call as name and JSON arguments. Read: everything the tool printed back.

| Tool | Role | Calls | Written | Read | Calls per task | Written per task | Read per task |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Jarl 6.4.0 | director | 853 | 94,854 | 3,846,451 | 4.5 | 505 | 20,460 |
| Jarl 6.4.0 | worker | 73 | 12,698 | 11,603 | 0.4 | 68 | 62 |
| Jarl 6.4.0 | reviewer | 146 | 30,331 | 129,254 | 0.8 | 161 | 688 |
| Jarl 6.4.0 | merger | 412 | 45,521 | 265,826 | 2.2 | 242 | 1,414 |
| Jarl 6.4.0 | **all** | 1,484 | 183,404 | 4,253,134 | 7.9 | 976 | 22,623 |
| Minions balanced | console | 223 | 6,433 | 93,735 | 1.2 | 34 | 499 |
| Minions balanced | worker | 198 | 5,122 | 191,267 | 1.1 | 27 | 1,017 |
| Minions balanced | reviewer | 42 | 1,578 | 84,658 | 0.2 | 8 | 450 |
| Minions balanced | **all** | 463 | 13,133 | 369,660 | 2.5 | 70 | 1,966 |
| Minions fast | console | 203 | 6,040 | 83,717 | 1.1 | 32 | 445 |
| Minions fast | worker | 192 | 4,998 | 186,272 | 1.0 | 27 | 991 |
| Minions fast | reviewer | 32 | 1,198 | 73,148 | 0.2 | 6 | 389 |
| Minions fast | **all** | 427 | 12,236 | 343,137 | 2.3 | 65 | 1,825 |
| Minions strict | console | 285 | 7,752 | 127,640 | 1.5 | 41 | 679 |
| Minions strict | worker | 219 | 5,887 | 216,445 | 1.2 | 31 | 1,151 |
| Minions strict | reviewer | 112 | 4,238 | 142,408 | 0.6 | 23 | 757 |
| Minions strict | **all** | 616 | 17,877 | 486,493 | 3.3 | 95 | 2,588 |

## 2. Everything each role writes and reads

Adds to the calls: other commands of the process (git worktree, git merge, running the check by hand), files an agent composes (a packet of cards, a verdict, a probe), the prompt that raises an agent (written by whoever raises it, read by the agent), and the report an agent hands back.

| Tool | Role | Agents raised | Other commands | Files written | Written in all | Read in all | Written per task | Read per task |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Jarl 6.4.0 | director | 0 | 56 | 0 | 1,224,426 | 3,925,385 | 6,513 | 20,880 |
| Jarl 6.4.0 | worker | 56 | 129 | 0 | 42,548 | 393,347 | 226 | 2,092 |
| Jarl 6.4.0 | reviewer | 73 | 73 | 0 | 73,557 | 589,436 | 391 | 3,135 |
| Jarl 6.4.0 | merger | 56 | 168 | 0 | 79,637 | 577,312 | 424 | 3,071 |
| Jarl 6.4.0 | **all** | 185 | 426 | 0 | 1,420,168 | 5,485,480 | 7,554 | 29,178 |
| Minions balanced | console | 0 | 0 | 20 | 61,364 | 100,023 | 326 | 532 |
| Minions balanced | worker | 62 | 0 | 0 | 9,932 | 203,549 | 53 | 1,083 |
| Minions balanced | reviewer | 21 | 0 | 38 | 15,201 | 88,997 | 81 | 473 |
| Minions balanced | **all** | 83 | 0 | 58 | 86,497 | 392,569 | 460 | 2,088 |
| Minions fast | console | 0 | 0 | 20 | 59,596 | 89,756 | 317 | 477 |
| Minions fast | worker | 60 | 0 | 0 | 9,805 | 198,162 | 52 | 1,054 |
| Minions fast | reviewer | 16 | 0 | 33 | 13,426 | 76,504 | 71 | 407 |
| Minions fast | **all** | 76 | 0 | 53 | 82,827 | 364,422 | 441 | 1,938 |
| Minions strict | console | 0 | 0 | 20 | 70,017 | 136,213 | 372 | 725 |
| Minions strict | worker | 56 | 0 | 0 | 10,264 | 228,275 | 55 | 1,214 |
| Minions strict | reviewer | 56 | 0 | 73 | 26,756 | 154,533 | 142 | 822 |
| Minions strict | **all** | 112 | 0 | 93 | 107,037 | 519,021 | 569 | 2,761 |

## 3. What each tool did to reach the end

The real loop the scenario takes its shape from is in the last column. The benchmark did not aim at its counts.

|  | Jarl 6.4.0 | Minions balanced | Minions fast | Minions strict | The real loop |
| --- | --- | --- | --- | --- | --- |
| Every task done | yes | yes | yes | yes | yes |
| Leases or batches | 56 | 62 | 60 | 56 | 56 |
| Reviews of one lease or batch | 73 | 11 | 11 | 56 |  |
| Debt reviews |  | 10 | 5 | 0 |  |
| Verdicts | 73 | 21 | 16 | 56 | 151 |
| Verdicts that sent work back | 17 | 4 | 4 | 17 | 84 |
| Planted findings raised | 17 of 17 | 17 of 17 | 17 of 17 | 17 of 17 |  |
| Work sent back: rounds, returns and fix cards | 17 | 17 | 17 | 17 | 76 |
| Packages landed with no review | 0 |  |  |  |  |
| Evidence rows typed by agents | 492 | 0 | 0 | 0 | 1196 |
| Lines in the log, or events | 2,664 | 1,045 | 979 | 1,147 | 3818 |
| Marked seen by hand (a defect, see the README) |  | 0 | 0 | 0 |  |
| Boot calls: resume and branches, or next | 406 | 119 | 106 | 152 |  |
| Characters the boot calls printed | 2,576,539 | 57,712 | 50,348 | 80,113 |  |
| Briefs the director copied into prompts (characters) | 1,116,088 | 0 | 0 | 0 |  |
| show after done: calls, characters | 188, 208,698 |  |  |  |  |
| Refused calls | 0 | 0 | 0 | 0 |  |

## 4. What a role reads once

The briefs are those of package 28, a middle package of 4 tasks. Under Minions balanced the reviewer of a standard package is the debt reviewer, so its brief covers every card of that debt.

| Text | Jarl 6.4.0 | Minions balanced | Minions fast | Minions strict |
| --- | --- | --- | --- | --- |
| Director or console: skill and reference | 21,656 (SKILL.md 7,220 + jarl.md 14,436) | 6,255 (SKILL.md) | 6,255 (SKILL.md) | 6,255 (SKILL.md) |
| Worker: role definition | none | 684 | 684 | 684 |
| Worker brief | 7,094 | 2,813 | 2,813 | 2,813 |
| Reviewer: role definition | none | 718 | 718 | 718 |
| Reviewer brief | 6,438 (one lease) | 5,536 (debt, 17 cards) | 10,621 (debt, 43 cards) | 2,490 (batch) |
| Merger brief | 5,167 | no merger: the tool lands | no merger: the tool lands | no merger: the tool lands |

## 5. Where am I

Jarl: `resume`. Minions: `next`. Taken once half of the packages had landed, and at the end.

|  | Jarl 6.4.0 | Minions balanced | Minions fast | Minions strict |
| --- | --- | --- | --- | --- |
| Middle | 12,258 | 437 | 431 | 494 |
| End | 16,330 | 437 | 433 | 435 |

## 6. Standing context

What sits in a session before any work.

- Jarl, in every session that has the plugin, the raised agents included: the MCP tool list, 40,412 characters (the `tools/list` answer of 40 tools), the server's instructions, 337, and the skill's description, 683. Together 41,432. A host that loads tool schemas only on demand holds the 40 names instead, 417 characters.
- Minions, in every session: the skill's description, 631, and the descriptions of its three agents, 407. Together 1,038.
- Minions, in the console's session only: the session-start hook prints the board, 845 characters at the middle and 845 at the end.

Agents raised in all, and the standing context they carry when each one loads the whole list:

|  | Jarl 6.4.0 | Minions balanced | Minions fast | Minions strict |
| --- | --- | --- | --- | --- |
| Agents raised | 185 | 83 | 76 | 112 |
| Standing context of those agents | 7,664,920 | 86,154 | 78,888 | 116,256 |

## 7. The record on disk at the end

|  | Jarl 6.4.0 | Minions balanced | Minions fast | Minions strict |
| --- | --- | --- | --- | --- |
| Bytes | 524,611 | 361,110 | 340,246 | 391,148 |
| Files | 192 | 592 | 546 | 606 |
| Without `local/` (what a shared record commits) | the whole `.jarl/` | 358,489 bytes, 20 files | 337,705 bytes, 20 files | 388,506 bytes, 20 files |

## Parameters

```
{"seed":7,"tasks":188,"packages":56,"rework":0.3,"judgement":0.2,"routine":0.2,"critical":0.1,"wip":3}
```

Rework packages: 6, 7, 10, 12, 16, 17, 30, 33, 36, 37, 38, 41, 48, 50, 51, 53, 55.
