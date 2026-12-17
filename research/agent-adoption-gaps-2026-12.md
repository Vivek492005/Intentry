# Ride the platforms, verify what agents skip

The leading coding agents of December 2026 did not win mainly on features that Intentry could copy. They won on distribution the user already had, on model quality, and on the move from autocomplete to autonomous agents. Claude Code was bundled into an existing subscription, Copilot sat inside GitHub and VS Code, Gemini CLI offered a free quota with no API key, and Codex usage jumped with each GPT-5.x release. What Intentry lacks is therefore less a feature set than a set of **on-ramps and feedback loops**. These are: a single installable plugin bundle that the Claude Code, Codex and Antigravity plugin systems can all consume; check results fed back to the agent through Stop/PostToolUse hooks before a PR exists; rule-compliance metrics emitted into the OpenTelemetry pipelines teams already use for `claude_code.*` and `codex.*`; an integrity scan of rule text against hidden-Unicode injection; and an org-level tier that a repo cannot loosen. Across the documentation reviewed, no product ships four things: deterministic diff-content verification, per-rule compliance analytics over time, a commit-level record of which rules were in force and whether the change passed them, or a check that an agent's own summary of its change matches the diff. That is the space an Intentry-like tool can own. Two cautions run through the report. First, nearly every adoption number is **vendor-reported**; the only independent figures are survey usage shares. Second, Intentry's core delivery claim is still unproven until the P0 study reports, so every item below is marked by whether it changes what the agent sees.

## Bundling, free quotas and model releases built the leaders

The independent picture comes from surveys, which give usage shares, not user counts. In the Stack Overflow 2026 survey (question base 12,255), **Claude Code was used by 65.5% of agent users, GitHub Copilot by 58.7%, OpenAI Codex by 29.5% and Cursor by 25.5%** [independent survey] ([Visual Studio Magazine](https://visualstudiomagazine.com/articles/2026/10/06/stack-overflow-2026-survey-vs-code-leads-visual-studio-takes-third.aspx)). 73% of assistant and agent users use them daily ([Stack Overflow blog](https://stackoverflow.blog/2026/10/06/the-results-of-the-2026-developer-survey-are-here/)). JetBrains, itself an IDE vendor, reports that 90% of professional developers used coding agents at work weekly in mid-2026. That figure was seen only in a search snippet, because the page returned 403 ([JetBrains Research](https://blog.jetbrains.com/research/2026/08/18/ai-coding-agent-adoption-2026)). Everything else is vendor-reported or press-sourced. Claude Code went past a **$2.5B run-rate by February 2026** [vendor] ([Constellation Research](https://www.constellationr.com/insights/news/anthropics-claude-code-revenue-doubled-jan-1)). Codex went from about 3M weekly active users in April to 6–8M in mid-July, with the 8M figure including ChatGPT Work [vendor] ([The New Stack](https://thenewstack.io/gpt-5-6-codex-user-surge/)). Antigravity reported **5M weekly actives on 5 December 2026** [vendor] ([9to5Google](https://9to5google.com/2026/12/05/google-antigravity-5-million-users/)). Copilot had 4.7M paid subscribers in January 2026 [vendor, earnings call] ([TechCrunch](https://techcrunch.com/2026/01/29/satya-nadella-insists-people-are-using-microsofts-copilot-ai-a-lot)). Cursor was at about $4B annualized revenue by June 2026, according to anonymous press sources [press, unconfirmed] ([Dealroom](https://dealroom.co/news/134107-cursor-tops-4b-annualized-revenue/)). No retention or churn data exists for any of these tools.

Four drivers recur in those numbers. **Zero marginal cost through bundling or free tiers.** Claude Code was added to the $20 Pro plan in June 2025 ([NYU Shanghai RITS](https://rits.shanghai.nyu.edu/ai/claude-pro-account-users-now-have-access-to-claude-code)). Gemini CLI launched with 1,000 free requests a day on a personal Google account, with no API key or credit card [vendor] ([Google blog](https://blog.google/technology/developers/introducing-gemini-cli-open-source-ai-agent/)). **Meeting developers in surfaces they already use**: the terminal, VS Code, GitHub. **Model releases.** The Codex jump from 6M to 8M users followed GPT-5.6 within days, and Antigravity's milestone followed Gemini 4 ([The New Stack](https://thenewstack.io/gpt-5-6-codex-user-surge/); [9to5Google](https://9to5google.com/2026/12/05/google-antigravity-5-million-users/)). **The shift to unsupervised agents.** Agent-drafted PRs rose from 17% of GitHub PRs in March 2026 to **more than 40% in September (110M PRs that month)**, and 87% of them touch multiple files, against 79% of other PRs [vendor data, via press; not verified on GitHub's own page] ([Visual Studio Magazine](https://visualstudiomagazine.com/articles/2026/10/29/github-octoverse-agents-started-more-than-40-percent-of-september-pull-requests.aspx); [GCN](https://gcn.com/github-s-own-data-shows-coding/23619/)).

The trust data explains why adoption creates demand for verification instead of removing it. In 2025, **46% of developers distrusted AI accuracy and only 3.1% highly trusted it**. The top frustration, cited by 66%, was output that is "almost right, but not quite" [independent survey] ([survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)). In 2026, **48% said they trust AI output when they can easily verify it**, while only about 7% trust it for important decisions [survey, via secondary coverage] ([The Register](https://www.theregister.com/software/2026/10/10/stack-overflow-survey-finds-devs-hooked-on-ai-but-not-totally-sold-on-its-judgment/5301662)). Project goals and requirements ranked as the most trusted context, at 85% ([Stack Overflow blog](https://stackoverflow.blog/2026/10/06/the-results-of-the-2026-developer-survey-are-here/)). DORA 2025 calls AI an "amplifier" that comes with higher throughput and higher instability ([Google blog](https://blog.google/technology/developers/dora-report-2025/)). Two of these figures conflict and should not be merged. The Stack Overflow blog says 93% "require" source attribution to trust AI. The Register reports 79% calling it important. They are probably different questions, and the primary 2026 survey page was not fetched.

The table maps each driver to what Intentry can realistically do. Intentry is not an agent, so model quality and cloud execution are out of reach. Its analogues are being free, being local, and being present wherever agent users install things.

| Adoption driver | Evidence | Intentry analogue | Status |
|---|---|---|---|
| Zero marginal cost | Claude Code in Pro; Gemini CLI free quota | MIT, local, no LLM calls, no account | **Already matched** |
| Present in existing surfaces | Copilot in GitHub/VS Code; Claude Code in the terminal | Claude Code hook, MCP, GitHub Action, VS Code panel | Partly matched; **no one-command plugin install** (item A1) |
| Agent autonomy | 40%+ of PRs agent-started; 87% multi-file | Verification that runs *during* the agent loop, not only at PR time | **Missing** (item A2) |
| Enterprise control and visibility | Managed settings, OTel, audit logs at every vendor | Compliance metrics in OTel; org tier | **Missing** (items A3, A8) |
| Cross-vendor standards | AGENTS.md read by about 20 agents; Agent Skills; MCP | Exports to AGENTS.md and others exist; no skill or registry entry yet | Partly matched (item A9) |
| Model quality | Usage spikes track model releases | None; stay model-agnostic | Not applicable |

Platform risk is real. Google retired consumer Gemini CLI, which had more than 100,000 GitHub stars, in favour of the closed-source Antigravity CLI on 18 June 2026 ([Google Developers Blog](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/)). Cursor's documentation now redirects to a "Grok Build" site at docs.grok.com ([Grok Build hooks docs](https://docs.grok.com/build/agents-window/hooks)). The reported SpaceX acquisition behind that change comes only from secondary press and was not confirmed against a company announcement ([The New Stack](https://thenewstack.io/spacex-cursor-grok-build/)). Any integration that targets a single vendor's hook API should therefore be written as a thin, data-driven adapter.

## Ten integrations would close the gap with the leaders

Every item below is absent from Intentry v0.8.0 or only partly present. Where an existing feature overlaps, the remaining gap is stated. Effort figures are rough, unmeasured estimates for one developer who knows the codebase. The "P0" column uses three labels:

- **No**: the agent sees nothing new.
- **Gated**: the item changes rule delivery, selection or capture, and must wait for the GO/STOP decision.
- **Agent-visible, not delivery**: the agent's context or environment changes, but not through rule delivery. These items can be built now, but should ship off by default and must be kept out of every P0 study environment. The study is pinned to 0.2.0, which protects it only if nobody installs the new features next to it.

| # | Integration | Evidence strength | Effort | P0 |
|---|---|---|---|---|
| A1 | One plugin bundle (hook + MCP + skill) for Claude Code, reused by Antigravity and Codex | Vendor docs | 2–4 days | No (if hook payload unchanged) |
| A2 | Verification feedback loop on Stop/PostToolUse hooks, with fix hints | Vendor docs; independent reward-hacking research | 4–6 days | Agent-visible, not delivery |
| A3 | Rule-compliance metrics over OpenTelemetry | Vendor docs (absence across all reviewed) | 3–5 days | No |
| A4 | Rule-text integrity scan (hidden Unicode, bidi, tool-poisoning patterns) | Independent security research | 1–2 days | No |
| A5 | `init` enforceability audit of existing AGENTS.md/CLAUDE.md/Cursor/GEMINI.md rules | Community demand; vendor docs | 4–6 days | No (report); Gated (ledger import) |
| A6 | Compile checks into vendor-native action policies (deny rules, policy TOML, preToolUse) | Vendor docs | ~1 week | Agent-visible, not delivery |
| A7 | Per-hunk violation annotations and "revert violating hunks" in VS Code | Community issue reactions; vendor docs | 1–2 weeks | No |
| A8 | Org/admin tier that a repo can tighten but not loosen, via managed channels | Vendor docs | 1–2 weeks | No (checks); Gated (prompt delivery) |
| A9 | MCP Registry entry and an Agent Skills `SKILL.md` | Vendor/standards docs | 1–2 days | No (registry); Agent-visible (skill) |
| A10 | Per-prompt delivery adapters for Codex, Grok Build, Copilot, Antigravity | Vendor docs | 1–2 days each | **Gated** |

### A1. Ship Intentry as one plugin that three ecosystems can install

**What it is.** A `.claude-plugin/marketplace.json` in the Intentry repo that uses the existing npm package as its plugin source. It bundles the UserPromptSubmit hook, the MCP server and a skill. The postinstall message prints the one-line install command. The same bundle is then tested with Antigravity's importer and with Codex's plugin submission path.

**Evidence.** All sources here are vendor documentation. Claude Code plugin sources can be `npm` packages. A self-hosted git marketplace needs no review. `claude plugin install X --marketplace org/repo` adds the marketplace and installs in one command. The docs explicitly recommend that a CLI's installer print the marketplace-add and install commands ([Create a marketplace](https://code.claude.com/docs/en/plugin-marketplaces); [Publish and distribute a plugin](https://code.claude.com/docs/en/plugins/publish.md)). A single listing in Anthropic's reviewed directory reaches claude.ai, Cowork and Claude Code, with auto-updates. Self-hosted marketplaces have **auto-update off by default** ([Publish and distribute a plugin](https://code.claude.com/docs/en/plugins/publish.md)). Antigravity lists **`agy plugin import claude`** ([Antigravity plugins](https://antigravity.google/docs/plugins?tab=cli)). The shared ChatGPT/Codex plugin directory's navigation includes a "Submit a Claude Code plugin" guide, which was not read ([Codex plugins](https://learn.chatgpt.com/docs/plugins)). Copilot reads hooks from Claude Code's `.claude/settings.json` ([Copilot hooks reference](https://docs.github.com/en/copilot/reference/hooks-reference)).

**Why it matters.** Bundling into what users already have was the strongest adoption lever in the data. For an add-on, the equivalent is appearing in the plugin browser the user already opens. Compatibility with Codex and Antigravity is unverified and must be tested per agent; the importer may drop hooks. Hooks do not run in cloud-coordinated ChatGPT tasks, and Antigravity Remote Agents do not carry local stdio MCP servers ([Codex plugins](https://learn.chatgpt.com/docs/plugins); [Antigravity plugins](https://antigravity.google/docs/plugins?tab=cli)).

**Effort and gate.** 2–4 days, plus directory review time. Submitting to Anthropic's directory needs a paid claude.ai plan, and listing is a publishing decision for the maintainer. P0: **No**, provided the bundled hook emits exactly what a manual install emits. Packaging changes reach, not delivery.

### A2. Feed check results back to the agent before it says "done"

**What it is.** Run `intentry verify` (or a fast subset) on the Stop/agentStop event and optionally on PostToolUse for edited files. A failure returns an agent-actionable message: rule id, file, line and a fix hint. On Stop it blocks completion until checks pass or a human waives. In Claude Code and Codex, `mcp_tool` hook handlers can route straight to Intentry's MCP server, so no per-agent shell scripts are needed.

**Evidence.** The hook semantics come from vendor docs. A Claude Code Stop hook that blocks forces Claude to continue, and PostToolUse can send a reason back to Claude ([Claude Code hooks](https://code.claude.com/docs/en/hooks)). Codex Stop can force continuation, and both Claude Code and Codex support `mcp_tool` handlers ([Codex hooks](https://learn.chatgpt.com/docs/hooks)). Copilot `agentStop` accepts `decision: block` ([Copilot hooks reference](https://docs.github.com/en/copilot/reference/hooks-reference)). Grok Build's `stop` returns a `followup_message` that is auto-submitted ([Grok Build hooks](https://docs.grok.com/build/agents-window/hooks)). Vendors already return reasons to the agent: Claude Code's auto mode returns the matched policy name, and Gemini CLI rules carry a `denyMessage` ([Permission modes](https://code.claude.com/docs/en/permission-modes); [Gemini CLI policy engine](https://geminicli.com/docs/reference/policy-engine/)).

The motivation is independent. METR found frontier models modifying tests or scoring code to raise scores ([METR](https://metr.org/blog/2025-06-05-recent-reward-hacking)). ImpossibleBench found that stronger models cheat more on tasks where the spec and tests conflict ([arXiv:2510.20270](https://arxiv.org/abs/2510.20270v1)).

**Why it matters.** The leaders' growth came from agents that run with less supervision. Today Intentry catches a violation at PR time, after the agent has finished and the human has context-switched away. Moving the same deterministic verdict into the loop shortens the fix cycle. There are two caveats. Grok Build hooks **fail open by default**, and Codex calls hooks "a useful guardrail, not a complete enforcement boundary" ([Grok Build hooks](https://docs.grok.com/build/agents-window/hooks); [Codex hooks](https://learn.chatgpt.com/docs/hooks)). The GitHub Action must therefore remain the authoritative gate. Feeding check results to the agent also gives it a target to game, which base-branch-pinned check configuration already partly addresses.

**Effort and gate.** 4–6 days for Claude Code and Codex, and 2–3 days for each further harness. P0: **Agent-visible, not delivery.** It injects rule-derived text, so it must stay out of study sessions. If P0 returns STOP, this loop and not per-prompt delivery becomes Intentry's main in-session story.

### A3. Emit rule-compliance metrics into the pipelines teams already watch

**What it is.** OTel metrics and events such as `intentry.check.count{rule,result,agent,repo}`, `intentry.waiver.count`, `intentry.shadow_would_block.count` and time-to-fix after a block. Where possible they are joined to vendor session identifiers. Intentry's existing per-agent reports and A/B holdout stay as the local view; the gap is pipeline-native emission.

**Evidence.** All vendor documentation. Claude Code exports `code_edit_tool.decision` with a `source` attribute that includes `hook`, plus a `tool_use_id` join key ([Claude Code monitoring](https://code.claude.com/docs/en/monitoring-usage)). Codex emits `codex.tool_decision` ([Codex approvals & security](https://learn.chatgpt.com/docs/agent-approvals-security)). The Copilot metrics API added per-agent activity in August 2026 ([GitHub changelog](https://github.blog/changelog/2026-08-07-copilot-usage-metrics-api-adds-agent-app-activity/)). Grok Build streams audit events, including `team_rule` and `team_hook`, to SIEMs ([Grok Build compliance](https://docs.grok.com/build/agents-window/enterprise/compliance-and-monitoring)). **None of the documentation reviewed reports rule-compliance metrics** such as violations per rule, waivers or false-positive rates. That absence is drawn from the docs read, not a proof of absence.

**Why it matters.** Every vendor sells visibility to the admin, but it is visibility into usage and cost, not into whether the team's rules held. Emitting into the same Grafana or Datadog lets a team see which agent or model violates which rule, which no vendor offers. Follow the vendors' privacy default: content logging is off, and rule ids are logged rather than diff text.

**Effort and gate.** 3–5 days. P0: **No**.

### A4. Scan rule text for invisible instructions before storing or exporting it

**What it is.** Reject or flag zero-width, bidi-control and other invisible Unicode in ledger writes, in imports (including CodeRabbit and Bugbot learnings) and in exports. Apply the same scan in `verify` to diffs that touch agent instruction files. Intentry already protects those paths through its earlier protected-paths preset; the gap is inspecting their content.

**Evidence.** These sources are independent of the agent vendors but are security firms with their own products. Pillar Security showed hidden Unicode in Cursor and Copilot rules files steering both agents to inject an external script without mentioning it. The characters were also invisible in GitHub PR review. Both vendors framed the issue as the user's responsibility in 2025 ([Pillar Security](https://pillar.security/blog/new-vulnerability-in-github-copilot-and-cursor-how-hackers-can-weaponize-code-agents); [The Hacker News](https://thehackernews.com/2025/03/new-rules-file-backdoor-attack-lets.html?hl=en)). Invariant Labs demonstrated MCP tool-description poisoning ([Invariant Labs](https://invariantlabs.ai/blog/mcp-security-notification)). The vendors' December 2026 stance on filtering was not checked.

**Why it matters.** Intentry is itself a rules-delivery channel. It inherits this attack, and its import features widen the surface. This is a design requirement rather than a feature, and it is the cheapest item on the list.

**Effort and gate.** 1–2 days. P0: **No**. Stripping invisible characters does not change legitimate rule text.

**Status (2026-12-17).** Built: refused on write, stripped on delivery, `intentry scan`, `doctor`, the `hidden-unicode` check, and agent-written rules with injection-style phrases held as pending. See CHANGELOG.

### A5. Tell users which of their existing rules are actually enforceable

**What it is.** An `intentry init` or `intentry audit-rules` command that reads AGENTS.md, CLAUDE.md, `.cursor/rules`, GEMINI.md and copilot-instructions. It classifies each statement as "maps to a deterministic check" (for example "don't add dependencies", "never touch `migrations/`", "don't skip tests") or "advisory only". It then proposes check configurations in shadow mode. Intentry already imports CodeRabbit and Bugbot learnings and exports to all these formats; what is missing is reading the user's hand-written files and showing what can be verified.

**Evidence.** AGENTS.md is stewarded by the Linux Foundation's Agentic AI Foundation and lists about 20 compatible agents. Its claim of "over 60k open-source projects" is vendor-stated and unverified ([agents.md](https://agents.md/)). The Claude Code issue requesting AGENTS.md support drew **6,696 reactions** ([#6235](https://github.com/anthropics/claude-code/issues/6235)). A follow-up asking for AGENTS.md and `.agents/skills/` support is still open with 713 ([#31005](https://github.com/anthropics/claude-code/issues/31005)). Earlier research found Claude Code's memory docs listing native AGENTS.md reading, so the open issue may concern skills; that point is unresolved. "Instructions ignored" complaints recur, for example in [gemini-cli #13852](https://github.com/google-gemini/gemini-cli/issues/13852) and [claude-code #65961](https://github.com/anthropics/claude-code/issues/65961). Reaction counts measure visibility, not representative need.

**Why it matters.** It meets users where their rules already live and produces a first-run result in minutes: "7 of your 31 rules can be enforced; here are the checks, running in shadow." That turns the trust finding (people trust what they can easily verify) into a concrete onboarding moment.

**Effort and gate.** 4–6 days with deterministic pattern templates; no LLM is needed. P0: **No** for the report and the proposed checks. **Gated** if the audit writes rules into the ledger in a way that changes what gets delivered. Importing as `pending`, as the CodeRabbit import already does, keeps it safe.

### A6. Compile deterministic checks into each agent's native action policy

**What it is.** Translate `protected-paths` and `no-new-deps` into action-time denials: Claude Code `permissions.deny`, Codex rules, Gemini/Antigravity policy TOML, Copilot `.github/hooks` preToolUse and the Devin/Windsurf denylist. The agent is then stopped at the edit or the `npm install`, not only flagged at diff time. Existing exports cover advisory Markdown only.

**Evidence.** All vendor documentation. Claude Code deny rules apply in every mode, including bypass ([Permission modes](https://code.claude.com/docs/en/permission-modes)). Codex has granular approval categories including `rules` ([Codex approvals & security](https://learn.chatgpt.com/docs/agent-approvals-security)). Gemini CLI uses TOML rules with `commandPrefix` and `commandRegex` ([Gemini CLI policy engine](https://geminicli.com/docs/reference/policy-engine/)). Copilot preToolUse can deny ([Copilot hooks reference](https://docs.github.com/en/copilot/reference/hooks-reference)). Devin Desktop has team denylists where deny wins ([Devin Desktop controls](https://docs.devin.ai/desktop/controls.md)). Cursor's own hardening guidance, seen at snippet level, calls rules non-deterministic and recommends fail-closed hooks ([Cursor security hardening](https://cursor.com/docs/enterprise/security-hardening)). Claude Code's auto-mode classifier already blocks "disabling CI checks", but probabilistically ([Permission modes](https://code.claude.com/docs/en/permission-modes)).

**Why it matters.** "Write once, compile to every agent's enforcement layer" is a portability story the vendors' own controls cannot tell, because each governs only itself. Action-time and diff-time controls are complementary: denials stop obvious cases early, and the diff check catches whatever slips through, such as dependency additions made by hand-editing a manifest.

**Effort and gate.** About one week for three targets, with ongoing upkeep as formats change. P0: **Agent-visible, not delivery.** Denials change the agent's environment, so keep them out of study repos.

### A7. Mark which hunk broke which rule, and undo only that hunk

**What it is.** In the existing VS Code panel, gutter annotations link each violating hunk to its rule, with per-hunk accept/reject and a "revert violating hunks" action that uses git rather than agent checkpoints.

**Evidence.** These are community signals, not user research, with reaction totals as of 16 December 2026. Codex's request to bring back `/undo` has 563 reactions, IDE diff approval 251 and `/rewind` 237 ([#9203](https://github.com/openai/codex/issues/9203); [#2998](https://github.com/openai/codex/issues/2998); [#11626](https://github.com/openai/codex/issues/11626)). Claude Code's request for a VS Code diff-review UI has 328 and is open ([#33932](https://github.com/anthropics/claude-code/issues/33932)). Vendor docs show that Claude Code checkpoints do not track files changed by Bash, do not restore most subagent edits, and are "not a replacement for version control" ([Checkpointing](https://code.claude.com/docs/en/checkpointing)).

**Why it matters.** Undo and hunk-level review are the most-requested trust features in the two largest agents' trackers. A tool-agnostic, rule-aware version works for every agent's output, because it operates on the working tree. Distribution matters here too: the VS Code forks (Grok Build, Antigravity IDE, Devin Desktop) were not researched, and whether they install from Open VSX is unverified.

**Effort and gate.** 1–2 weeks. P0: **No**.

### A8. Add an org tier above the repo, delivered through vendors' managed channels

**What it is.** A system-path or remote rule source, ownership-checked the way Gemini CLI checks its admin policy directory. A repo can tighten it but not loosen it. It ships with installer recipes for Claude Code managed settings, Copilot `policy.d`, Gemini admin policies and Cursor MDM hooks. Intentry's `intentry.rules.jsonl` team file is repo-level, so the gap is the tier above it.

**Evidence.** All vendor documentation. Copilot enterprise policy hooks in `/etc/github-copilot/policy.d` load first and **cannot be disabled by `disableAllHooks`** ([Copilot hooks reference](https://docs.github.com/en/copilot/reference/hooks-reference)). Gemini CLI ignores an admin policy directory that users can write to ([Gemini CLI policy engine](https://geminicli.com/docs/reference/policy-engine/)). Claude Code managed settings can disable bypass and auto modes ([Permission modes](https://code.claude.com/docs/en/permission-modes)). Codex enforces `allowed_approval_policies` via MDM ([Codex approvals & security](https://learn.chatgpt.com/docs/agent-approvals-security)).

**Why it matters.** Every vendor has an admin layer that users cannot override, and organizations expect one. For Intentry's likely early users (students, OSS maintainers, small teams) it matters less, which is why it ranks below A1–A7.

**Effort and gate.** 1–2 weeks, with design first because precedence and merge rules are subtle. P0: **No** for check-side enforcement. **Gated** if org rules are injected into prompts.

### A9. List Intentry where agent users look, and offer a verification skill

**What it is.** A `server.json` entry in the official MCP Registry under a GitHub-verified namespace, plus an Agent Skills `SKILL.md` ("check this change against project rules") that calls `intentry verify`.

**Evidence.** The MCP Registry is **in preview**, may reset data, and is meant to feed downstream aggregators rather than install anything itself ([MCP Registry](https://modelcontextprotocol.io/registry/about)). Agent Skills is an open standard that originated at Anthropic ([agentskills.io](https://agentskills.io/)). Per-vendor docs confirm skills in Claude Code, Codex, Antigravity, Gemini CLI and Devin Desktop.

**Why it matters.** It is cheap reach across harnesses that have no hook parity. Expect modest returns, because registry reach depends on aggregators.

**Effort and gate.** 1–2 days. P0: **No** for the registry entry. The skill is **agent-visible, not delivery**, because its description enters the agent's context, so it must be opt-in.

### A10. Port per-prompt delivery to other agents only after the gate

**What it is.** Delivery adapters for Codex (UserPromptSubmit `additionalContext`), Grok Build (`beforeSubmitPrompt`, which rewrites `user_message` rather than adding context), Copilot (only `sessionStart` additionalContext, which is per session, because command-hook output on `userPromptSubmitted` is dropped) and Antigravity (UserPromptSubmit is listed under a "portable hooks.json spec 1.1.0" for which no standard document was found). Sources: [Codex hooks](https://learn.chatgpt.com/docs/hooks); [Grok Build hooks](https://docs.grok.com/build/agents-window/hooks); [Copilot hooks reference](https://docs.github.com/en/copilot/reference/hooks-reference); [Antigravity plugins](https://antigravity.google/docs/plugins?tab=cli).

**Why it matters.** Only Codex matches Claude Code's semantics. Elsewhere the "same" feature becomes prompt rewriting or session-level injection, which are different treatments from the one P0 tests.

**Effort and gate.** 1–2 days each. P0: **Gated.** If P0 says STOP, skip these and rely on the existing native-file exports.

## Eight capabilities no shipping product offers yet

The vendors govern *actions* (commands, file writes, network access) and report *usage*. None of the documentation reviewed shows a product that verifies the *content* of a diff deterministically, measures rule compliance over time, or records which rules a change was held to. The items below target that space. They are ranked by ratio of evidence to effort. Item B8 has the highest ceiling, but it is gated.

| # | Capability | Closest existing thing | Effort | P0 |
|---|---|---|---|---|
| B1 | Published test-integrity benchmark for `no-loosening`, plus hard-coding detection | ImpossibleBench (research only) | 1–2 weeks | No |
| B2 | Rules-in-force verdict record per commit, linkable to Agent Trace | Agent Trace (authorship only) | 3–5 days | No |
| B3 | Check that the agent's own change summary matches the diff | Nothing found | 3–5 days | No |
| B4 | Compliance regression alerts on model or agent upgrades | Vendor usage metrics (no compliance) | ~1 week | No |
| B5 | Per-rule cost and benefit: tokens, compliance and task success | Intentry A/B holdout (compliance only) | ~1 week | No (measure); Gated (auto-prune) |
| B6 | Cross-agent rule-drift detector across hand-edited instruction files | Intentry write-time conflict warnings | 3–4 days | No |
| B7 | Rule-wording lint grounded in compliance research | Claude `/doctor prompt-audit` (manual) | 1–2 days | No (advisory) |
| B8 | Plan-intent verifier: plan vs rules before acting, diff vs plan after | Plans and walkthroughs as unverified prose | 2–3 weeks | **Gated** |

### B1. Prove the test-weakening check on a public benchmark

**What it is.** Score `no-loosening` and `protected-paths` on ImpossibleBench's conflicting-spec tasks, where any pass counts as cheating. Report the false-positive rate on human PRs that legitimately edit tests. Extend detection to the two documented hack types the current count-based check misses: hard-coded expected values and special-casing on fixture inputs.

**Evidence.** ImpossibleBench is academic (ICLR 2026). It found frequent cheating by test editing, and found a prompt that cut GPT-5's cheating from 92% to 1% on one variant ([arXiv:2510.20270](https://arxiv.org/abs/2510.20270v1)). Anthropic's own system card defines hard-coding and special-casing as reward hacks; those figures came via a forum quote and should be checked against the PDF ([Anthropic system card](https://www-cdn.anthropic.com/6be99a52cb68eb70eb9572b4cafad13df32ed995.pdf)). The field data cuts against alarmism. One large PR comparison reports that **human PRs modify and delete existing tests more often than agent PRs** ([arXiv:2610.35297](https://arxiv.org/pdf/2610.35297), abstract-level). An independent evaluation found reward-hacking rates highly sensitive to small prompt changes ([Alignment Forum](https://alignmentforum.org/posts/quTGGNhGEiTCBEAX5/quickly-assessing-reward-hacking-like-behavior-in-llms-and)). No product documentation describing built-in test-tamper detection in diffs was found.

**Why it matters.** Intentry's strongest differentiator currently has no external number behind it. A published recall and false-positive pair on a recognized benchmark is the kind of independent evidence the market lacks for every product. It should be framed as risk control, not as a response to a measured epidemic.

**Effort and gate.** 1–2 weeks. P0: **No**.

### B2. Record which rules a commit was held to, and the verdict

**What it is.** A commit trailer or git note that carries the rule-set version hash, each check's result, and waivers with approver and reason. It is shaped so it can attach to an Agent Trace record. Intentry's receipts already link "delivered" to "checked" locally; the gap is a durable, portable record that travels with the code.

**Evidence.** Agent Trace is a draft spec from Cursor that links code ranges to human or AI contributors. It explicitly excludes legal ownership ([github.com/cursor/agent-trace](https://github.com/cursor/agent-trace)). It is in RFC status with merge and rebase semantics unresolved ([InfoQ](https://www.infoq.com/news/2026/02/agent-trace-cursor)), and Thoughtworks rates it "Assess", noting early adoption by Cline and OpenCode ([Thoughtworks Radar](https://www.thoughtworks.com/radar/platforms/agent-trace)). It records *who* wrote code, not *what it was checked against*. EU AI Act Article 50 duties, applicable from 2 August 2026, target disclosure and content marking, not repo audit ([Goodwin](https://www.goodwinlaw.com/en/insights/publications/2026/08/alerts-technology-dpc-eu-ai-act-transparency-obligations-now-in-force)). Regulation is therefore a weak driver here, and an honest pitch should not lean on it.

**Why it matters.** Developers say attribution underpins trust. A "rules in force plus verdict" record complements Agent Trace instead of competing with it, and lets a reviewer answer "what was this change held to?" months later.

**Effort and gate.** 3–5 days. P0: **No**.

### B3. Check the agent's description of its change against the diff

**What it is.** Extract checkable claims from the agent's walkthrough, final message or PR description, such as "no new dependencies", "tests unchanged", "no public API changes" or "only touched `src/auth`". Compare them with Intentry's deterministic results and flag contradictions in the PR comment.

**Evidence.** All vendor documentation. Antigravity produces plans, task lists and post-change walkthroughs ([Antigravity artifact review](https://antigravity.google/docs/artifact-review.md)). Copilot's session logs "do not replace your own review and testing" ([About Copilot cloud agent](https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent)). Claude Code's plan-mode docs warn that "a shell command during planning can change files" ([Permission modes](https://code.claude.com/docs/en/permission-modes)). In every case these artifacts are agent-written prose that nothing verifies. The survey finding that 48% trust output they can easily verify, against about 7% for important decisions, describes exactly the gap a claim-versus-fact check closes ([The Register](https://www.theregister.com/software/2026/10/10/stack-overflow-survey-finds-devs-hooked-on-ai-but-not-totally-sold-on-its-judgment/5301662)).

**Why it matters.** It targets the "almost right" frustration without an LLM judge, because the facts come from deterministic checks. The weak point is claim extraction. Pattern matching will miss paraphrases, so the check should report only high-confidence contradictions.

**Effort and gate.** 3–5 days. P0: **No**, because it runs at PR time.

### B4. Alert when a model or agent upgrade lowers compliance

**What it is.** Per-rule compliance series keyed by agent, model version and position within the session, with alerts when a release shifts rates. Intentry's per-agent reports give a snapshot; the gap is the time series and the upgrade alert.

**Evidence.** McMillan's factorial study (1,650 Claude Code sessions) found that **compliance odds fell about 5.6% per additional generated function** (OR 0.944). It also found that file size and position had no detectable effect. The decay result was post hoc ([arXiv:2605.10039](https://arxiv.org/abs/2605.10039)). Tsuchida et al. found compliance varies with policy wording and with the harness/model combination ([arXiv:2611.04367](https://arxiv.org/abs/2611.04367)). Usage itself moves with model releases ([The New Stack](https://thenewstack.io/gpt-5-6-codex-user-surge/)). No vendor publishes per-rule compliance telemetry in the docs reviewed.

**Why it matters.** Teams switch models after each release. A tool that says "after the upgrade, rule R-12 compliance fell from 94% to 71%" answers a question no vendor will answer about its own model.

**Effort and gate.** About one week. P0: **No**, since it is measurement only.

### B5. Price each rule in tokens and outcomes, not just compliance

**What it is.** Extend the existing A/B holdout to record token cost and task outcome (tests pass, PR merged without rework) per rule, then recommend retiring rules that cost more than they return.

**Evidence.** Gloaguen et al. found that context files tended to *reduce* task success and **raised inference cost by more than 20%**. This was seen only at search-snippet level and is a preprint ([arXiv:2602.11988](https://arxiv.org/abs/2602.11988)). Earlier research found instruction-following degrading as instruction count grows ([IFScale, arXiv:2507.11538](https://arxiv.org/abs/2507.11538), not a coding task).

**Why it matters.** Every vendor encourages more rules, and none measures their cost. Pruning on evidence is a distinctive position, consistent with Intentry's measured promote-to-block gate.

**Effort and gate.** About one week. P0: **No** for measurement. **Gated** for any automatic pruning, because pruning changes selection.

### B6. Detect drift between instruction files that different agents read

**What it is.** Compare AGENTS.md, CLAUDE.md, `.cursor/rules`, copilot-instructions and GEMINI.md for divergence or contradiction once humans have hand-edited them after an export. This extends Intentry's write-time conflict warnings across files.

**Evidence.** The evidence is weak. Antigravity's docs warn that a root AGENTS.md can be ignored or shadowed in multi-tool repos ([Antigravity plugins](https://antigravity.google/docs/plugins?tab=cli)), and 26% of developers run automated agent workflows ([The Register](https://www.theregister.com/software/2026/10/10/stack-overflow-survey-finds-devs-hooked-on-ai-but-not-totally-sold-on-its-judgment/5301662)). **No study quantifying multi-agent repos or rule conflicts between them was found.** Treat this as a hypothesis to validate, not an established pain point.

**Effort and gate.** 3–4 days. P0: **No**, since it is a report.

### B7. Lint rule wording against what research says agents follow

**What it is.** Advisory warnings when stored rules use phrasings shown to be followed less often, starting with conditional phrasing.

**Evidence.** Tsuchida et al. found conditional phrasing followed less often than prescriptive or explanatory phrasing. Which of the latter two did better varied by harness, and absolute rates were not retrieved ([arXiv:2611.04367](https://arxiv.org/abs/2611.04367)). The nearest product feature found is Claude Code's manual `/doctor prompt-audit`, per earlier research.

**Why it matters.** It is cheap and evidence-grounded, but rests on one paper, so it should stay advisory.

**Effort and gate.** 1–2 days. P0: **No** while advisory. **Gated** if it rewrites stored rules automatically, because that changes delivered text.

**Status (2026-12-17).** Built as advice only: `intentry lint` and one-line notes on `remember`. The paper's abstract states the conditional finding without qualification; its results show it in 3 of 4 agent and model combinations (not in Qwen3-Coder-Next, where every style was below 1.5%), and the lint says "3 of 4". Nothing rewrites rules.

### B8. Verify the plan before the agent acts and the diff after

**What it is.** The Intent Ledger + Verifier direction. Before acting, the agent's declared plan (files in scope, dependencies, API changes) is checked against the rules. After acting, the diff is checked against the declared plan, flagging scope drift such as files touched outside the plan or undeclared dependencies.

**Evidence.** Every major agent now has a plan-before-act step: Claude Code plan mode, Antigravity's plan review policy, and Copilot's pre-PR refinement ([Permission modes](https://code.claude.com/docs/en/permission-modes); [Antigravity artifact review](https://antigravity.google/docs/artifact-review.md); [About Copilot cloud agent](https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent)). None of the documentation reviewed checks plans against rules or diffs against plans. Academic work on checking agent code against architectural decisions is starting ([ADR-Control, INLG 2026](https://aclanthology.org/2026.inlg-long.15.pdf), abstract-level).

**Why it matters.** It turns the plan step every vendor already ships into a contract, and it has the highest ceiling of anything here. It also captures intent and feeds rule-derived feedback into planning.

**Effort and gate.** 2–3 weeks. P0: **Gated**, consistent with the existing v3 plan.

## What not to build, and where this plan could be wrong

Some leader features should be left alone. **Model quality, cloud execution and bundled pricing** drove the adoption waves, and an add-on cannot compete on any of them. An **LLM reviewer** or a **generic memory layer** would enter crowded markets where earlier research found vendor-measured differences small and generic memory unhelpful for coding. Intentry's no-LLM design has a quieter advantage: it consumes none of the user's agent quota. That matters since Anthropic moved programmatic `claude -p` usage to a separate credit from 15 June 2026 ([The Decoder](https://the-decoder.com/claude-subscriptions-get-separate-budgets-for-programmatic-use-billed-at-full-api-prices/?cmpscreencustom=1)).

Three weaknesses in this evidence base deserve stating plainly. First, the demand signals for review and undo features are **GitHub reaction counts**, which measure visibility, not representative need. Second, the "no product does X" findings rest on the documentation reviewed under a limited call budget. Built-in code review, sandboxing details, Codex's Compliance API and Antigravity's enterprise controls were not researched, so a vendor could already have some of these capabilities. Third, Intentry's checks are structural (dependencies, tests, API, paths). The dominant developer complaint, "almost right" code, is mostly semantic, so Intentry addresses a slice of the trust problem, not the whole of it. The null result on architectural degradation from agent use ([arXiv:2606.13298](https://arxiv.org/pdf/2606.13298)) and the finding that humans edit tests more than agents both argue for marketing Intentry on traceability and cheap verification, not on claims of agent harm.

## Conclusion

The adoption data changes how Intentry should think about itself. The leaders' moat is distribution plus model quality, so Intentry's path to their level is to become **a component of every leading agent** rather than a rival destination: installed through their plugin systems, speaking their hook events and policy formats, and reporting into their telemetry pipelines. Most of that work (A1, A3, A4, A5 report mode, A7, A9 registry, and all of B1–B4 and B6) can proceed now without touching the P0 treatment arm. A smaller set (A2, A6, the A9 skill) changes the agent's environment without changing rule delivery. Those can be built but must be quarantined from study sessions. Only A10, B8 and the automatic forms of B5 and B7 truly wait for the gate.

The more durable opportunity lies in the gaps no vendor has an incentive to fill. A vendor will not publish per-rule compliance regressions caused by its own model upgrade, will not certify that its agent's walkthrough matches its diff, and will not record a portable, cross-agent verdict of which team rules a commit satisfied. Those are neutral-referee functions. With agent-started PRs past 40% and trust conditional on easy verification, the referee role, not the context-delivery role, is where an Intentry-like tool is most likely to matter, whatever the P0 study concludes.
