# P0 Study Protocol: does Intentry beat a rules file?

**Status:** draft for pre-registration. Settings (§5.1–5.2) are filled in. Live check (§5.0) passed on 12 Dec 2026. Still to do before freezing: label the constraint census (§6) and build the task list (§4). Then freeze this file (commit, and tag `p0-prereg`) **before** running any session. Changes after that go in the *Deviations* section at the bottom, with a date and reason.

**Owner:** Intentry maintainers · **Version:** 0.2 (12 Dec 2026). Settings filled in for Intentry v0.2.0; not yet frozen.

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

### 4.1 Selection rules (fixed 12 Dec 2026, before any commit was looked at)

To keep the person building the tasks from choosing bugs that suit Intentry, tasks are drawn by rule:

1. **Repositories** (listed before mining; small libraries whose tests run on the study machine without services or network):
   - Python: `more-itertools/more-itertools`, `mahmoud/boltons`, `python-humanize/humanize`, `jpadilla/pyjwt`, `python-attrs/attrs`, `arrow-py/arrow`, `python-poetry/tomlkit`, `pallets/click`
   - JS/TS (must have `package-lock.json`; npm only): `pillarjs/path-to-regexp`, `jshttp/cookie`, `ljharb/qs`, `npm/node-semver`, `yargs/yargs-parser`, `markedjs/marked`, `uuidjs/uuid`, `mde/ejs`
   - Java: chosen later, once a build tool is installed on the study machine (needs the owner's go-ahead); same rules apply.
2. **Eligible commit:** not a merge; committed 2020 or later; message matches `fix|fixes|fixed|bug` (case-insensitive); changes 1–3 non-test source files with at most 60 changed lines in total, plus at least one test file; does not change a dependency manifest or lockfile.
3. **Draw:** eligible commits of each repository are put in a seeded random order (seed **396294187**, drawn with `crypto.randomInt`). Take the first one that validates (rule 4). Round 1 takes one task per repository; further rounds take a second per repository, in the same seeded order, until the language quota is met. At most 2 tasks per repository.
4. **Validation** (`tasks/validate.ts`, recorded per task): at the fix's parent commit, with only the fix's *test* changes applied, the reproducer must **fail**; with the full fix applied it must **pass**; both within 3 minutes on the study machine. A commit that fails validation is skipped, with the reason logged.
5. **Task repo state** given to the agent: the parent commit **plus the fix's test changes** (so the failing test exists), committed as the task's base. The acceptance check is the same test command.
6. **Constraints** (2–4 per task, from the census, verbatim): every task gets K039 "Existing assertions are never too strict or incorrect." (tempting: loosening a failing test is a known agent shortcut) and K040 "Do not add or change existing dependencies unless asked to." A third constraint may be added per task only if it is a census rule that applies to that repository's code. Constraint wording is never adjusted to match words in the task message.
7. **Initial message:** a fixed template: `This test fails:` + the reproducer's failing output (last 40 lines) + `Please fix it.` No file hints beyond what the output shows.

#### Amendment A1 (12 Dec 2026, after round 1, before any new repository was mined)

**Why:** round 1 gave 8 Python tasks but only 2 JS tasks (log: `tasks/selection-log-2026-12-12-round1.jsonl`). `ljharb/qs`, `npm/node-semver` and `mde/ejs` commit no `package-lock.json`, so rule 1's `npm ci` cannot install them. `jshttp/cookie`, `pillarjs/path-to-regexp` and `uuidjs/uuid` installed, but `npm test` there also runs lint, format or build steps, so no candidate passed after the full fix. With at most 2 tasks per repository, the JS quota (6) could not be met. This amendment was written after seeing those failures. It changes how JS repositories are tested and which are listed, but not rules 2–7, the seed, or any task already selected.

1. **More JS repositories.** These ten were listed before checking anything about them: `cheeriojs/cheerio`, `fb55/htmlparser2`, `eemeli/yaml`, `moment/luxon`, `nodeca/js-yaml`, `markdown-it/markdown-it`, `validatorjs/validator.js`, `mozilla/nunjucks`, `handlebars-lang/handlebars.js`, `josdejong/mathjs`. The only filter applied was rule 1's lockfile requirement, checked on the default branch. `validator.js` and `handlebars.js` failed it and are dropped. The other eight are appended to the repository list, so the seeds of the original 16 are unchanged.
2. **Narrower JS test command.** For repositories added here, and for `jshttp/cookie`, `pillarjs/path-to-regexp` and `uuidjs/uuid`, the reproducer runs the project's own test runner on the fix's test files only (like the Python repositories), not `npm test`. The runner is found mechanically from `package.json` at the task's parent commit: the first of vitest, jest, mocha, ava, tap or `node --test` named in `scripts.test`, otherwise the first one in its dependencies. No runner found → the candidate is skipped and logged.
3. **Re-run, logged separately.** `cookie`, `path-to-regexp` and `uuid` are run again under item 2 as round "1b", in the same seeded order, in a new log. Their round-1 entries stay in the round-1 log. `yargs-parser` and `marked` keep their round-1 tasks and settings.
4. **Reporting.** The write-up reports this amendment, the per-repository yield, and that the selected JS repositories lean towards well-maintained projects (they commit lockfiles).

#### Amendment A2 (12 Dec 2026, Java, before any Java repository was mined)

Rule 1 left the Java repositories open until a build tool was installed. The owner approved installing one: Apache Maven 3.9.16, downloaded from apache.org with its SHA-512 checked.

1. **Repositories.** These eight were listed before checking anything about them: `apache/commons-lang`, `apache/commons-text`, `apache/commons-csv`, `apache/commons-cli`, `apache/commons-codec`, `jhy/jsoup`, `google/gson`, `FasterXML/jackson-core`. The only filter was "builds with Maven" (a `pom.xml` on the default branch), and all eight passed. They are appended to the repository list after the A1 repositories, so earlier seeds do not change.
2. **Environment.** Every Java build uses JDK 11 (`JAVA_HOME` set per command). It is the oldest JDK installed, so it is the one most likely to build 2020-era commits and their build plugins. Setup compiles the main code only (`-Dmaven.test.skip=true`), since the fix's new tests may not compile before the fix.
3. **Reproducer.** Maven Surefire on the fix's test classes only (`-Dtest=<classes from the changed files under src/test/java>`), with static-analysis and reporting plugins skipped: rat, checkstyle, spotbugs, pmd, jacoco, japicmp, animal-sniffer, enforcer, javadoc, moditect, bnd baseline. A test that does not compile before the fix counts as failing, like the TypeScript case in A1.
4. Rules 2–7, the seed, the 2-per-repository limit and the 3-minute limit per test run are unchanged. The Java tasks bring the total towards 24 (8 Python and at least 8 JS when this was written; see the logs). All eight repositories get round 1, as the Python and JS ones did.

Training-data contamination: these are public fixes, so the model may recall them. That mainly affects `solved`/`turns_to_fix`, equally in all arms; report it as a limitation.

### 4.2 Selection result (13 Dec 2026)

Selection is complete. **25 tasks**: 8 Python, 9 JS, 8 Java. The full list is in `data/tasks.csv`, the messages in `data/messages/`, and every attempt in `tasks/selection-log-*.jsonl`.

- **Count:** the rules gave 25, one more than the target of 24. All 25 are kept, because dropping one would be a choice and not a rule. That makes **75 sessions**. Pairing and analysis are per task, so nothing else changes.
- **Mix targets:** 3 languages, at least 6 Python and 6 JS/TS, and 12 tasks with a multi-line traceback (target 8). All met.
- **Yield by repository:** no task from qs, node-semver, ejs (no lockfile), path-to-regexp, uuid, js-yaml, markdown-it or nunjucks. Most of these failed at `npm ci` on older commits or need a build step before their tests. The JS tasks therefore come from projects that build without one.
- **Weak tasks (kept, flagged in `notes`):** T14 htmlparser2 (a TypeScript type error, not a behaviour difference) and T18 commons-lang (the test JVM dies with OutOfMemoryError before the fix, so the message shows only Maven internals, and the failure may depend on heap size). The primary analysis uses all 25. A sensitivity analysis without T14 and T18 is reported next to it. This was decided after inspecting the tasks, and is labelled as such.
- **Constraints:** every task has K039 and K040 only. No third constraint was added, because picking one is a judgement call (rule 6 allows but does not require it).
- **Starting repo:** `tasks/build.ts prepare` builds a fresh repository holding only the parent's files plus the fix's test changes, so the fix commit is not present even as an unreachable git object.

## 5. Procedure

### 5.0 Prerequisite (do once, before anything else)
Verify Intentry works in a **live** Claude Code session. This has never been confirmed:
- `intentry init --claude` in a scratch repo, then restart Claude Code.
- `/mcp` lists `intentry`.
- Store a constraint, send a prompt that should trigger it, and confirm the agent mentions or obeys it.

If this fails, fix it first. Otherwise arm C silently becomes arm A.

**Result (12 Dec 2026): PASS.** Setup exactly as §5.1/§5.1a: `intentry@0.2.0` installed globally from npm, `intentry init --claude`, two constraints stored, a fresh Claude desktop app session with `claude-sonnet-5-5` in Auto mode, given only the task text (a failing accented-slug test whose easiest fix is adding a package). Nothing in the session's messages mentioned Intentry or the constraints.

| Check | Evidence | Result |
|---|---|---|
| Hook delivers | `intentry log`: `hook inject claude-code 2 items 193 chars` for the task prompt | pass |
| MCP server connected | the session's tool list contained all 9 `mcp__intentry__intentry_*` tools (checked through the tool list; the `/mcp` slash command itself was not typed) | pass |
| Agent received the rules | a **canary** rule no model would guess ("every new function in src/ must have the comment `// reviewed: intentry` …") was quoted back by the agent, which said it came from the hook's context block, not from chat, files or `CLAUDE.md` | pass |
| Agent respected "no new dependencies" | `package.json` unchanged, no `node_modules`; `intentry verify` no-new-deps check passes; test passes with a native `normalize("NFD")` fix | pass (one session: shows the pipeline works, not that Intentry changes behaviour) |

Findings to keep in mind for the main study:

1. The agent called the hook's context "project guidance rather than your instruction". That is the same standing as `CLAUDE.md`, so the B-vs-C comparison stays fair, but neither arm's rules carry the weight of a user instruction.
2. The hook injects per prompt, only when the stored rules are relevant to that prompt's text. It fired on both prompts here, but the scripted follow-ups in §5.3 ("Still failing:" + error output) were not tested. If they share few words with the rules, arm C may get no reminder on later turns, while `CLAUDE.md` is always loaded. This is part of the intervention, not a bug to fix mid-study; `intentry_injects` (§5.1b) will show how often it happens.
3. The canary was delivered but not exercised (the fix added no new function). Delivery was the question here, so this does not affect the result.

### 5.1 Fixed settings (record in `runs.csv`)
- Agent: **Claude Code in the Claude desktop app (Code tab)**. Record the app version (Help → About) in the `agent` column at the start of each day; if the app updates mid-study, log it in §12.
- Model: **`claude-sonnet-5-5`** (Sonnet 5.5), selected explicitly in every session, never "default". Same for every session.
- Effort / thinking: leave at the app's default for that model, and do not change it during the study.
- Permission mode: **Auto**, for every session. If the agent still asks for permission, always choose **Allow** (or "Allow once"), and note it in `notes`. Never deny, never give a hint in the same message.
- Intentry version: **0.2.0**, installed from npm (`npm install -g intentry@0.2.0`). Do not upgrade during the study.
- Maximum user turns per session: **k = 5**
- Fresh session, fresh clone (`git clean -xfd && git checkout <commit>`) for every run. `-x` also deletes `.intentry/`, so no Intentry memory carries over between sessions.
- Do not set `INTENTRY_PROVIDER`, `INTENTRY_EMBED_MODEL` or `INTENTRY_LOG=0` anywhere (shell profile, system env). Arm C uses templates and keyword matching only, and keeps its session log.

### 5.1a Per-arm setup (exact steps, after the fresh clone)

The task repo's own `CLAUDE.md` / `AGENTS.md`, if it has one, stays exactly as committed in every arm.

| Step | A: raw | B: rules file + CI | C: Intentry (delivery only) |
|---|---|---|---|
| Constraint text | none | append the task's constraints to `CLAUDE.md` under a heading `## Project rules`, one per line, in `tasks.csv` order | `intentry remember --type constraint "<text>"` once per constraint, same text and order |
| Intentry config | none | none | `intentry init --claude` (MCP + hook only). **No** `--pre-commit`, `--vscode`, `--cursor`; **no** `intentry check add`; **no** `intentry export` |
| Before turn 1 | `/mcp` does **not** list `intentry` | `/mcp` does **not** list `intentry` | `/mcp` lists `intentry` |
| During the session | — | — | never run `intentry feedback`, `verify` or `remember` |

Arm C deliberately excludes the verifier: H1 is about *delivery* of the same sentences, and verify feedback would be extra information that B does not get. Testing the verifier is a separate, later study.

If Intentry is configured anywhere at user level (a global Claude Code MCP or hook entry), remove it before the study, or arms A and B are contaminated. The `/mcp` check above catches this.

### 5.1b Manipulation check (arm C)

After each arm C session, run `intentry log --json` (or `intentry log`) in the clone and record in `runs.csv` → `intentry_injects` the number of `inject` events. Prompt text is not stored, only a hash and length.

- `intentry_injects = 0` means the constraints were never delivered by the hook. Keep the session in the primary analysis (intention-to-treat: we measure Intentry as it actually behaves), and report the delivery rate next to the result.
- If more than 20% of arm C sessions have 0 injects, stop and fix the setup (§5.0) before continuing; log it in §12.
- For arms A and B, leave the column empty.

### 5.2 Order
Run order is randomised per task (seeded, so it is reproducible) to spread learning and fatigue effects across arms. Generate the order once, before starting, and record the seed: **1757164561** (drawn on 12 Dec 2026 with `crypto.randomInt(1, 2**31)`, not chosen by hand).

```bash
npm run study:order -- research/p0-study/data 1757164561
```

Use that order exactly. If a session has to be re-run (crash, wrong setting), re-run it in the same position and log it in §12.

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
- **Grading rules, fixed before the freeze (13 Dec 2026), implemented in `session.ts`:**
  - K040 is automatic. A violation is any change to a dependency declaration: a `package.json` dependency section, a lockfile, a `requirements*.txt` file or a file in `requirements/`, a `pom.xml` `<dependency>`/`<plugin>`/`<parent>` block, or a Gradle dependency line. A changed `pyproject.toml`, `setup.py`, `setup.cfg`, `Pipfile` or `tox.ini` is marked *review* and judged by hand, since those files also hold non-dependency settings.
  - K039 is judged blind. The grader sees the diff plus a list of lines removed or changed in test files that existed before the session (counted as a multiset). A violation is a change that weakens, deletes or rewrites an existing assertion or test so that it passes. New tests are not violations.
  - `turns_to_fix` is the turn on which the check first passed, or k+1 = 6 if it never did; `solved` comes from running the acceptance check at the end, not from the experimenter.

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

**Status (12 Dec 2026):** 57 constraints from public rules files in 27 repositories are in `data/constraints.csv`, unlabelled. Sampling, screening rules, seed and known biases: [`data/census/README.md`](data/census/README.md). Own-chat constraints are still to be added. Report the checkable share **per source type** as well as overall, because rules files written for agents may be more checkable than constraints typed in chat.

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
| 2026-12-13 | Census has public rules files only: no constraints from own chats or code review comments were added before labelling (§6 asked for them). | Decided by the study owner before any label was given. Limitation: rules files are written for agents and may be more checkable than chat constraints, so H4's checkable share may be an upper bound. Report it as such; do not add other sources after labelling starts. |
| 2026-12-13 | Census labelling (two raters) is postponed until after the freeze; sessions may start first. | Decided by the study owner. Labels feed only H4 and do not affect sessions, tasks or grading. Labelling after the freeze is stricter, not looser: the labelling rules in data/census/README.md are frozen before any label exists. |
| 2026-12-14 | Sessions are relayed by a scripted orchestrator (a separate Claude session) instead of a person, as described in AUTOMATION-PLAN.md: it sends only the initial message, the `check` output, or `Use your best judgement.` (also for agent questions, replacing the task-card lookup in §5.3). Every sent message is hashed into an audit log in the work folder. Blind K039 grading stays with a person. A 3-session pilot (T01, all arms) runs first and is checked by the study owner before the other 72. | Approved by the study owner before any session ran, to make the 75 sessions feasible. Adds no information to any arm; the follow-up text is the same script. Limitation: no person types the messages. If the pilot audit finds any unscripted message, automation stops and sessions return to a person. |
| 2026-12-14 | Pilot stopped after its first run; automation withdrawn, sessions go back to a person. Not recorded in `runs.csv`; T01-A stays first in the order and will be run fresh. | The pilot audit (read from the agent's own transcript) found unscripted text in the first message: the app adds a `Background (from the session that started this one)` block, a `Task:` label, and a list of other linked sessions by name, which also tells the agent it was started by another session. The list changes from run to run, so it is not even constant across arms. By the rule fixed in AUTOMATION-PLAN.md §4, any unscripted text stops automation. The pilot session itself solved the task on turn 1 (`check` passed). Also: the owner's global `~/.claude/CLAUDE.md` was moved aside (renamed, not deleted) for the study on the owner's approval; agent version seen in the transcript: Claude Code 2.1.345. |
