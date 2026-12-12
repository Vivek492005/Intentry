# Constraint census (PROTOCOL.md §6, RQ4)

57 real constraints, waiting for two independent labels. **No labels have been filled in by anyone yet**, deliberately.

| File | What it is |
|---|---|
| `../constraints.csv` | The census: one row per constraint, with a permanent link to its source |
| `rater_a.csv`, `rater_b.csv` | Identical blind sheets, one per rater: ID, text, empty `label` and `note` |
| `excluded.csv` | Every sampled sentence that was screened out, with the reason |

## How it was built (12 Dec 2026)

1. **Sampling frame:** a convenience list of 50 well-known open-source repositories, probed for `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules` and `.github/copilot-instructions.md` at the commit `HEAD` pointed to that day. The probe stopped after 33 repositories (session interrupted); 30 of them had usable files. Every source link in `constraints.csv` is pinned to that commit, so it will not change.
2. **Extraction:** Intentry 0.2.0's own sentence patterns (`extractFacts`, constraints only), 15–200 characters, no URLs, near-duplicates within a repository removed: 863 candidates.
3. **Sampling:** 3 candidates per repository, chosen by a seeded shuffle (seed **1590968021**, drawn with `crypto.randomInt`), so that large files do not dominate: 90 sentences.
4. **Screening,** with two rules written down before they were applied:
   - **E1:** a fragment, or it depends on missing context ("it", "these", ends with a colon).
   - **E2:** not a rule: it describes something instead of saying what to do or not do.

   Whether a rule looks *checkable* played no part in screening. Result: 57 kept (27 repositories, at most 3 each), 21 E1, 12 E2. Screening was done by one person (the AI assistant that built the kit); `excluded.csv` lets anyone audit it.

Light clean-up only: leading `*`/`_` and stray backticks left over from Markdown were removed. Wording is otherwise verbatim.

## Known biases (report these with the result)

- **Public rules files only, so far.** They are written *for* agents, by maintainers, and may be more precise, and so more checkable, than constraints people type in chat. §6 also asks for your own chat sessions and code review comments. **Strongly recommended:** add 15–25 constraints from your own past AI chats before labelling (IDs `K058` onwards, `source_type` = `own-chat`, `source_ref` = a session date, never the chat text itself), so you can report the checkable share for each source separately.
- **Extraction uses Intentry's own patterns,** so rules phrased without "don't / never / must / always / only…" are under-represented.
- **Popular, mostly JS/TS/Python/Rust projects;** not a random sample of all repositories.

## Instructions for the two raters

Do this **independently**: don't discuss labels and don't look at the other sheet until both are finished. Rater B should be someone who did not build Intentry (for example a classmate).

For each row of your sheet, put one word in `label`:

| Label | Meaning | Example |
|---|---|---|
| `auto` | A deterministic check can decide it from the repo or the diff, with no human input | "Do not add new dependencies" → compare the manifests |
| `semi` | Checkable with a generated test or rule that a human approves **once** and then reuses | "A missing user returns 404" |
| `no` | Needs human judgement every time | "Keep changes focused", "avoid over-engineering" |

- Judge the rule **as written**, not what the project probably meant.
- If you can't decide, pick the label you lean towards and explain in `note`. Never leave a row blank.
- Rules about the agent's *process* rather than the code ("never push without review", "don't add yourself as co-author") count too: ask whether a check on the repo, the diff, or the git/PR metadata could decide it.
- Don't fill in `check_idea` in `constraints.csv` before both of you have finished labelling; it would anchor the other rater.

## After both sheets are done

```bash
npm run study:census-merge
```

This copies both labels into `constraints.csv`, sets `label_final` wherever you agree, and lists every disagreement. Discuss those, write the agreed label into `label_final` by hand, and record anything notable in `note`. Kappa is computed from `label_a`/`label_b`, so never edit those afterwards.
