# Testing strategy
- **Unit** (`test/unit`): pure logic: redaction corpus, error parsers, gate, selection properties (budget, determinism, dedupe, relevance gate), compiler (template + mocked LLM + failure modes), store/export/init/hook.
- **E2E** (`test/e2e`): spawns the *built* binaries: hook via symlink (like npm bin), MCP server over real stdio using the official MCP client, CLI commands and exit codes.
- **Pack smoke** (CI): `npm pack` -> install tarball in a clean dir -> `intentry doctor`.
- Add a regression test for every bug. Never weaken a test to make it pass.
