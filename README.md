# Intentry

**What you asked your AI to do, and a check that it did.**

**Website:** https://vivek492005.github.io/Intentry/

[![ci](https://github.com/Vivek492005/Intentry/actions/workflows/ci.yml/badge.svg)](https://github.com/Vivek492005/Intentry/actions/workflows/ci.yml)
![status](https://img.shields.io/badge/status-early%20research%20prototype-orange)
[![npm](https://img.shields.io/npm/v/intentry)](https://www.npmjs.com/package/intentry)
![license](https://img.shields.io/badge/license-MIT-blue)

[![Watch the 27-second Intentry film](https://vivek492005.github.io/Intentry/assets/launch-film-poster.jpg)](https://vivek492005.github.io/Intentry/assets/intentry-launch-film.mp4)

*Click the image to watch the 27-second film (1080p, 60 fps, with sound). Every frame is drawn in code ([how it is made](film/README.md)), and the check lines in it are a shortened form of Intentry's real output. Music: "Cat Walk" by Arulo, from [Mixkit](https://mixkit.co/).*

<a href="https://vivek492005.github.io/Intentry/assets/intentry-teaser.mp4"><img src="https://vivek492005.github.io/Intentry/assets/teaser-poster.jpg" width="560" alt="Watch the 15-second Intentry teaser"></a>

*Short on time? The 15-second teaser (1080p, 60 fps, with sound), also drawn in code ([how it is made](teaser/README.md)). Music: "Infected Mushroom Vibes" by Alejandro Magaña (A. M.), from [Mixkit](https://mixkit.co/).*

Intentry keeps a local record of your project's **constraints, decisions and errors**, hands the right slice of it to whichever AI coding agent you use (Claude Code, Cursor, VS Code, Codex, or any MCP client), and can **check a diff against those constraints** before you commit. It runs fully offline, redacts secrets before anything leaves your machine, and never sends a prompt on your behalf.

> **Status: v0.9, early research prototype.** The v0.1 brief compiler is tested and stable. Everything marked *experimental* was built before the [P0 study](research/p0-study/) that decides whether the Intent Ledger + Verifier direction is worth it. The study has not run yet and tests v0.2.0, so features added after that are not part of what it measures. Whether Intentry beats simply writing rules in `CLAUDE.md` is still an open question this project is set up to measure.

---

## Why

AI agents produce output that is "almost right" because they lack context: the rule you stated three sessions ago, the decision your team already made, the full error. Research on multi-turn conversations shows models degrade when requirements arrive piecemeal, and that dumping more context is not the fix: picking the *right* context is.

Intentry's bet: as agents become more autonomous, the durable problem is not prompt wording but **intent** (what you want, what must never happen) and **verification** (did the agent respect it?).

## What works

### Stable (since v0.1)

| Feature | What it does |
|---|---|
| **Project memory** | `intentry remember` stores constraints, decisions and docs locally in `.intentry/` (file mode 0600, gitignored). |
| **Claude Code hook** | On every prompt, adds the relevant constraints, decisions and any detected error as context. Never blocks, never rewrites your prompt. Finds the project's `.intentry/` from any subfolder the agent moves into (up to the repository root); `--store <path>` *(experimental)* pins one store instead. |
| **MCP server** | Tools for briefs, memory, search, errors, rescue, export, listing, verify and repo map, for any MCP client. |
| **Error-aware briefs** | Parses errors from Python, Node/JS, TypeScript, Java, Rust, Go, C/C++, npm, pip and SQL, then writes three briefs: *direct fix*, *diagnose first*, *test first*. |
| **Rescue brief** | Condenses a derailed chat into goal, decisions, constraints, failed attempts and open question. |
| **AGENTS.md / CLAUDE.md export** | Writes a managed block; your own content is never touched. |
| **Secret redaction** | API keys, tokens, JWTs, private keys, URL credentials, `.env`-style assignments, high-entropy strings. Defense in depth, not a guarantee. |
| **Optional LLM** | OpenAI-compatible (incl. Ollama, LM Studio), or Anthropic. Output is checked for intent drift and ungrounded claims, with template fallback. |

### Added in v0.2 to v0.9

Release by release: [CHANGELOG.md](CHANGELOG.md).

| Feature | What it does |
|---|---|
| **Ledger** | Every change is an event in `.intentry/store.ledger.jsonl` with who (`human`, `claude-code`, `cursor`, ...) and when. Hook, MCP server and CLI can write at once without losing each other's items. `intentry history <id>`. |
| **Conflict warnings** | "Use Zustand" when "Use Redux" is stored, or "Do not use X" vs "Use X", gets a warning instead of a silent overwrite. Two tools named for the same purpose ("Use zod for validation" vs "Use yup for validation") warn too, even when neither tool is on Intentry's built-in list. Heuristic: it warns, you decide. |
| **Hinglish** | Constraints, decisions and failures in Hinglish are recognised ("kabhi bhi main branch pe push mat karna"). |
| **Task-scoped rules** | `remember --task --ttl 4h` for rules that only hold for the current job. |
| **Import** | `intentry import` reads existing AGENTS.md, CLAUDE.md, .cursorrules and similar files. `--llm` finds more, but every extracted rule must be grounded in the source text. |
| **Rules audit** *(experimental)* | `intentry audit-rules` reads your own AGENTS.md, CLAUDE.md, GEMINI.md, `.cursor/rules` and Copilot or Windsurf rules and sorts each rule: a check can verify it, a check already does, it needs a command only you can approve, or it stays advisory text. Example: "10 rules found. 6 can be checked by Intentry (5 new, 1 needs your approval). 4 are advisory." `--write` adds the new checks to `intentry.checks.json` in shadow mode (warn, never block); command checks are never written. `init` prints the one-line summary. Pattern-based and offline, so it misses rules worded unusually. |
| **Rules drift** *(experimental)* | `intentry drift` compares the rules files different agents read (AGENTS.md, CLAUDE.md, GEMINI.md, Cursor, Copilot and Windsurf rules): rules that contradict each other across files ("Use npm" in one, "Use pnpm" in another), the same rule changed in one file only (`migrations/` vs `db/migrations/`), rules some files lack, and Intentry's managed blocks that no longer match. A file that imports another (`@AGENTS.md`) counts as having its rules; reworded rules count as the same rule. Report only; `--strict` exits 1 on a contradiction, for CI. Heuristic, and whether this drift is common in real repos is not yet measured. |
| **Capture** *(experimental)* | `intentry capture --git` / `--chat-file` / `--text-file` proposes rules. They wait in `intentry pending` until you `accept` them. |
| **Executable checks** *(experimental)* | Attach a check to a constraint: `no-new-deps`, `protected-paths`, `public-api`, `hidden-unicode`, or a test `command` you approve. |
| **Checks before "done"** *(experimental, opt-in)* | `intentry init --stop-checks` adds a Claude Code Stop hook; `init --codex --stop-checks` adds the same hook for Codex in `.codex/hooks.json` (trust it once with `/hooks` in Codex). When the agent is about to finish, Intentry runs the fast checks on its uncommitted changes and, if one fails, hands the rule, the file and a fix hint back to the agent so it fixes them in the same turn. At most 2 rounds, then the agent stops and you are told. Checks and waivers are read from the last commit, so the agent cannot edit its way past them; command checks run only with `--commands`. The pre-commit hook and CI stay the real gate. |
| **Commit records** *(experimental, opt-in)* | `intentry init --records` adds a post-commit hook beside the pre-commit check. Each commit then gets a git note (`refs/notes/intentry`) saying what it was held to: a hash of the rule set, each check's result, and the waivers in force with who granted them and why. A commit made with `--no-verify` is recorded as unverified; a violation committed anyway is recorded as a violation. `intentry record list` and `record show <commit>` read them; `intentry record <commit>` replays the checks for an older commit with the rules as they stood then (and never replaces a pre-commit record unless you say `--force`). Notes change no commit hash and stay on your machine until you `git push origin refs/notes/intentry`. The record keys on the commit SHA, so other provenance records can point to it. |
| **Check rollout** *(experimental)* | A new check does not have to block on day one: `checks backtest` replays it over recent commits, `check shadow` makes it warn only, you label the hits real or false, and `check promote` lets it block once precision clears a bar you fixed in advance. |
| **Loosening detector** *(experimental)* | `check add <id> --kind no-loosening` flags changes that weaken the guards: fewer test assertions, a `skip` on a test that already existed, assertions that cannot fail, suppressions, CI steps allowed to fail, lowered coverage thresholds, edits to hook or check config, `__eq__` that always returns True, and source code that checks whether it runs under a test runner. Measured on public data ([research/loosening-bench](research/loosening-bench/README.md)): it fires on 2.4% of 500 legitimate human PRs in SWE-bench Verified (15.6% in its dev split, mostly lint suppressions), and catches every injected case of the test-gaming forms it targets. Not covered: edited expected values, hard-coded answers. Real agents' cheating rate is not measured yet. Projects that use `# noqa` and the like often can add `--ignore suppressions`. |
| **Risk briefing** *(experimental)* | When a prompt names files where a rule was broken in the last 30 days, the hook says so before the agent starts. |
| **Per-agent report** *(experimental)* | `intentry report agents`: rule x agent compliance on your own `verify` runs (association, not a ranking). |
| **PR receipt** *(experimental)* | `intentry receipt --base origin/main`: for each relevant rule, was it delivered to the agent, checked, and did it pass? Markdown for the PR; gaps marked. |
| **Per-rule A/B test** *(experimental, opt-in)* | With your consent, withhold each non-critical checked rule in a small random share of sessions and measure which rules change behaviour (`intentry ab`). Rules shown to help are then delivered first. |
| **Rules that follow renames** *(experimental)* | When git shows `migrations/` moved to `db/migrations/`, `intentry renames` proposes the same rule with the new path (text, check and waivers) instead of letting it silently guard nothing. It also lists paths that point at nothing. `renames apply` is human-only. |
| **Team rules** *(experimental)* | `team export <id...>` shares chosen, accepted rules through a committed `intentry.rules.jsonl`; teammates run `team sync`. Private notes stay local, retirements propagate, and retiring a checked rule is human-only and flagged by `no-loosening`. See [docs/TEAM-RULES.md](docs/TEAM-RULES.md). |
| **Waivers** *(experimental)* | A human can switch a check off for some paths for up to 90 days, with a reason: `check waive <id> --until 2027-01-31 --reason "..." --paths tools/`. `verify` honours it, warns as it ends, and enforces again after, saying so. Agents cannot grant one. For a check that lives in `intentry.checks.json` (CI, pre-commit) the waiver goes to `intentry.waivers.json`, which counts only as it stands on the base branch: commit it first, or in a pull request it applies after merge, so a change cannot waive its own checks. |
| **Check self-test** *(experimental)* | `intentry checks selftest` proves each check catches what it claims: it runs the check on generated diffs that break the rule and on near misses, and reports misses, false alarms and known limitations. |
| **Hidden-text guard** *(experimental)* | Rule text an agent would read differently from you is refused or cleaned: zero-width, bidi and Unicode tag characters, the trick behind the "rules file backdoor". `intentry scan` finds them in rules files and stored rules (`--fix` removes them), `doctor` fails on them, the `hidden-unicode` check catches new ones in a PR, and an agent-written rule that reads like an injected instruction waits in `pending`. |
| **Wording advice** *(experimental)* | `intentry lint` points out rules worded in ways agents follow less reliably (opening conditions, vague words, capitals), each note with its source. Advice only: it never rewrites a rule. |
| **Verify** *(experimental)* | `intentry verify` checks the working tree, staged changes (`--staged`, used by the pre-commit hook) or a branch (`--base main`). Exit 1 on a violation. Also a GitHub Action. |
| **Learning** *(experimental)* | Your `feedback --strategy` ratings shift which brief style comes first; rules that verify keeps catching are shown louder to the agent. |
| **Embeddings** *(optional)* | Semantic search through any OpenAI-compatible `/embeddings` endpoint, blended with keyword matching. Off by default. |
| **Repo map** | `intentry map` / `brief --map`: files and exported symbols that match the task, within a token budget. |
| **Session log** | `intentry log` shows what was injected and when. Stores a prompt hash and length, never prompt text. |
| **`doctor --live`** | Runs your configured hook and MCP server for real and says what is broken. |
| **VS Code panel** *(experimental)* | Sidebar with your rules, remember, verify and review of captured items. See [vscode/](vscode/). |
| **Benchmark scaffold** | How we will measure constraint adherence of coding agents. No results yet. See [bench/](bench/). |

## Quick start

Node 22 or newer.

```bash
npm install -g intentry
# or from source: git clone https://github.com/Vivek492005/Intentry.git && cd Intentry && npm ci && npm run build
```

Connect it to a project:

```bash
cd /path/to/your/project
intentry init --claude --cursor --vscode --pre-commit
intentry doctor --live
```

This writes `.mcp.json`, the Claude Code hook in `.claude/settings.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, a pre-commit hook and a `.gitignore` entry. It is idempotent, backs up once, refuses to touch invalid JSON, and never overwrites a pre-commit hook it did not write. For Codex, `intentry init --codex` prints the block to paste into `~/.codex/config.toml` (Intentry never edits files in your home folder).

(From source, `intentry` = `node /path/to/Intentry/dist/cli.js`.)

### Claude Code plugin

Instead of `init --claude`, you can install Intentry as a Claude Code plugin. It brings the per-prompt rules hook, the MCP server and a `/intentry:verify` command, and Claude Code installs the pinned npm package for it:

```bash
claude plugin marketplace add Vivek492005/Intentry
claude plugin install intentry@intentry
```

The plugin is installed for your user, so it stays silent in a project until that project opts in: it has a `.intentry/` folder (for example after `intentry remember` or the `intentry_remember` tool) or an `intentry.checks.json`. It never runs in your home folder, and if a project already has the hook from `intentry init --claude`, the plugin's hook steps aside so rules are added once. It keeps the rules store in the project (`.intentry/`), like `init` does. See [plugin/](plugin/).

## Usage

```bash
# memory
intentry remember --type constraint "Do not add new dependencies" --with-check
intentry remember --type decision   "We use Postgres"
intentry remember --type constraint "Do not touch src/auth today" --task --ttl 4h
intentry import                              # from AGENTS.md, CLAUDE.md, .cursorrules, ...
intentry list · intentry search "database" · intentry history <id> · intentry retire <id>

# briefs
intentry brief  --draft "it crashes on the profile page" --error-file err.txt --map
intentry rescue --chat-file chat.json        # [{"role":"user","text":"..."}, ...]
intentry feedback --action accepted --outcome solved --strategy diagnose

# capture (experimental): nothing becomes active until you accept it
intentry capture --git --since 2.weeks
intentry pending · intentry accept <id> · intentry reject --all

# checks and verify (experimental)
intentry check suggest <id>
intentry check add <id> --kind protected-paths --paths "src/legacy/**"
intentry check add <id> --kind command --run "npm test"     # humans only; refused from an agent
intentry check add <id> --kind hidden-unicode               # hidden characters added to agent instruction files
intentry verify                       # working tree
intentry verify --staged              # what the pre-commit hook runs
intentry verify --base origin/main --json
intentry checks export                # writes intentry.checks.json for CI
intentry checks selftest              # does each check catch what it should? (never runs command checks)
intentry check shadow <id> --min-precision 0.9   # warn only until labelled evidence clears the bar
intentry checks backtest --commits 50 # would-be hits on recent commits
intentry check label <id> <hit> real|false
intentry check promote <id>           # blocks again only if precision >= bar
intentry check waive <id> --until 2027-01-31 --reason "tools migration" --paths tools/
intentry checks waivers               # active exceptions and when they end
intentry renames                      # rules whose paths git has moved, and paths that point at nothing
intentry renames apply --all          # follow the moves (human-only)
intentry receipt --base origin/main   # delivered? checked? passed? per relevant rule (markdown)
intentry report agents                # compliance by agent on your own verify runs
intentry ab enable --share 0.1 --yes-withhold-rules   # opt-in per-rule A/B test; intentry critical <id> to exempt a rule

# rule text
intentry scan                         # hidden Unicode and injection-style phrases in rules files and stored rules
intentry scan --fix                   # remove the hidden characters (files and stored rules)
intentry lint                         # wording advice with sources; lint "draft text" before you add it

intentry log · intentry map --query "billing" · intentry doctor --live · intentry --version
```

### In your own app (example)

The rules can go to any model, not only a coding agent. [`examples/chatbot/`](examples/chatbot/) is a Node.js chatbot
that sends Intentry's rules with each user message, with an offline demo and a blind-scored comparison of no rules,
all rules and Intentry's pick. Only delivery applies there: `verify` judges git diffs, not chat replies.

### Verify in CI (experimental)

Commit `intentry.checks.json` (`intentry checks export`), then:

```yaml
on: pull_request
jobs:
  intentry:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with: { fetch-depth: 0 }
      - uses: actions/setup-node@v7
        with: { node-version: 22 }
      - uses: Vivek492005/Intentry@v0.9.1
        with: { comment: "true" }          # optional: one PR comment, updated on each push
```

Every run writes a table of the results to the job summary. With `comment: "true"` the same table is posted as a single pull request comment that later runs edit in place; the job needs `permissions: { pull-requests: write }`. On pull requests from forks the token is read-only, so the comment is skipped with a notice and the summary still has the result. `intentry verify --markdown out.md` writes the same table locally.

Failing checks also show as annotations on the changed files. The Action writes a SARIF file too; to see the results under *Security → Code scanning*, add:

```yaml
      - id: intentry
        uses: Vivek492005/Intentry@v0.9.1
      - if: always() && steps.intentry.outputs.sarif
        uses: github/codeql-action/upload-sarif@v4
        with: { sarif_file: "${{ steps.intentry.outputs.sarif }}", category: intentry }
```

That step needs `permissions: { security-events: write }`.

**Other reviewers.** `intentry export --to review,bugbot,copilot` writes your rules into the files Claude Code Review, Cursor Bugbot and Copilot read, so they flag the same rules. Protect those files with `intentry check add <id> --kind protected-paths --preset reviewer-config`, because some reviewers read their instructions from the PR's own branch.

The action reads the checks from the **base branch**, so a pull request cannot weaken the checks that judge it. Command checks stay off unless you set `allow-commands: "true"`; leave them off for pull requests from forks.

### Optional LLM and embeddings

```bash
export INTENTRY_PROVIDER=ollama INTENTRY_MODEL=<your-local-model>
# or INTENTRY_PROVIDER=openai|anthropic INTENTRY_MODEL=<id> INTENTRY_API_KEY=...

export INTENTRY_EMBED_PROVIDER=ollama INTENTRY_EMBED_MODEL=<embedding-model>
# or INTENTRY_EMBED_BASE_URL=<any OpenAI-compatible endpoint> INTENTRY_EMBED_API_KEY=...
```

There is deliberately **no default model**: model IDs go stale. Without a provider, everything runs on deterministic templates and keyword matching. Anthropic has no embeddings endpoint, so embeddings need an OpenAI-compatible one.

## Privacy and security

- No telemetry. The only network calls go to the LLM or embeddings endpoint you configure.
- Captured and imported text is treated as untrusted data, and captured rules need your confirmation before agents see them.
- Hidden Unicode (zero-width, bidi, tag characters) never reaches an agent through Intentry: it is refused on write, stripped on delivery, and reported by `intentry scan`.
- A `command` check runs a shell command, so only a human can approve one: the CLI refuses when it is called by an agent, MCP has no tool for it, and verify in the VS Code panel and in CI does not run them by default.
- The session log never stores prompt text. It does store rule ids, verify outcomes and the repo paths they concern, locally. `INTENTRY_LOG=0` turns it off.
- Redaction misses new secret formats and natural-language secrets ("my password is ..."). Use scoped, revocable keys.

See [docs/SECURITY.md](docs/SECURITY.md).

## Roadmap

The direction is **Intent Ledger + Verifier**. v0.2 built the first version of each piece so the study can test them, and the study runs on v0.2.0. Later releases (v0.3 to v0.9) added to both while the study waits; what happens next depends on its result.

1. **Study (next, not yet run).** Compare three setups on 25 real bugs: raw error paste, `CLAUDE.md` plus existing CI checks, and Intentry. Measure turns-to-fix and constraint violations, and count how many real-world constraints can be checked automatically. Protocol (frozen with the tag `p0-prereg`), tasks and analysis: [research/p0-study](research/p0-study/).
2. **Ledger.** Done as an append-only JSONL log (simpler than the SQLite plan; revisit if it gets slow).
3. **Executable checks and verifier.** First version done. `public-api` and `no-loosening` read syntax trees for JS/TS and Python (Java is still pattern-based). Next: human-approved generated tests.
4. **Constraint-adherence benchmark.** Scaffold done. Needs a prior-art search, 20 to 50 reviewed tasks and an agent harness before any result is published.
5. **Later:** code-graph retrieval, a hosted shared ledger for teams, browser extension ([extension/SPEC.md](extension/SPEC.md)).

## Development

```bash
npm ci
npm run verify          # required before every commit
npm run test:unit
npm run test:e2e        # builds first
npm run bench:selftest  # benchmark scorer on hand-made patches
```

Releases: bump `version` in `package.json`, update [CHANGELOG.md](CHANGELOG.md), push a tag `vX.Y.Z`; the release workflow publishes to npm with provenance.

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Testing: [docs/TESTING.md](docs/TESTING.md) · Security: [docs/SECURITY.md](docs/SECURITY.md) · Rules for coding agents working on this repo: [AGENTS.md](AGENTS.md)

## License

[MIT](LICENSE)
