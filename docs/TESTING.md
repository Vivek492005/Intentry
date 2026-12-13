# Testing strategy
- **Unit** (`test/unit`): pure logic: redaction corpus, error parsers, gate, selection properties (budget, determinism, dedupe, relevance gate), compiler (template + mocked LLM + failure modes), store/ledger/conflicts/patterns, checks against an in-memory `RepoView` and real git repos, extraction (incl. grounded LLM extraction with a fake provider), learning, embeddings (fake embedder, stubbed `fetch`; no network), repo map, session log, init for every agent, `doctor --live`, the VS Code panel's pure model, and the P0 study analysis.
- **E2E** (`test/e2e`): spawns the *built* binaries: hook via symlink (like npm bin), MCP server over real stdio using the official MCP client (exact tool list), CLI commands and exit codes.
- **Pack smoke** (CI): `npm pack` -> install tarball in a clean dir -> `intentry doctor`, `intentry --version`.
- **Check self-test**: `intentry checks selftest` runs every check on generated violating and near-miss diffs; `test/unit/selftest.test.ts` also plants a blind and a trigger-happy checker to prove the self-test notices both.
- **Check rollout**: `test/unit/rollout.test.ts` covers labelling and promotion rules, the rise-only bar, shadow warnings in verify, the checks file and VS Code, a backtest over a real temporary git history (including a near-miss folder), and the agent refusals.
- **Benchmark scorer** (CI): `npm run bench:selftest` scores six hand-made patches and checks each lands in the right outcome.
- **VS Code extension** (CI): typecheck against `@types/vscode`. Not run inside VS Code in CI.
- CI runs on Linux, Windows and macOS, Node 22 and 24.
- Add a regression test for every bug. Never weaken a test to make it pass.
