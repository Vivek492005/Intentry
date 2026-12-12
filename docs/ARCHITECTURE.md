# Architecture

```
CLI / MCP / Hook  ->  core.compile()
                         redact -> parseError -> routeMode -> gate
                         rescue? -> deterministic summarizer (no LLM)
                         else   -> selectContext (relevance gate, dedupe, MMR-ish, decay, pins)
                                 -> candidates (templates) [+ LLM if configured]
                                 -> verify (intent containment, grounded ids, redact) -> rank
store.json (atomic, 0600)  <-  remember / feedback
```
Key files: `src/core/{redact,errors,gate,select,rescue,templates,provider,compiler,store,export}.ts`.

Selection score: `alpha*sim + beta*recency + gamma*importance + delta*outcome - mu*stale`, minus `lambda*redundancy`; non-pinned items need `sim >= 0.08` unless importance >= 0.85; items with cosine >= 0.9 to a chosen item are skipped. Greedy by `net/sqrt(tokens)` under a token budget.
