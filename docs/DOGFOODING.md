# Dogfooding: Intentry on its own repository

Since 2026-12-14 this repository is developed with Intentry turned on, so every Claude Code session
that works on it is briefed and checked by the tool it is building. This is **not** the P0 study:
one repository, one agent family, and the people running it built the tool. It finds bugs and rough
edges; it cannot show that Intentry beats a rules file.

## What is set up

| Piece | Where | In git? |
|---|---|---|
| Rules (17 constraints from `AGENTS.md`'s hard invariants) | `.intentry/` ledger | no (local) |
| Prompt hook + MCP server for Claude Code, from this repo's `dist/` | `.claude/settings.json`, `.mcp.json` | no (machine-specific paths) |
| Pre-commit hook: `verify --staged` | `.git/hooks/pre-commit` | no |
| Checks for pull requests: no weakened tests or CI, no new dependencies | `intentry.checks.json` | yes |
| PR workflow with the released action and one comment per PR | `.github/workflows/intentry.yml` | yes |

Re-create the local part on another machine: `npm run build && node dist/cli.js init --claude --pre-commit && node dist/cli.js import`.

## Getting results

```powershell
node dist/cli.js report agents        # rule compliance by agent, from this repo's own verify runs
node dist/cli.js receipt --base origin/main   # per relevant rule: delivered, checked, passed
node dist/cli.js ab report            # only after A/B is on (below)
```

**A/B test (human only).** To learn whether delivering a rule changes anything here, a human may turn
on the per-rule A/B test, which withholds each rule from about 10% of sessions:
`node dist/cli.js ab enable --share 0.1 --yes-withhold-rules`. Its analysis is fixed in code before
any data. Agents must not run this command: loosening is human-only.

## Findings

| Date | Finding | Status |
|---|---|---|
| 2026-12-14 | `import` cut rules at "e.g.", dropped underscores (`INTENTRY_AGENT` became `INTENTRYAGENT`), left markdown residue, split one rule into fragments that lost their subject ("It may only ADD context"), imported backlog acceptance criteria as rules, and missed rules without "must/never" under a rules heading. | Fixed: list items stay whole, abbreviations and snake_case kept, plan sections skipped, items under a rules heading are constraints. Regression tests in `test/unit/import-markdown.test.ts`. |
| 2026-12-14 | Retired items block re-import of near-identical text. Right for a rule a human rejected; after a buggy import the rules had to be re-added with `remember`. | By design; noted. |
| 2026-12-14 | With 17 constraints, the hook sends **all** of them on every prompt: constraints are pinned and fit the 500-token budget, ranked by relevance. The pitch "only the rules that matter" holds only once the ledger outgrows the budget. | Open. Not changed now: the P0 study is pinned to this behaviour. Site copy corrected. |
