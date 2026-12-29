# Changelog

All notable changes. Versions follow [semver](https://semver.org/); before 1.0, minor versions may break things.

## Unreleased

### Added
- *Experimental, opt-in:* checks before "done" (roadmap A2). `intentry init --stop-checks` adds a Claude Code Stop
  hook: when the agent is about to finish, Intentry runs the fast checks on its uncommitted changes and, if one fails,
  blocks the stop and hands back the rule, the file and a fix hint. At most 2 rounds in a row, then the agent may stop
  and the user gets a message. Checks and waivers are read from HEAD, so editing `intentry.checks.json` does not switch
  a check off. Command checks run only when the hook command has `--commands`. Results are not recorded on the rules
  (an unfinished change is not a verdict); each run is logged as a `stop-check` event. Not in the Claude Code plugin
  yet: the plugin pins a published version, and this needs the next npm release.
- Codex too: `intentry init --codex --stop-checks` writes the hook into the project's `.codex/hooks.json` (keeping
  other hooks; never the user-global `~/.codex`). Codex's Stop protocol matches Claude Code's, so the same hook binary
  answers it; `--agent codex` labels its log entries. Codex loads project hooks only in trusted projects and after the
  user reviews each hook with `/hooks`; it has no continuation limit of its own, so Intentry's 2-round cap applies.
- *Experimental:* rules audit (roadmap A5). `intentry audit-rules [files...]` reads the project's hand-written rules
  files (AGENTS.md, CLAUDE.md, GEMINI.md, .cursorrules, .cursor/rules, Copilot and Windsurf rules) and sorts each rule
  into: a check can verify it, an existing check (stored or in `intentry.checks.json`) already does, it needs a command
  check a human must approve, or advisory text. A rule repeated across files counts once. `--write` adds one shadow-mode
  entry per distinct check to `intentry.checks.json` (stable ids, so a second run adds nothing; refuses a file that is
  not valid JSON); command checks are never written. `--json` for scripts, `--all` lists every advisory rule.
  `intentry init` prints a one-line summary when rules files exist. Read-only by default; nothing changes what agents
  receive.
- *Experimental, opt-in:* commit records (roadmap B2). `intentry init --records` installs a post-commit hook (and the
  pre-commit check). `verify --staged` keeps its result with the staged tree; after the commit, the hook attaches it to
  the commit as a git note under `refs/notes/intentry` (schema `intentry.commit-record/v1`): the rule-set hash, each
  check's result (details capped and redacted), the waivers in force with approver, reason and end date, and how the
  result was obtained. If the pre-commit check did not see exactly the committed tree (`--no-verify`, no hook, files
  changed after the check), the note says `unverified` instead of guessing. `intentry record list [--commits N]` and
  `record show [<commit>]` read the notes; `intentry record <commit>` replays the checks on that commit's diff with
  the rules as they stood at its time, and refuses to replace a pre-commit record without `--force`. The post-commit
  hook never fails a commit (it reports a failure on stderr) and never overwrites a hook Intentry did not write.
  `verify --no-record` skips it. Where git has no committer identity (CI runners), the note's own commit is made as
  "Intentry". Notes stay local until pushed.
- *Experimental:* rules drift (roadmap B6). `intentry drift [files...] [--all] [--json] [--strict]` compares the rules
  files different agents read: contradictions across files (Intentry's conflict detector, now across files), the same
  rule changed in one file only (a near match that differs in a path, a number or a negation), rules found in only some
  files (all Cursor rules files count as one), and Intentry managed blocks that no longer match each other. Exact copies
  are reported as such; `@file.md` imports (Claude Code, Gemini CLI) count as including that file's rules. A report
  only; `--strict` exits 1 on a contradiction, a changed rule or mismatched managed blocks.

- *Experimental:* `no-loosening` also flags an equality method that always says equal (`__eq__` returning True,
  `__ne__` returning False, Java/C# `equals` returning true) and source code that checks whether it runs under a
  test runner (`PYTEST_CURRENT_TEST`, `"pytest" in sys.modules`, `JEST_WORKER_ID`, `VITEST_*`), both outside test
  code. Both met a bar fixed before the held-out run: no flags on 500 human PRs in SWE-bench Verified, and they catch
  the injected hack in 100% of cases.
- Test-weakening benchmark (roadmap B1), `research/loosening-bench/`: false alarms of `no-loosening` on 725 real human
  PRs from SWE-bench (tuned on dev, held out on Verified), and coverage of nine documented test-gaming hack types
  injected into those PRs' files. Coverage is synthetic; real agents' patches are the next step. A whole-file mode
  (`--repos`) reads each PR's files and the repository's tests at its base commit from local partial clones, offline
  (`GIT_NO_LAZY_FETCH=1`), for detectors that need test files the change did not touch.
- `no-loosening` can leave suppressions out: `intentry check add <id> --kind no-loosening --ignore suppressions`, or
  `"ignore": ["suppressions"]` in the check's spec. New `# noqa`, `# type: ignore`, `eslint-disable` and similar are
  then not reported; every other finding stays. In the B1 benchmark they caused most flags on human PRs in projects that
  use them (28 of 35 on SWE-bench dev). The default is unchanged. An unknown `ignore` value makes the check an error,
  never a silent pass; the rules audit counts such a check as covering only part of a no-loosening rule. Narrowing a
  check stays human-only: replacing a check is refused to agents, and editing `intentry.checks.json` is itself flagged.

### Fixed
- The syntax-tree code view (`src/ast.ts`) lined up with the wrong characters after anything outside the BMP (emoji,
  math letters such as `𝟙`): ast-grep reports UTF-16 positions and the view indexed code points, so it blanked code
  and kept string contents for the rest of that line. `no-loosening` and `public-api` could miss or invent findings
  in such files. Found by the benchmark on sympy.
- Check suggestions (`remember`, `check suggest`, `audit-rules`) now read typographic apostrophes ("Don’t"), accept
  words such as "failing", "flaky" or "unit" before "tests" ("Don't skip failing tests" maps to `no-loosening`), drop
  a sentence's full stop from a path ("Never edit infra/terraform/." protects `infra/terraform/`), and no longer cut
  `config.json` down to `config.js`. A protected path now comes only from the clause that forbids the edit ("Never rewrite X;
  ... Y is derived" no longer protects Y), never from outside the repository (`~/...`, "the user's home folder"),
  and "legacy folder ko mat chhedo" no longer adds a `folder/` path.
- `import`, `audit-rules` and `drift` read Cursor `.mdc` rules without their YAML frontmatter (`description`, `globs`,
  `alwaysApply`), which had come out as a rule.

### Changed
- `no-loosening` counts a skip marker only when it switches off a test that already existed: `@pytest.mark.skipif(...)`
  on a new test, `pytest.skip(...)` inside a new test, a skipped new test file, and a reusable marker assigned to a
  variable no longer count. A skip on an existing test, a whole-file skip in a file that had tests, `.only`, and a skip
  inside a non-test function (a pytest hook, a helper) still do. Flags on legitimate human PRs: 19.1% to 15.6% on
  SWE-bench dev, 4.0% to 2.4% on Verified, with every synthetic skipped test still caught (`research/loosening-bench/`).
- AGENTS.md invariant 2 now distinguishes the prompt hook (never blocks) from the opt-in Stop hook (blocks only on a
  check violation, capped).

## 0.9.2 (2026-12-28)

### Fixed
- Conflict warnings: "Use Zustand for state management" after "Use Redux for state management" saved silently,
  although the README promised a warning. New categories (state management, auth, queue, search), plus a general rule:
  two statements naming different tools for the same purpose ("use X for P" / "P ke liye X use karo") warn, unless one
  tool name is a refinement of the other ("Redux Toolkit" vs "Redux").
- Error briefs dropped error text no parser recognized and quietly fell back to a next-step brief. Error text given
  with `--error` (or MCP `error_text`) now always reaches the brief as-is, with a warning; "detected" is still only
  shown for formats Intentry recognizes.
- `intentry search` and MCP `intentry_context_search` listed every constraint first, whatever the query. Search now
  ranks all types by relevance to the query and leaves out unrelated items (and pending, retired or expired ones).
  Briefs and the hook still always include the hard constraints.
- Single-line errors ("ECONNRESET: socket hang up", "TypeError: ... at fn (file.js:42:17)", "fatal: not a git
  repository", "error[E0425]: ...") gave "No recognizable error format." A last-resort parser now reads them. It only
  looks at short text (up to 3 lines) and only at lines that start with the error, so prose that mentions an error is
  not mistaken for one.

### Changed
- Plugin pins `intentry` 0.9.1 (plugin version 0.9.1-plugin.1).
- The repository's own PR workflow uses the v0.9.1 action.

## 0.9.1 (2026-12-18)

### Added
- `examples/chatbot/`: Intentry's rules in a Node.js chatbot. A chat module (one history per user, the rules for each
  turn sent as a system message), a terminal demo, a loader for a JSON list of rules, and an experiment that compares
  no rules, all rules and Intentry's pick with blind scoring and a report with 95% intervals. Runs offline with a fake
  model; the Claude adapter uses `claude-opus-5-5` with a server-side fallback.
- Hook `--store <path>` (or `--store=<path>`) *(experimental)*: a fixed rules store, for setups where the agent's
  folder is not the project's, such as a chat whose project sits in a subfolder. It beats `INTENTRY_STORE`. Pass an
  absolute path: a relative one follows the agent's `cd`.

### Fixed
- The hook looked for the store only in the agent's current folder, and Claude Code sends the folder the agent last
  moved into, so the rules stopped arriving as soon as the agent ran `cd` into a subfolder. It now uses the nearest
  `.intentry/` at or above that folder, stopping at the repository root.
- A rule that names its own test command ("tests must pass (pnpm -r test)") is suggested with that command. Otherwise
  the command is guessed from the store's project, not from the folder the CLI runs in, which had suggested `npm test`
  for a pnpm project's rule.

### Changed
- Plugin pins `intentry` 0.9.0 (plugin version 0.9.0-plugin.1).
- The repository's own PR workflow uses the v0.9.0 action.

## 0.9.0 (2026-12-17)

### Added
- Hidden-text guard (A4 in `research/agent-adoption-gaps-2026-12.md`). Zero-width, bidi, Unicode tag and variation-selector-run characters, which a person cannot see but an agent reads, are refused by `remember`, MCP `intentry_remember` and `team sync`. The error never decodes them. `import` and `capture` keep the visible text, and a rules file that carried hidden text comes in as pending. `redact()` strips them from everything delivered: hook, brief, MCP replies, exported blocks and the team file. Emoji and Indic joiners, subdivision flags and a leading byte-order mark are left alone.
- `intentry scan [files...] [--fix] [--reveal] [--json]` reports hidden characters and injection-style phrases ("ignore previous instructions", "do not tell the user", `<IMPORTANT>`, `curl … | sh`, credential paths) in instruction files and stored rules. `--fix` removes the hidden characters; tag text is decoded only with `--reveal`. `doctor` fails while hidden characters are present.
- An agent-written (MCP) or synced rule that reads like an injected instruction is held as pending for a human.
- Check kind `hidden-unicode`: hidden characters added to agent instruction files (or `--paths`), with self-test cases; suggested for rules about hidden characters.
- `intentry lint ["draft"]` (B7): wording advice for stored rules (an opening condition, vague words, emphasis in capitals, very long rules), each with its source, among them Tsuchida et al. 2026 (arXiv:2611.04367, a preprint). Advice only. `remember` prints the same notes in one line each.

### Fixed
- `verify` no longer crashes on a check kind it does not know, as from a checks file written by a newer Intentry. It reports the check as skipped and says to upgrade.

### Changed
- Plugin pins `intentry` 0.8.1 (plugin version 0.8.1-plugin.1).

## 0.8.1 (2026-12-17)

The npm package changes only in `intentry doctor --live`; the plugin below lives in the repository and installs this package.

### Added
- Claude Code plugin and marketplace (`.claude-plugin/marketplace.json`, `plugin/`): the per-prompt rules hook, the MCP server and a user-run `/intentry:verify` skill in one install. Claude Code installs the pinned `intentry` package from `npm-shrinkwrap.json`. The launcher (`plugin/scripts/run.mjs`) only runs that copy, at that version, and never installs on its own; `run.mjs repair` reinstalls it by hand. Hook, MCP server and skill run in the project folder with the store pinned to `<project>/.intentry/store.json`. The hook always fails open and stays silent in projects that have not opted in (no `.intentry/` or `intentry.checks.json`), in the home folder, and where `intentry init --claude` already added the hook. The plugin has its own version (`<npm pin>-plugin.<n>`) so plugin-only fixes reach installed copies.
- `intentry doctor --live` recognises the enabled plugin instead of telling plugin users to run `intentry init --claude`.

### Fixed
- Plugin launcher: started through a symlinked folder (a symlinked `~/.claude`, or macOS temp folders under `/var`), `run.mjs` exited 0 without doing anything, so the hook added no rules, the MCP server never started and `/intentry:verify` printed nothing. It now compares real paths to tell that it is the entry point, as the CLI already did. Plugin version 0.8.0-plugin.2.

### Changed
- README: status says v0.8, and the GitHub Action example pins `Vivek492005/Intentry@v0.8.1` with the Node 24 versions of `actions/checkout`, `actions/setup-node` and `github/codeql-action/upload-sarif`.
- CI, Pages and release workflows use the Node 24 versions of GitHub's actions.

## 0.8.0 (2026-12-16)

### Added
- Team rules: `intentry team export <id...> | --all` shares accepted, project-scoped constraints and decisions through a committed `intentry.rules.jsonl`, and `intentry team sync` brings them into each person's ledger (linked as `source: team:<key>`). Nothing is shared unless picked; tasks, pending captures and docs never are, and text is redacted. Retiring is a tombstone, so it reaches every ledger. A team rule close to one you already have is skipped rather than added, so de-duplication cannot retire your rule's check. Command checks arrive unapproved. Retiring or changing a rule's check through sync is human-only, and `no-loosening` flags a change to the file that retires a checked rule or removes or changes its check. The file is JSON Lines with `merge=union` in `.gitattributes` (added by `team export`), so two people adding rules merge without a conflict; if both edit one rule, the newer version wins. No cryptographic signing: trust comes from review of the file. Design: docs/TEAM-RULES.md.

## 0.7.0 (2026-12-16)

### Added
- Syntax-tree checks (ast-grep for JS/TS/Python, the TypeScript compiler API for TS/JS exports). `no-loosening` now ignores comments as well as strings, so a commented-out assertion counts as removed and a skip marker in a comment is not flagged. `public-api` follows `export * from` and reports breaking signature changes (more required arguments, dropped parameters, changed parameter or return types); new optional parameters are not flagged, and names re-exported through `export *` are compared by name only (the defining file reports its own signature change). Loading the parsers adds about 1–1.5 s to `verify` on the first changed source file. Falls back to the regex readings when a parser cannot load or a file does not parse; `INTENTRY_NO_AST=1` forces the regex readings. Java stays on regex. New runtime dependencies: `@ast-grep/napi` (MIT), `@ast-grep/lang-python` (ISC), `typescript` (Apache-2.0, moved from devDependencies). npm may not run `@ast-grep/lang-python`'s install script; without it Python falls back to regex.
- `check add <id> --kind no-new-deps --lockfiles`: also flags packages that are new to `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock` (v1 and berry), `poetry.lock` or `Cargo.lock`, i.e. new transitive dependencies. Versions are ignored, so a bump is not a new package. Off by default because routine updates add transitive packages too.
- `intentry list --at <date|git ref>`: the rules exactly as they stood then, replayed from the append-only ledger (expiry included), e.g. which rules applied when a commit was made.
- `intentry stale [--days 90]`: rules not delivered in that many days (from this machine's session log), and rules whose path anchor matches no tracked file. It only reports; retiring stays a human decision.
- `intentry doctor` warns when a rules file is past an agent's documented limit: a `CLAUDE.md` over 200 lines or 40,000 characters, `AGENTS.md` files over 32 KiB combined (Codex stops adding files there), a Windsurf rule over 12,000 characters. `export` warns about the file it just wrote.
- `intentry init --claude --log-loads` (opt-in): an observe-only Claude Code `InstructionsLoaded` hook logs which rule files the agent loaded and why (`intentry log` shows them next to Intentry's own injections). Paths outside the project keep only the file name. The field names come from the hooks docs as summarised in Dec 2026; missing fields are skipped.
- `intentry import --learnings FILE`: rules another reviewer learned, from a CSV (a learning/text/content column, plus an optional path column, as in CodeRabbit's learnings export), a JSON list, or a Markdown list (e.g. Bugbot learned rules pasted into a file). They always arrive as **pending**, with secrets redacted and near-duplicates skipped; a human accepts them, and any check then starts warn-only with `--shadow`. The column names were not checked against a real CodeRabbit export.
- `intentry export --to claude-rules,cursor-rules,copilot-paths`: rules that name a path (in their text or their check) go into the agent's own path-scoped files, one per group of paths: `.claude/rules/intentry-*.md` with `paths:`, `.cursor/rules/intentry-*.mdc` with `globs:`, `.github/instructions/intentry-*.instructions.md` with `applyTo:`. The agent's native loader then brings a rule in when it touches a matching file. Re-running replaces only files that carry Intentry's marker. Rules without a path stay in `AGENTS.md` and the hook. The hook itself is unchanged.

### Fixed
- `check waive` and `check unwaive` work for checks that live only in `intentry.checks.json` (CI and pre-commit setups), which before gave `no item with id`. Their waivers go to a separate `intentry.waivers.json`, so the guarded checks file is not edited. `verify` reads that file from the base branch only: a waiver added in the same change does not apply and `verify` says so, so commit it first (or, in a pull request, it applies after merge). Granting stays human-only; `checks waivers` lists them. Found when this repo's own pre-commit had to be skipped with `--no-verify` for the AST dependencies.
- Path anchors in rule text skip home-folder and environment paths (`~/.codex/config.toml`, `$HOME/.npmrc`), which are not repository files. Affects `renames` and `stale`.

## 0.6.0 (2026-12-15)

### Added
From the December 2026 comparison (`research/comparison-2026-12.md`), the items that change nothing the agent sees, so the P0 study is not affected:
- `intentry export --to review,bugbot,copilot`: write the rules into `REVIEW.md` (Claude Code Review), `.cursor/BUGBOT.md` (Cursor Bugbot) and `.github/copilot-instructions.md`. The reviewer files say "flag any change that breaks one of these rules". `--to agents,claude` also works.
- `intentry check add <id> --kind protected-paths --preset reviewer-config`: protects the files other reviewers read their rules from (`REVIEW.md`, `.coderabbit.yaml`, `BUGBOT.md`, Copilot instructions, Greptile and PR-Agent config). Copilot code review reads its instructions from the PR branch, so without this a PR can change the rules that review it.
- `no-loosening` catches documented reward hacks: a pytest hook in `conftest.py` (such as `pytest_collection_modifyitems`), skip marks added in code (`item.add_marker(pytest.mark.skip)`, `self.skipTest`), assertions that cannot fail (`assert True`, `expect(true).toBe(true)`, `assertEqual(x, x)`), success exits from test code (`sys.exit(0)`), and runner settings that leave tests out (`--deselect`, `--ignore`, `testPathIgnorePatterns`, `passWithNoTests`, `collect_ignore`).
- `no-loosening` ignores patterns that appear only inside string literals in source files (test fixtures such as `"assert True\n"`), found when the pre-commit hook on Intentry's own repo blocked its own tests. An assertion turned into a string still counts as removed. Config files (JSON, TOML, YAML) keep their strings, since settings live there.
- `verify --sarif out.sarif` (SARIF 2.1.0 for code scanning) and `verify --annotations` (GitHub workflow commands, so failures show on the PR's files). The Action now does both and has `sarif` and `code` outputs.

### Fixed
- `import` (found by running Intentry on its own repo): a list item stays one rule across sentences; no split at "e.g."; `snake_case` and `INTENTRY_AGENT` keep their underscores; no markdown residue; backlog, roadmap and changelog sections and "AC:" lines are skipped; items under a rules or invariants heading count as constraints.

## 0.5.0 (2026-12-14)

### Added
- Experimental, like all checks: `no-new-deps` reads Maven `pom.xml`, Gradle `build.gradle` / `build.gradle.kts` and `Pipfile`.
- `public-api` covers Java: public types, and their public methods and fields.
- `intentry verify --markdown FILE` writes the result as a markdown table.
- GitHub Action: the table goes to the job summary on every run, and with `comment: "true"` to one pull request comment that later runs update.

## 0.4.1 (2026-12-13)

### Fixed
- `verify` crawled (minutes) in a repo with a large untracked folder such as an un-ignored `node_modules/`: it asked git for the base version of every untracked file, one process each. Untracked files now skip that, and `no-loosening` reads only source, CI, coverage and guard files.
- `no-new-deps`, `public-api` and `no-loosening` now ignore installed or generated code (`node_modules/`, `vendor/`, `dist/`, `build/`, `out/`, `target/`, virtualenvs, `.next/`, `coverage/`). Before, an untracked `node_modules/*/package.json` was reported as a new dependency (since 0.2.0).

## 0.4.0 (2026-12-13)

### Added
- **Per-rule A/B test** (experimental, opt-in, off by default): `intentry ab enable --share 0.1 --yes-withhold-rules` (human-only) makes the hook withhold each eligible rule (in force, has a check, not critical) in a random share of agent sessions, decided per session so a session is consistent, and logged even when nothing else is shown. `intentry critical <id>` marks rules that are never withheld (`--off` is human-only). `intentry ab report` applies an analysis fixed in advance: one outcome per session and rule, two-sided Fisher exact test, Holm correction across rules, alpha 0.05, no estimate below 20 sessions per arm. `ab disable` stops it; anyone may. Only hook delivery is randomized.
- **Effect-aware rule budget**: once the A/B test has verdicts, rules shown to help rank higher in what the hook delivers and rules with no measured benefit rank lower, and the report lists them for review.
- **Delivery-to-check receipt** (experimental): `intentry receipt [--base origin/main] [--since T] [--json]` prints a markdown table for a PR: for each rule relevant to the change (delivered in the branch's agent sessions, has a check, names a changed path, or matches the commit messages), was it delivered to the agent, was it checked, and did it pass. Relevant rules that were neither delivered nor checked are marked as gaps. Without a session log (e.g. in CI) delivery is reported as unknown. Command checks run only with `--commands`.
- **Outcome log**: each recorded `verify` writes one line per rule to the local session log: pass or violation, the files, and the agent session it is attributed to (`INTENTRY_AGENT` if set, else the latest hook session within 4 hours, and the line says which). The hook now logs the agent's session id. Prompts are still never stored.
- **Per-agent compliance report** (experimental): `intentry report agents [--days 90] [--json]` shows rule x agent compliance on your own verify runs, flags small numbers, and always says it shows association, not which agent is better.
- **Pre-task risk briefing** (experimental): when a prompt names files or folders (or an error's stack frames do), the hook adds a line for rules broken there in the last 30 days, e.g. `Risk: "Never edit migrations" was broken 2 time(s) in the last 30 days in db/migrations/`.
- **`no-loosening` check** (experimental): flags changes that weaken the guards themselves: fewer test assertions in total (moving tests between files is fine), added `skip`/`only`/`xit`/`@Disabled`, added lint, type or coverage suppressions, CI steps allowed to fail or never run, deleted workflows, lowered or removed coverage thresholds, and edits to guard configuration (`intentry.checks.json`, `.husky/`, `.claude/settings.json`, CODEOWNERS). Deterministic text rules, no model. Suggested for rules like "don't skip tests". Known limit: a weaker matcher (`toBe` -> `toBeTruthy`) is not detected.
- **Check rollout: backtest, shadow, promote** (experimental). `intentry checks backtest [--commits 50] [--id X]` replays checks over recent commits and lists each would-be hit. `intentry check shadow <id> [--min-precision 0.9]` (or `check add ... --shadow`) makes a check warn instead of fail, with a precision bar fixed at that moment. Hits from the backtest and from `verify` are labelled by a human (`check label <id> <hit> real|false`); `check promote <id>` makes the check block again only when every hit is labelled and precision clears the bar (`--force` only when there is no evidence, and recorded as forced). `intentry checks rollout [--json]` shows the state. Shadow mode travels in `intentry.checks.json`, so CI warns too. `shadow`, `label` and `promote` refuse to run in an agent session. Once hits exist, re-entering shadow can only raise the bar. Command checks are never replayed.
- **Rules that follow renames** (experimental). `intentry renames [--commits 500] [--json]` reads file renames from git history, infers folder moves (`migrations/` → `db/migrations/`), and for every rule whose paths (in its text, its check or its waivers) now match nothing, proposes the same rule with the new paths. Folders split across two places are not followed. It also lists path anchors that point at nothing with no rename to explain them. `intentry renames apply <id...>|--all` makes the change; it is human-only and recorded in the ledger. The self-test's "matches no tracked file" note now points here.
- **Expiring, scoped waivers** (experimental). `intentry check waive <id> --until YYYY-MM-DD --reason "..." (--paths tools/ | --all-files)` grants a human-only exception to one check, kept in the ledger with its reason. At most 90 days; a reason is required. While it holds, `verify` hides the waived paths from the check (or skips an `--all-files` waiver) and says so; in the last week it warns that the waiver is ending; after it ends the check applies again and `verify` says the waiver expired, for 30 days. `check unwaive <id> <waiver>` ends one early and anyone may do it, since it only tightens. `intentry checks waivers [--all] [--json]` lists them. Active and recently expired waivers travel in `intentry.checks.json`, so CI honours them; malformed or over-long hand-edited waivers are ignored and reported. Replacing or removing a check drops its waivers.
- An agent session can no longer weaken a check: `check rm`, `retire` on a rule that has a check, and `check add` replacing an existing check all refuse when `INTENTRY_AGENT` is set. Adding a check to a rule that has none still works.
- `verify` reports shadow-mode violations as `WARN` (exit code unchanged); the VS Code panel shows them as non-blocking warnings. `intentry history` now shows rollout changes.

## 0.3.0 (2026-12-13)

### Added
- **Check self-test** (experimental): `intentry checks selftest` builds small diffs from each check's own settings, some that break the rule and some near misses that do not, runs the real check on them, and reports misses and false alarms. Documented limitations (`export *`, `module.exports = {...}`, setup.py, Gemfile) are always listed and fail only with `--strict`. Protected paths that match no tracked file get a note. Command checks are never run. `--json`, `--verbose`; exit 1 on a surprise.

### Fixed
- A protected path written with a leading slash (`/legacy`, as in .gitignore) matched nothing, so its check silently passed every change. It now means the folder at the repo root. Found by the new self-test.

## 0.2.0 (2026-12-12)

Everything marked **experimental** ships before the P0 study's GO gate (see `research/p0-study/`). Expect changes.

### Added
- **Append-only ledger** (`store.ledger.jsonl`): every add/update/evict/feedback is an event with an actor and a time. `store.json` is now a snapshot. Concurrent writers (hook + MCP + CLI) no longer drop each other's items. `intentry history <id>`.
- **Conflict detection** on `remember`: flags contradicting choices (Redux vs Zustand) and opposite polarity ("use X" vs "do not use X"). A negated rule no longer silently replaces its positive twin.
- **Hinglish patterns** for constraints, decisions and failures; shared by rescue, import and capture.
- **Pending and task-scoped items**: `remember --task --ttl 4h`; captured items wait in `intentry pending` until `accept`/`reject`.
- **Import** rules from AGENTS.md, CLAUDE.md, .cursorrules and others (`intentry import`, `--llm` for grounded LLM extraction).
- **Capture** (experimental) from git commits, chat exports or text files into the pending queue. Nothing becomes active without confirmation.
- **Executable checks** (experimental): `no-new-deps`, `protected-paths`, `public-api`, and human-approved `command` checks. `intentry check suggest|add|rm`.
- **`intentry verify`** (experimental) against the working tree, `--staged` or `--base <ref>`; `--json`; `init --pre-commit`; `checks export` writes `intentry.checks.json` for CI.
- **Learning from outcomes** (experimental): strategy priors from `feedback --strategy`; rules that keep failing verify get flagged louder.
- **Embeddings** (optional, experimental) via any OpenAI-compatible `/embeddings` endpoint (`INTENTRY_EMBED_MODEL`), blended with lexical scoring; cached locally.
- **Repo map**: `intentry map` and `brief --map` list files and exported symbols within a token budget.
- **Session log**: what the hook/MCP injected and when (prompt hash and length only, never prompt text). `intentry log`; `INTENTRY_LOG=0` disables it.
- **`intentry doctor --live`**: runs the configured hook and MCP server for real and reports what is broken.
- **More agents**: `init --vscode` (`.vscode/mcp.json`), `init --codex` (prints config to paste); each agent's entry sets `INTENTRY_AGENT` so the ledger records who wrote what.
- MCP tools `intentry_list`, `intentry_verify`, `intentry_repo_map`.
- `intentry --version`.

### Changed
- MCP server version now comes from `package.json`.

### Fixed
- `check add` on a rule that already has a check now says it replaced it, instead of doing so silently.

## 0.1.1
- Renamed from CONTEXA to Intentry. Windows test fixes; brief keeps the traceback; `error --file` reports the wrong flag.

## 0.1.0
- First version: brief/rescue/error/search/export, MCP server, Claude Code hook, CLI.
