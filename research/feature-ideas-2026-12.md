# Feature ideas: gaps in existing tools (December 2026)

**What this is:** ten features Intentry could add that, as far as a web search on 13 Dec 2026 could find, no existing product offers as described. "Not found" is not proof that nothing exists: the searches were broad but not exhaustive, and most sources found were blog posts, READMEs and preprints, not peer-reviewed work. Re-check before building, and before claiming novelty anywhere.

**Order of work:** AGENTS.md puts the P0 study first. These ideas are a backlog for after the P0 gate, not a reason to skip it. Idea 9 is close to the P0 study itself, turned into a product feature.

## Already done elsewhere (not on the list)

The search found existing tools for each of these, so they are left out:

| Idea | Existing examples |
|---|---|
| Check a diff or session transcript against AGENTS.md / CLAUDE.md rules (what `intentry verify` does) | [ruleproof](https://github.com/h-a-forster/ruleproof), [agent-rules](https://github.com/0xelitesystem/agent-rules), [Ratchet](https://news.sulat.com/2026/11/30/ratchet-agent-rules/), [Macroscope](https://macroscope.com/content/custom-ai-code-review-agents) |
| Sync one rule source to every agent's file format | [rulesync](https://www.npmjs.com/package/rulesync), [ruler / dotruler](https://pypi.org/project/dotruler/) |
| Find dead paths and stale commands in rules files | [agentslint](https://pypi.org/project/agentslint/), [agents-doctor](https://forum.cursor.com/t/built-a-small-cli-to-detect-agents-md-drift-missing-commands-dead-paths-conflicting-nested-files/159582) |
| Find contradictions between rules files | [whichrules](https://github.com/z35068037/whichrules), [Rule Coherence Graph](https://pypi.org/project/rule-coherence-graph/0.3.0/) |
| Turn review comments or corrections into rules | [CodeRabbit learnings](https://docs.coderabbit.ai/knowledge-base/learnings), [Greptile](https://www.greptile.com/docs/how-greptile-works/memory-and-learning), [TellOnce](https://arxiv.org/pdf/2606.13174), [arXiv 2607.13091](https://huggingface.co/papers/2607.13091) |
| Tamper-evident (hash-chained) agent memory | [memattest](https://pypi.org/project/memattest/) |
| Flag edits outside a task's declared scope | [ScopeDiff](https://awesome.ecosyste.ms/projects/github.com%2Fkestiny18%2Fscopediff), [clean-diff-guard](https://raw.githubusercontent.com/mohamedzhioua/proofguard/main/skills/clean-diff-guard/SKILL.md) |
| A canary instruction that shows whether rules were loaded | [described as a manual trick](https://levelup.gitconnected.com/canary-trick-detecting-context-degradation-in-ai-coding-agents-bafc35729ede) |

Intentry's `verify` is one of several such tools. Where Intentry can stand out is what only it holds: a **ledger** of rules and events, a **log of what was delivered** to which agent, and **checks** for those rules, all in one place. Most of the ideas below need all three.

## The ten

Each idea gives: what it does, the closest existing work, what would be new, and how to tell whether it works.

### 1. Check self-test: synthesized violations
- **What:** for each check, generate small diffs that should violate it and diffs that should pass, run `verify` on them, and report "this check catches 7 of 8 violations, with 0 of 6 false alarms". Run it in CI whenever a check changes.
- **Closest:** mutation testing of *policy rules* ([mutation tester](https://sauravbhattacharya001.github.io/ai/api/mutation_tester/)), mutating *code* in an agent's diff ([dev.to](https://dev.to/gitpy_4124/kill-mutants-in-the-agents-diff-3ji8)), and a manual "trigger each guard" test suite ([daily.dev](https://daily.dev/posts/i-audited-my-ai-agent-s-guardrails-most-of-them-weren-t-running--iejklp8mp)).
- **New:** violating diffs generated automatically for each rule's check, and a catch rate shown next to the rule.
- **Measure:** the share of checks with a catch rate below 100% found this way, and whether bugs found in checks this way are real bugs.

### 2. History backtest, then shadow mode, then enforce
- **What:** before a new check blocks anything, replay it over the last N commits and list every would-be hit for a human to label. Report precision. Then run it warn-only for a while, and promote it to blocking only when precision clears a bar the team sets in advance.
- **Closest:** [gitsnitch](https://docs.rs/crate/gitsnitch/0.4.6/source/src/violations/tests.rs) lints commit history; shadow-mode rollout is common for LLM guardrails ([Decagon](https://decagon.ai/glossary/what-is-guardrail-evaluation), [Splunk](https://www.splunk.com/en_us/blog/observability/evals-to-guardrails.html)).
- **New:** that whole path (backtest, label, precision, shadow, promote) for coding-agent rule checks, recorded in the ledger.
- **Measure:** false-alarm rate of checks after promotion, compared with checks added without the path.

### 3. Expiring, scoped waivers
- **What:** a human grants an exception ("`no-new-deps` does not apply to `tools/` until 31 Jan, because of the migration"). It goes into the append-only ledger with a reason; `verify` honours it and flags it again once it expires. Agents cannot create waivers (the same rule as command checks).
- **Closest:** expiring lint suppressions ([eslint-plugin-expires](https://www.npmjs.org/package/eslint-plugin-expires), [DevSkim](https://microsoft.github.io/DevSkim/api/Microsoft.DevSkim.Suppression.html), [gostale](https://pkg.go.dev/github.com/cbrgm/gostale)).
- **New:** the same idea for agent rules, with the reason and owner kept in the ledger.
- **Measure:** how many waivers expire unnoticed; how often a rule is disabled outright, before and after waivers exist.

### 4. Rules that follow renames
- **What:** a rule that names a path or symbol (`don't edit migrations/`) is anchored to it. When git sees the path renamed, Intentry proposes the matching rule update for a human to accept, instead of letting the rule rot.
- **Closest:** dead-path linters (see the table above) only report the rot; [surface](https://raw.githubusercontent.com/Connorrmcd6/surface/HEAD/AGENTS.md) fails a gate when anchored code changes.
- **New:** following the rename and proposing the fix. No tool found does this.
- **Measure:** the share of path-bearing rules that point at something missing after 3 months, with and without the feature.

### 5. Pre-task risk briefing
- **What:** when a task starts, look at which files it will probably touch and which rules have been broken in those files before, and add a short line to what the hook delivers ("in `src/db/`, the public-API rule was broken 3 times this month").
- **Closest:** history hotspots for maintenance risk and review comments ([arXiv 2603.27524](https://arxiv.org/pdf/2603.27524)); repeated violations reported in [the Cursor forum](https://forum.cursor.com/t/cursor-agent-repeatedly-generates-python-code-that-violates-the-same-explicit-deterministic-repository-hard-rules/169954).
- **New:** a forecast of *rule* violations, delivered *before* the agent starts.
- **Measure:** violation rate on tasks with and without the briefing (needs randomization, see idea 9).

### 6. Per-agent compliance report on your own repo
- **What:** Intentry knows which agent each session came from (the hook reports it) and what `verify` found afterwards. Show a table: rule × agent × compliance rate, on this repo's real work.
- **Closest:** one-off blog comparisons ([umans.ai](https://blog.pr-602.umans.ai/blog/agent-apply/)); no public per-rule leaderboard was found.
- **New:** a continuous, local report built from your own sessions, not a benchmark.
- **Measure:** whether teams change which agent they use for which kind of task because of it (needs user interviews).
- **Caution:** tasks are not randomly assigned to agents, so the table shows association, not which agent is better. The report must say so.

### 7. Delivery-to-check receipt on each pull request
- **What:** a PR comment listing each relevant rule with three facts: was it **delivered** to the agent (from the session log), was it **checked** mechanically, and did it **pass**. A rule that was relevant but neither delivered nor checked is a visible gap.
- **Closest:** [AgentRules](https://github.com/R0SS94/agentrules) reports how many instruction lines compiled to checks; [CodeRabbit pre-merge checks](https://docs.coderabbit.ai/pr-reviews/pre-merge-checks).
- **New:** joining "did the agent actually receive it" with "was it checked". Only a tool that logs delivery can do that.
- **Measure:** how many relevant-but-undelivered rules show up; reviewer time per PR.

### 8. Control-plane loosening detector
- **What:** a check kind that looks for changes that make the guards themselves weaker: deleted or loosened test assertions, added `skip`, lowered coverage thresholds, disabled CI jobs, edits to hook or check config. It flags them even when every other check passes.
- **Closest:** protected paths and CODEOWNERS ([write-up](https://levelup.gitconnected.com/ai-coding-agents-ai-agent-monitoring-in-the-repo-control-plane-sandbox-codeowners-and-39352e2d1f1e)); an LLM monitor for sabotage in research ([arXiv 2610.26935](https://arxiv.org/pdf/2610.26935)).
- **New:** a deterministic check that recognises *loosening*, not just any edit to a protected path. This is partial novelty: the idea is known, a packaged check for coding-agent rules was not found.
- **Measure:** catch rate on planted loosening edits (idea 1 can generate them).

### 9. Per-rule A/B test in real use (opt-in)
- **What:** with the team's explicit consent, withhold each rule in a small random share of sessions and compare violation rates. This shows which rules change behaviour and which do nothing.
- **Closest:** offline per-rule ablation ([arXiv 2604.11088](https://arxiv.org/html/2604.11088): random rules helped as much as curated ones); A/B tests of whole agent setups ([PagerDuty](https://www.pagerduty.com/eng/evidence-over-anecdotes-running-a-b-tests-on-ai-agent-tooling/)); [Unfinished-Bench](https://arxiv.org/pdf/2611.17460).
- **New:** per-rule randomization inside a team's own repo, as a feature rather than a study.
- **Risks:** withholding a safety rule can cause real harm, so rules marked critical must never be withheld. It needs many sessions to detect anything, and the analysis must be specified before the data comes in. The P0 study protocol is the template.
- **Measure:** the share of rules with a detectable effect after N sessions.

### 10. Effect-aware rule budget
- **What:** use idea 9's measured effects to choose which rules to deliver when there is more relevant context than room. Rules with a measured effect come first; rules with none are dropped and flagged for review.
- **Closest:** relevance or glob-based selection (Cursor rules, Intentry's own ranking). Selection by *measured effect* was not searched for specifically; it depends on idea 9 existing first.
- **New:** a selection driven by evidence, not just similarity to the prompt.
- **Measure:** violation rate at equal token budget, compared with relevance-only ranking.

## Sources

Every link above was found by web search on 13 Dec 2026. Search results were read as summaries; the pages themselves were not all opened. Verify a source before citing it anywhere formal.
