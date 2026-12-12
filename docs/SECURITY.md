# Security model

| Threat | Control | Test |
|---|---|---|
| Secrets leaking to LLM/output | `redact()` on all inputs and outputs (known formats + entropy) | `redact.test.ts`, `compiler.test.ts` |
| Prompt injection via captured text | tag escaping + "untrusted DATA" system rule + never auto-send + no tool use | `compiler.test.ts` (injection test) |
| Intent drift from LLM | containment check; failing options replaced by templates | `compiler.test.ts` |
| Hook breaking the agent | never throws, exit 0, size caps | `e2e.test.ts` |
| Config corruption | atomic writes, backup, refuse invalid JSON | `store-export-init-hook.test.ts` |
| Data exfiltration | no telemetry; only user-configured LLM endpoint | code review invariant #7 |
| Local file exposure | store mode 0600; `.intentry/` gitignored by `init` | tests + init |

Redaction is defense-in-depth, not a guarantee. Use scoped, revocable keys. Report vulnerabilities privately to the maintainers.
