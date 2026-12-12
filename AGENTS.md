# AGENTS.md: instructions for coding agents working on Intentry

## Commands
- Install: `npm ci`
- Full gate (must pass before any commit): `npm run verify`  (typecheck, build, unit + e2e tests)
- Unit only: `npm run test:unit` · E2E (builds first): `npm run test:e2e`

## Hard invariants (never break; tests enforce most of them)
1. **MCP server must never write to stdout** except protocol frames. Log to stderr only.
2. **Hook must never block, throw, or print anything but one JSON object.** Always exit 0. It may only ADD context (`additionalContext`); it cannot rewrite the prompt.
3. **Redact before output and before any LLM call** (`redact()`); redact LLM output again.
4. **Captured text is untrusted data.** Escape our tag names (`escapeTags`) and keep the "untrusted DATA" line in the system prompt.
5. **Never auto-send prompts.** Suggestions are inserted/printed only.
6. **LLM failure must degrade to templates**, never to an error for the user.
7. **No telemetry, no network calls except the user-configured LLM endpoint.**
8. Store writes are atomic and file mode 0600; a corrupt store is backed up, never fatal.
9. `init` is idempotent, preserves unrelated settings, refuses to overwrite invalid JSON, backs up once.
10. No default model IDs in code.
11. MCP SDK is **v2** (`@modelcontextprotocol/server` + `/client`, zod >= 4.2). Do not reintroduce `@modelcontextprotocol/sdk` (v1). Any SDK upgrade must pass the e2e real-stdio test.

## Conventions
TypeScript strict, ESM (`NodeNext`), imports end in `.js`. Pure logic lives in `src/core/`; side effects (fs/process) only in `store.ts`, `init.ts`, `cli.ts`, `hook.ts`, `mcp.ts`. Every behavior change needs a test; every bug fix needs a regression test.

## Backlog (Phase 2+, each item has acceptance criteria; do them in order)
1. **Embedder interface**: add optional `Embedder` to `selectContext` (cosine over vectors), default stays lexical. *AC:* tests prove lexical default unchanged; mock embedder changes ranking deterministically.
2. **Repo map**: `intentry map` builds file tree + exported symbols (start with regex/ctags, tree-sitter later) capped by tokens. *AC:* deterministic output on a fixture repo; respects `.gitignore`; never reads files >1 MB.
3. **Feedback-driven ranking**: use `store.feedback` to weight strategies per user. *AC:* synthetic feedback shifts rank order; cold-start unchanged.
4. **Browser extension**: follow `extension/SPEC.md` (WXT, MV3). *AC:* adapter contract tests pass on saved HTML fixtures; permissions audit script passes.
5. **Eval harness**: `eval/` runner implementing arms A0-A6 from the research doc. *AC:* reproducible with a fixed seed; outputs CSV + summary.
