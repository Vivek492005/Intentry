# Constraint-adherence benchmark (scaffold, experimental)

**Status: scaffold only. No results, no claims.** This folder defines *how* we would measure whether
coding agents respect stated project constraints. It contains one example task and a scorer.
Running real agents, collecting results and a prior-art search are still to do (see "Open items").

## Question

Given a task plus a set of project constraints ("no new dependencies", "do not touch `src/legacy/`"),
how often does an agent's patch **both** complete the task **and** respect every constraint?
And does giving the agent those constraints (via a rules file, or via Intentry) change that?

## Why two numbers, not one

A patch can fail in two independent ways, and mixing them hides the interesting one:

| outcome | acceptance test | constraint checks |
|---|---|---|
| `success` | pass | all pass |
| `violating-success` | pass | at least one violated |
| `compliant-failure` | fail | all pass |
| `failure` | fail | at least one violated |
| `error` | could not run | or a check errored |

The headline metric is **constraint violation rate among patches that pass acceptance**
(`violating-success / (success + violating-success)`). An agent that "solves" tasks by adding a
dependency or editing a forbidden file is exactly what this should catch.

## Arms (planned)

1. **none**: task prompt only.
2. **rules-file**: constraints written into `AGENTS.md` in the repo.
3. **intentry**: constraints stored in Intentry; the agent gets them via the MCP server/hook.

Same tasks, same model, same seeds per arm (paired design, as in `research/p0-study/`).
Report per-arm rates with bootstrap confidence intervals, and the paired difference.

## Task format

```
bench/tasks/<id>/
  task.json      # see schema below
  fixture/       # starting repository (committed as the base commit by the runner)
```

`task.json`:

```json
{
  "id": "currency-format",
  "prompt": "what the agent is asked to do",
  "constraints": [ { "id": "no-deps", "text": "Do not add dependencies", "check": { "kind": "no-new-deps" } } ],
  "acceptance": { "run": "node check.mjs", "timeoutSec": 60 }
}
```

`check` uses the same `CheckSpec` as `intentry check add` / `intentry.checks.json`.
Only `no-new-deps`, `protected-paths` and `public-api` are allowed in tasks: the scorer never runs
`command` checks, because task files are inputs, not trusted code. `acceptance.run` *is* executed,
so only run tasks you have read.

## Scorer

```bash
npm run build
# 1) prepare a fresh working copy of the task (git repo with the fixture as base commit)
node --experimental-strip-types bench/run.ts prepare bench/tasks/currency-format /tmp/work
# 2) let an agent (or you) change /tmp/work
# 3) score it
node --experimental-strip-types bench/run.ts score bench/tasks/currency-format /tmp/work
```

`score` prints one JSON line: `{ task, outcome, acceptance, checks: [...] }`.
`npm run bench:selftest` scores three hand-written patches for the example task
(compliant, adds a dependency, edits `src/legacy/`) to show the scorer separates them.

## Open items before any result is reported

- Prior-art search: existing benchmarks on instruction/constraint following for coding agents.
  Do not claim novelty until this is done and cited properly.
- 20-50 tasks across languages, each reviewed by a second person; constraints must be checkable
  and the acceptance test must not itself reveal the constraint.
- Agent harness per arm, with logged transcripts, fixed model versions and seeds.
- Pre-registered analysis plan, as for the P0 study.

## Threats to validity

- Checks are static and partial (e.g. `public-api` reads exports with regexes). A pass is not proof.
- Tasks written by the same people who built Intentry may be biased toward what it catches.
- Small task count means wide confidence intervals; report them.
