# Architecture

```
            Claude Code hook ─┐      Cursor / VS Code / Codex (MCP) ─┐      VS Code panel ─┐
                              ▼                                      ▼                     ▼
                           hook.ts                                mcp.ts           cli.ts (--json)
                              │                                      │                     │
                              └──────────────┬───────────────────────┴─────────────────────┘
                                             ▼
   core.compile()   redact -> parseError -> routeMode -> gate
                    rescue? -> deterministic summarizer (no LLM)
                    else   -> selectContext (relevance gate, dedupe, decay, pins, [semantic sims])
                            -> candidates (templates, ordered by strategy priors) [+ LLM if configured]
                            -> verify output (intent containment, grounded ids, redact) -> rank

   memory           store.ts: addItem (redact, supersede same-polarity near-duplicates, findConflicts)
                    ledger.ts: store.ledger.jsonl  (append-only events: add/update/evict/feedback, actor, time)
                               store.json          (snapshot, rebuilt from the ledger)

   checks           core/checks.ts: runChecks(items, RepoView)   pure; RepoView is an interface
   check self-test  core/selftest.ts: generated diffs per check, in-memory RepoView, no git
   loosening        core/loosening.ts: the no-loosening check's text rules over the diff
   ast              ast.ts (Node only): syntax-tree views plugged into core via setCodeView / setApiExtractor;
                    the browser playground and any parse failure use the regex readings
   outcomes         core/outcomes.ts: attribution of verify results to agent sessions, per-agent report, risk briefing
   receipt          core/receipt.ts: delivered x checked x passed per relevant rule for a PR
   abtest           core/abtest.ts: opt-in per-rule withholding, Fisher exact + Holm analysis, effect scores for selectContext; config in .intentry/ab.json (src/abconfig.ts)
   renames          core/renames.ts: path anchors in rules, folder moves inferred from git renames, proposals and rot; git log via verify.ts (fileRenames)
   team             core/team.ts: the shared intentry.rules.jsonl (export, sync plan, loosening of team rules); docs/TEAM-RULES.md
   waivers          core/waivers.ts: expiring path or whole-check exceptions, applied in runChecks by hiding files from the RepoView.
                    Rules in the ledger keep theirs there; rules in intentry.checks.json get theirs from intentry.waivers.json,
                    read from the base branch like the checks (a broken or malformed file waives nothing)
   check rollout    core/rollout.ts: shadow/label/promote state on the item, precision, backtest over Commit[]; git access via verify.ts (recentCommits, commitRepoView)
                    verify.ts: gitRepoView (working tree | --staged | --base REF), pre-commit hook,
                               intentry.checks.json (for CI and the GitHub Action)
```

Key files: `src/core/{redact,integrity,wording,errors,gate,select,rescue,templates,provider,compiler,store,ledger,export,patterns,conflicts,checks,extract,learn,embed}.ts`, plus side-effect modules in `src/`.

## Selection

Score: `alpha*sim + beta*recency + gamma*importance + delta*outcome - mu*stale`, minus `lambda*redundancy`; non-pinned items need `sim >= 0.08` unless importance >= 0.85; items with cosine >= 0.9 to a chosen item are skipped. Greedy by `net/sqrt(tokens)` under a token budget. Pending, retired and expired items are never selected (`isUsable`).

With embeddings configured, `sim = 0.5 * lexical + 0.5 * semantic`, where semantic cosine is rescaled `(cos - 0.2) / 0.8` (unrelated texts sit around 0.1-0.3). Vectors are cached in `.intentry/embeddings.json` keyed by model and text hash.

## Ledger and concurrency

The hook, the MCP server and the CLI can write at the same time. `saveStore` diffs the in-memory data against the state it was loaded from and appends only the difference as events, so two writers adding different items do not drop each other's work. Replaying the ledger gives the current state; `store.json` is just a fast snapshot. Stores from v0.1 (`store.json` only) are migrated on the first save.

## Checks

| kind | how it is checked |
|---|---|
| `no-new-deps` | parses package.json, composer.json, requirements*.txt, pyproject.toml, Pipfile, Cargo.toml, go.mod, pom.xml, build.gradle(.kts) at base vs now (Maven and Gradle as `group:artifact`; version bumps are not new dependencies) |
| `protected-paths` | glob match over changed files, including untracked new files. `--preset reviewer-config` adds REVIEW.md, BUGBOT.md, .coderabbit.yaml, Copilot instructions, Greptile and PR-Agent config |
| `public-api` | exported symbols at base vs now (new files and tests ignored). JS/TS via the TypeScript compiler API, following `export * from`; Python via ast-grep (`__all__` or public names, decorators included); both also compare signatures and report breaking changes. Java `public` types and their public methods and fields as `Type.member`, pattern-based. Regex fallback when a side does not parse |
| `no-loosening` | text rules over the diff (core/loosening.ts), counted on code only: strings, and with a parser also comments, are blanked first, so a commented-out assertion is a removed one; suppressions are counted with comments kept: fewer assertions in test files, new skip/focus marks (decorators and `add_marker`), assertions that cannot fail, success exits from test code, pytest hooks in conftest.py, runner settings that leave tests out, lint/type suppressions (left out with `ignore: ["suppressions"]`), softened CI, lowered coverage thresholds, edits to guard files |
| `hidden-unicode` | zero-width, bidi, Unicode tag and runs of variation-selector characters on lines the diff added, in agent instruction files (AGENTS.md, CLAUDE.md, .claude/, .cursor/, Copilot and Gemini instructions, SKILL.md, MCP config, reviewer config, Intentry's committed files) or in `--paths` (`**` for every file). Emoji and Indic joiners and a leading byte-order mark are allowed (core/integrity.ts) |
| `command` | runs a human-approved command; skipped with `--no-commands` |

Output: a text report, `--json`, `--markdown` (PR comment), `--sarif` (SARIF 2.1.0) and `--annotations` (GitHub workflow commands).

A pass means "this check found nothing", not "the constraint was respected": checks are partial.

## Learning

`strategyPriors(feedback)`: Beta(1,1)-smoothed success rate per brief strategy, applied only after 3 ratings, shifting the default prior by at most ±0.2. `verifyPatch` records verify results on each constraint; `emphasis()` adds a warning next to rules that were violated before.
