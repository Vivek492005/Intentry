# Intentry

**What you asked your AI to do, and (soon) proof that it did.**

[![ci](https://github.com/Vivek492005/Intentry/actions/workflows/ci.yml/badge.svg)](https://github.com/Vivek492005/Intentry/actions/workflows/ci.yml)
![status](https://img.shields.io/badge/status-early%20research%20prototype-orange)
![license](https://img.shields.io/badge/license-MIT-blue)

Intentry keeps a local record of your project's **constraints, decisions and errors**, and hands the right slice of it to whichever AI coding agent you use (Claude Code, Cursor, or any MCP client). It runs fully offline, redacts secrets before anything leaves your machine, and never sends a prompt on your behalf.

> **Status: v0.1, early research prototype.** The brief compiler below works and is tested. The verifier described under [Roadmap](#roadmap) is planned, not built. Whether Intentry beats simply writing rules in `CLAUDE.md` is an open question this project is set up to measure.

---

## Why

AI agents produce output that is "almost right" because they lack context: the rule you stated three sessions ago, the decision your team already made, the full error. Research on multi-turn conversations shows models degrade when requirements arrive piecemeal, and that dumping more context is not the fix: picking the *right* context is.

Intentry's bet: as agents become more autonomous, the durable problem is not prompt wording but **intent** (what you want, what must never happen) and **verification** (did the agent respect it?).

## What works today (v0.1)

| Feature | What it does |
|---|---|
| **Project memory** | `intentry remember` stores constraints, decisions and docs locally (`.intentry/store.json`, file mode 0600, gitignored). Near-duplicates supersede older entries. |
| **Claude Code hook** | On every prompt, adds the relevant constraints, decisions and any detected error as context. Never blocks, never rewrites your prompt. |
| **MCP server** | 6 tools (`intentry_brief`, `intentry_remember`, `intentry_context_search`, `intentry_error_analyze`, `intentry_rescue`, `intentry_export_agents_md`) for any MCP client. |
| **Error-aware briefs** | Parses errors from Python, Node/JS, TypeScript, Java, Rust, Go, C/C++, npm, pip and SQL, then writes three briefs: *direct fix*, *diagnose first*, *test first*. |
| **Rescue brief** | Condenses a derailed chat into goal, decisions, constraints, failed attempts and open question, so you can restart cleanly. |
| **AGENTS.md / CLAUDE.md export** | Writes a managed block; your own content is never touched. |
| **Secret redaction** | API keys, tokens, JWTs, private keys, URL credentials, `.env`-style assignments, high-entropy strings. Defense in depth, not a guarantee. |
| **Optional LLM** | OpenAI-compatible (incl. Ollama, LM Studio), or Anthropic. Output is checked for intent drift and ungrounded claims, with template fallback. |

## Quick start

Not on npm yet. Install from source (Node 22 or newer):

```bash
git clone https://github.com/Vivek492005/Intentry.git
cd Intentry
npm ci
npm run verify          # typecheck + build + tests
node dist/cli.js doctor # self-check
```

Connect it to a project:

```bash
cd /path/to/your/project
node /path/to/Intentry/dist/cli.js init --claude --cursor
```

This writes `.mcp.json`, the Claude Code hook in `.claude/settings.json`, `.cursor/mcp.json`, and a `.gitignore` entry. It is idempotent, backs up once, and refuses to touch invalid JSON. Restart your agent; in Claude Code, `/mcp` should list `intentry`.

## Usage

```bash
intentry remember --type constraint "Do not add new dependencies"
intentry remember --type decision   "We use Postgres"
intentry brief  --draft "it crashes on the profile page" --error-file err.txt
intentry error  --error-file err.txt          # structured error as JSON
intentry rescue --chat-file chat.json         # [{"role":"user","text":"..."}, ...]
intentry search "database"
intentry export --file AGENTS.md
```

(`intentry` = `node dist/cli.js` until the package is published.)

### Optional LLM

```bash
export INTENTRY_PROVIDER=ollama INTENTRY_MODEL=<your-local-model>
# or INTENTRY_PROVIDER=openai|anthropic INTENTRY_MODEL=<id> INTENTRY_API_KEY=...
```

There is deliberately **no default model**: model IDs go stale. Without a provider, everything runs on deterministic templates.

## Privacy and security

- No telemetry. The only network call is to an LLM endpoint you configure.
- Captured text is treated as untrusted data (prompt-injection hardening).
- Redaction misses new secret formats and natural-language secrets ("my password is ..."). Use scoped, revocable keys.

See [docs/SECURITY.md](docs/SECURITY.md).

## Roadmap

The direction is **Intent Ledger + Verifier**. Each step is gated on evidence, not on enthusiasm.

1. **Study (next).** Compare three setups on 20 to 30 real bugs: raw error paste, `CLAUDE.md` plus existing CI checks, and Intentry. Measure turns-to-fix and constraint violations. Also count how many real-world constraints can be checked automatically. Protocol, templates and analysis: [research/p0-study](research/p0-study/).
2. **Ledger.** Replace the JSON store with an append-only SQLite log: provenance, scope, supersession, conflict detection.
3. **Executable checks.** Turn constraints into checks: no new dependencies, untouched paths, tests pass, stable public API, plus human-approved generated tests.
4. **Verifier.** Run checks after an agent session or on pre-commit and report which constraints were met or violated.
5. **Constraint-adherence benchmark** for coding agents (after a prior-art search).

Later: confirm-first automatic capture, hybrid retrieval with a code graph, a shared ledger across agents.

## Development

```bash
npm ci
npm run verify      # required before every commit
npm run test:unit
npm run test:e2e    # builds first
```

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Testing: [docs/TESTING.md](docs/TESTING.md) · Rules for coding agents working on this repo: [AGENTS.md](AGENTS.md)

## License

[MIT](LICENSE)
