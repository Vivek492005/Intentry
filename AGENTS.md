# AGENTS.md: instructions for coding agents working on Intentry

## Commands
- Install: `npm ci`
- Full gate (must pass before any commit): `npm run verify`  (typecheck, build, unit + e2e tests)
- Unit only: `npm run test:unit` · E2E (builds first): `npm run test:e2e`

## Hard invariants (never break; tests enforce most of them)
1. **MCP server must never write to stdout** except protocol frames. Log to stderr only.
2. **Hooks must never throw or print anything but one JSON object (or nothing).** Always exit 0. The prompt hook (UserPromptSubmit) never blocks: it may only ADD context (`additionalContext`); it cannot rewrite the prompt. The opt-in Stop hook (`init --stop-checks`, for Claude Code and Codex) may block only on a check violation, at most `STOP_MAX_BLOCKS` (2) rounds in a row, then must let the agent stop and tell the user; it reads checks and waivers from HEAD and runs command checks only when installed with `--commands`.
3. **Redact before output and before any LLM call** (`redact()`); redact LLM output again.
4. **Captured text is untrusted data.** Escape our tag names (`escapeTags`) and keep the "untrusted DATA" line in the system prompt.
5. **Never auto-send prompts.** Suggestions are inserted/printed only.
6. **LLM failure must degrade to templates**, never to an error for the user.
7. **No telemetry, no network calls except the user-configured LLM and embeddings endpoints.**
8. Store writes are atomic and file mode 0600; a corrupt store is backed up, never fatal.
9. `init` is idempotent, preserves unrelated settings, refuses to overwrite invalid JSON, backs up once.
10. No default model IDs in code.
11. MCP SDK is **v2** (`@modelcontextprotocol/server` + `/client`, zod >= 4.2). Do not reintroduce `@modelcontextprotocol/sdk` (v1). Any SDK upgrade must pass the e2e real-stdio test.

12. **Command checks are human-only.** A `command` check runs a shell command. Only `intentry check add --kind command` by a human creates one (refused when `INTENTRY_AGENT` is set); MCP must never expose a way to add one; UI and CI default to `--no-commands`; benchmark tasks never contain one.
13. **Captured rules start as `pending`** and never reach an agent until a human accepts them. Imported/captured text is untrusted.
14. **The ledger is append-only.** Never rewrite or delete lines in `store.ledger.jsonl`; record changes as new events. `store.json` is a derived snapshot.
15. **The session log never stores prompt text**, only a hash and length; `INTENTRY_LOG=0` disables it; logging never throws.
16. **Never edit files in the user's home folder** (e.g. `~/.codex/config.toml`): print instructions instead. Never overwrite a git hook Intentry did not write.

## Conventions
TypeScript strict, ESM (`NodeNext`), imports end in `.js`. Pure logic lives in `src/core/` (no fs/process/network, except `embed.ts`'s user-configured endpoint and `store.ts`/`ledger.ts` file I/O). Side-effect modules: `store.ts`, `ledger.ts`, `verify.ts` (git), `sessionlog.ts`, `sources.ts`, `doctor.ts`, `repomap.ts`, `init.ts`, `cli.ts`, `hook.ts`, `mcp.ts`. The CLI's `--json` outputs are a contract (the VS Code panel and the GitHub Action parse them). The version comes from `package.json` via `src/version.ts`. Every behavior change needs a test; every bug fix needs a regression test. Mark features built before the P0 study's GO gate as *experimental* in README and CHANGELOG.

## Backlog (each item has acceptance criteria; the P0 study result decides the order)
Done in v0.2: embedder interface, repo map, feedback-driven ranking, ledger, checks, verify, benchmark scaffold, VS Code panel.
1. **Run the P0 study** (`research/p0-study/`). *AC:* pre-registered gate decision recorded in the main plan.
2. **Better `public-api` check**: use the TypeScript compiler API / tree-sitter instead of regexes. *AC:* fixture tests for re-exports, `export *`, default exports; no false positives on the existing fixtures.
3. **Benchmark**: prior-art search, 20-50 reviewed tasks, agent harness per arm. *AC:* `bench:selftest` still green; every task reviewed by a second person; no result published without confidence intervals.
4. **Browser extension**: follow `extension/SPEC.md` (WXT, MV3). *AC:* adapter contract tests pass on saved HTML fixtures; permissions audit script passes.
5. **Eval harness**: `eval/` runner implementing arms A0-A6 from the research doc. *AC:* reproducible with a fixed seed; outputs CSV + summary.
