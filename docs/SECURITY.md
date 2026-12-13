# Security model

| Threat | Control | Test |
|---|---|---|
| Secrets leaking to LLM/output | `redact()` on all inputs and outputs (known formats + entropy); remembered and imported text is redacted before it is stored | `redact.test.ts`, `compiler.test.ts` |
| Prompt injection via captured text | tag escaping + "untrusted DATA" system rule + never auto-send + no tool use | `compiler.test.ts` (injection test) |
| **Memory poisoning** (a file, commit or chat plants a rule that agents then obey) | `capture` only creates `pending` items, which no agent sees until a human runs `accept`; LLM import keeps only rules grounded in the source text (≥60% word containment) | `foundation.test.ts`, `extensions.test.ts` |
| **Arbitrary code via command checks** | only a human can approve one (`check add --kind command` refuses when `INTENTRY_AGENT` is set; no MCP tool adds checks); VS Code panel and the GitHub Action run with `--no-commands` by default; benchmark tasks reject them; `checks selftest` never runs them | `extensions.test.ts` (agent refusal), `bench/run.ts`, `selftest.test.ts` ("never runs command checks") |
| **A PR weakening its own checks** | the GitHub Action reads `intentry.checks.json` from the base branch, not from the PR | `action.yml` |
| **Agent loosening a check it is judged by** | `check shadow`, `check label` and `check promote` refuse when `INTENTRY_AGENT` is set; no MCP tool exposes them; the precision bar is fixed when shadow starts and, once hits exist, can only be raised; `--force` works only with zero evidence and is recorded; every rollout change is a ledger event (`intentry history`); the GitHub Action reads shadow mode from the base branch's checks file, not the PR's. `check waive` is human-only too, needs a reason, lasts at most 90 days, and `verify` ignores and reports hand-edited waivers that break those limits. `renames apply` rewrites check paths, so it is human-only as well. `check rm`, `retire` on a rule that has a check, and replacing an existing check also refuse in an agent session; an agent may still add a check to a rule that has none. | `rollout.test.ts` ("rollout CLI is human-only", "closes the loophole", "agents cannot remove or weaken a check"), `waivers.test.ts`, `renames.test.ts` |
| **Agent passing a benchmark by editing the test** | acceptance files are copied in from the task at scoring time | `bench:selftest` (`edits-test-to-pass`) |
| Rule silently replaced by its opposite | supersede only when polarity matches; conflicts are reported, never auto-resolved | `foundation.test.ts` |
| Intent drift from LLM | containment check; failing options replaced by templates | `compiler.test.ts` |
| Hook breaking the agent | never throws, exit 0, size caps | `e2e.test.ts` |
| Config corruption | atomic writes, backup, refuse invalid JSON; never overwrite a git hook we did not write | `store-export-init-hook.test.ts`, `checks-verify.test.ts` |
| Data exfiltration | no telemetry; network only to the LLM / embeddings endpoint you configure | code review invariant #7 |
| Prompts kept on disk | session log stores a hash and length only (plus rule ids, verify outcomes, repo paths and the agent session id, all local); `INTENTRY_LOG=0` disables it | `extensions.test.ts`, `outcomes.test.ts` |
| **A/B test withholding a safety rule** | off by default; `ab enable` is human-only and needs `--yes-withhold-rules`; only checked, in-force, non-critical rules are eligible; `critical` exempts a rule and only a human can clear it; the share is capped at 50% and cannot change mid-test; anyone may `ab disable` | `abtest.test.ts` |
| **Agent weakening tests, CI or coverage** | the `no-loosening` check (opt-in per rule) flags fewer assertions, added skips and suppressions, softened CI, lowered coverage thresholds and edits to guard config | `loosening.test.ts` |
| Local file exposure | store, ledger and log mode 0600; `.intentry/` gitignored by `init` | tests + init |
| Shell injection from the VS Code panel | CLI is run with `execFile` and an argument array, never a shell; `--` before free text | `vscode/src/extension.ts` (review) |

Redaction is defense-in-depth, not a guarantee. Checks are partial: a pass means "no violation found". Use scoped, revocable keys. Report vulnerabilities privately to the maintainers.
