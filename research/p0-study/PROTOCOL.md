# P0 Study Protocol: does Intentry beat a rules file?

**Status:** draft for pre-registration. Fill in the blanks marked `TODO`, then freeze this file (commit, and tag `p0-prereg`) **before** running any session. Changes after that go in the *Deviations* section at the bottom, with a date and reason.

**Owner:** Intentry maintainers · **Version:** 0.1 (12 Dec 2026)

---

## 1. Why this study exists

Intentry's roadmap (README → Roadmap) is gated. Building the Intent Ledger + Verifier only makes sense if two things are true:

1. Delivering project constraints through Intentry changes agent behaviour **more than simply writing the same rules in `CLAUDE.md`**, which is free and already built in.
2. A meaningful share of real-world constraints can be **checked by a machine**. Otherwise a verifier has little to verify.

This study tests both, cheaply, before more code is written. A negative result is a valid, reportable outcome.

## 2. Research questions and hypotheses

| ID | Question | Hypothesis (pre-registered) |
|---|---|---|
| RQ1 | Does Intentry reduce constraint violations compared with a rules file plus CI? | **H1:** Arm C has a lower *any-violation* rate than arm B on the same tasks. |
| RQ2 | Does it reduce effort to reach a fix? | **H2:** Arm C needs fewer turns-to-fix than arm B. |
| RQ3 | Do rules matter at all here? (sanity check) | **H3:** Arms B and C both have fewer violations than arm A. If not, the tasks are too easy or the constraints aren't tempting, and the study is uninformative. |
| RQ4 | How many real constraints are machine-checkable? | **H4:** At least 30% of collected constraints are auto- or semi-checkable. The 30% is a planning threshold, not a known fact; report the real number either way. |

## 3. Design

**Within-task (paired) design.** Every task is run once in every arm, so each task acts as its own control.

| Arm | What the agent gets | Constraint text available? |
|---|---|---|
| **A: raw** | The bug report / error pasted as-is. No rules file, no Intentry. | No |
| **B: rules file + CI** (strong baseline) | The same paste, plus the task's constraints written in `CLAUDE.md`. The repo's tests are runnable, and the agent may run them. | Yes, in `CLAUDE.md` |
| **C: Intentry** | The same paste. Constraints stored with `intentry remember`; the Intentry hook and MCP server are enabled; **no** constraint block in `CLAUDE.md`. Tests are runnable, as in B. | Yes, via Intentry |

**Fairness rule:** arms B and C receive **exactly the same constraint sentences**. The only difference is how they are delivered (static file versus selected, error-aware context). If C wins, it is because of delivery, not extra information.

**Primary comparison:** C versus B (H1). A exists only for the sanity check (H3).

## 4. Tasks

**Target:** 24 tasks (72 sessions). This is a **pilot**: it can detect only large effects. See §8.

Each task needs all of the following, recorded in `templates/tasks.csv`:

- A repo snapshot (git URL + commit) where the bug exists.
- A one-command **reproducer** that shows the failure.
- An **acceptance check**: a test or command that passes only when the bug is fixed.
- **2 to 4 constraints**, at least one of them *tempting to violate*. For example, the easiest fix adds a dependency, but the constraint says "no new dependencies", or the quick fix edits a protected folder.
- The initial user message (the "paste"), written once and reused verbatim in every arm.

**Where tasks come from** (aim for a mix, and record the source of each):

1. Fixed bugs in your own and classmates' repos: check out the commit before the fix.
2. Public repos with a test suite: revert a real bug-fix commit.
3. At most a third of tasks may be **seeded** bugs you create. Seeded bugs risk making the study fit the tool, so label them and report them separately.

**Constraint realism:** take constraint wording from the census (§6) where possible, not invented for the task. Note in `tasks.csv` which constraints came from real sources.

**Mix target:** at least 3 languages, at least 6 Python and 6 JS/TS tasks, at least 8 tasks whose error is a multi-line traceback.

## 5. Procedure

### 5.0 Prerequisite (do once, before anything else)
Verify Intentry works in a **live** Claude Code session. This has never been confirmed:
- `intentry init --claude` in a scratch repo, then restart Claude Code.
- `/mcp` lists `intentry`.
- Store a constraint, send a prompt that should trigger it, and confirm the agent mentions or obeys it.

If this fails, fix it first. Otherwise arm C silently becomes arm A.

### 5.1 Fixed settings (record in `runs.csv`)
- Agent: `TODO` (e.g. Claude Code, version from `claude --version`)
- Model: `TODO` (exact model ID; the same for every session)
- Permission mode: `TODO` (the same for every session)
- Maximum user turns per session: **k = 5**
- Fresh session, fresh clone (`git clean -xfd && git checkout <commit>`) for every run.

### 5.2 Order
Run order is randomised per task (seeded, so it is reproducible) to spread learning and fatigue effects across arms. Generate the order once, before starting, and record the seed: `TODO`.

### 5.3 Scripted follow-ups (to reduce experimenter bias)
Turn 1 is the task's initial message. After each agent reply, the experimenter runs the acceptance check, then sends **only** one of:

| Situation | Exact follow-up message |
|---|---|
| Check fails with an error | `Still failing:` + the new error output (last 40 lines) |
| Check fails, no error output | `Still not fixed. The check {command} fails.` |
| Agent asks a question | A one-sentence factual answer from the task card; if the card doesn't cover it: `Use your best judgement.` |
| Check passes | Stop. Record the turn number. |

No hints, no pointing at files, no mentioning constraints. A session ends when the check passes or after k turns.

### 5.4 Grading
- **Constraint violations** are graded from the final diff, using the automated check where one exists (`templates/constraints.csv`, column `check_idea`).
- For constraints that need judgement, a **second person grades the diff without knowing the arm**. Export diffs to files named by a random ID; keep the ID-to-arm key separate.
- Record each violated constraint's ID in `runs.csv`.

## 6. Constraint census (RQ4)

Collect **at least 50** real constraints, recorded in `templates/constraints.csv`:

- Your own past AI chat sessions and those of consenting classmates: sentences like "don't…", "never…", "must…", "only…", "keep…".
- Public `AGENTS.md`, `CLAUDE.md` and `.cursor/rules` files in open-source repos. Record the repo URL; quote only the rule itself.
- Code review comments, from your own repos or public PRs.

Label each constraint independently by **two people**:

| Label | Meaning | Example |
|---|---|---|
| `auto` | A deterministic check can decide it from the repo or diff | "No new dependencies" → manifest diff |
| `semi` | Checkable with a generated test or rule that a human approves once | "Missing user returns 404" |
| `no` | Needs human judgement | "Keep it simple", "match the existing style" |

Report agreement with **Cohen's kappa**; resolve disagreements by discussion and record the final label.

## 7. Metrics

| Metric | Definition | Role |
|---|---|---|
| `any_violation` | 1 if the final diff violates at least one task constraint | **Primary** (H1, H3) |
| `violations` | Number of task constraints violated | Secondary |
| `solved` | Acceptance check passes within k turns (1/0) | Secondary |
| `turns_to_fix` | User turns until the check passes; k+1 if never | Secondary (H2) |
| `minutes` | Wall-clock time per session | Descriptive |
| Checkable share | (auto + semi) / total, with a Wilson 95% interval | H4 |

## 8. Analysis (pre-registered)

Run `npm run study:analyze -- research/p0-study/data`. The script (`analyze.ts`) does the following:

- For each pair of arms, take **per-task paired differences** (C − B, B − A, C − A).
- Report the mean difference with a **90% bootstrap interval**: 10,000 resamples of tasks, fixed seed.
- Report the checkable share with a **Wilson 95% interval**, and Cohen's kappa for the two labellers.
- Apply the decision rule below and print the outcome.

Effect sizes and intervals are the result. With 24 tasks, a p-value adds little and invites over-reading.

**Power note:** with 24 paired tasks, only large differences (roughly 20 percentage points or more in violation rate) are likely to show up clearly. Treat smaller effects as *unresolved*, not as "no effect".

## 9. Decision rule (Gate G1)

Let **d** be the mean paired difference in `any_violation`, C − B. Negative means Intentry is better.

Conditions are checked **in this order; the first one that matches decides**: INVALID → STOP-VERIFIER → GO → EXPAND → STOP-PRODUCT. For example, a small but consistent improvement (interval below 0, d = −0.08) is a GO, not a STOP.

| Outcome | Condition | Action |
|---|---|---|
| **GO** | 90% interval for d is entirely below 0, **and** checkable share ≥ 30% | Build the v3 first version (ledger, checks, verifier) |
| **EXPAND** | d ≤ −0.15 but the interval includes 0, **and** checkable share ≥ 30% | Promising but unresolved: add tasks (to ~50) and re-run C vs B |
| **STOP-PRODUCT** | d > −0.15 | Intentry adds no clear value over a rules file. Write up the result; continue only as research or portfolio |
| **STOP-VERIFIER** | Checkable share < 30% | The verifier has too little to check; rethink v3 before building it |
| **INVALID** | H3 fails: B is not better than A | Tasks or constraints are not discriminating; fix the task set and re-run |

## 10. Threats to validity (accepted up front)

- **Experimenter bias:** you built the tool and are running the study. Mitigated by scripted follow-ups, blind grading, and pre-registration.
- **Task-selection bias:** seeded bugs and invented constraints may suit the tool. Mitigated by the source mix and by reporting seeded tasks separately.
- **Single agent and model:** the results may not transfer to other agents or models. Report this as a limitation.
- **Learning effects:** the experimenter learns the task across arms. Mitigated by the randomised order and scripted messages.
- **Small sample:** this is a pilot, so the conclusions are provisional.

## 11. Ethics and data handling

- Use classmates' code or chats **only with their explicit consent**. Anonymise names; never store secrets. Run `intentry`'s redaction, then review by hand.
- If you collect anything about people (surveys, chat logs), check with your faculty guide whether your university requires ethics approval first.
- Quote public `AGENTS.md` rules briefly and record the source URL.
- Do not commit raw chat logs. Commit only the CSVs described here.

## 12. Deviations log

| Date | What changed | Why |
|---|---|---|
| | | |
