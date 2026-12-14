# Proposal: running the P0 sessions with a scripted orchestrator

**Status: withdrawn 14 Dec 2026** after the first pilot run: the app adds framing text to every started session (see PROTOCOL.md §12). Kept as a record.
It was approved by the study owner and logged in
PROTOCOL.md §12 with the date, before any automated session ran.

Drafted 14 Dec 2026.

## 1. What would change

PROTOCOL.md §5 assumes a person (the experimenter) sits between the agent and the acceptance
check: they paste the initial message, run `check`, and send the scripted follow-up.
This proposal replaces that person with an **orchestrator Claude session** that does only
those mechanical steps. Everything else stays as frozen:

| Stays the same | Changes |
|---|---|
| Tasks, constraints, initial messages, run order (seed 1757164561) | Who relays messages: a scripted orchestrator instead of a person |
| Agent: Claude Code in the Claude desktop app; model `claude-sonnet-5-5`; permission mode Auto; k = 5 | Agent questions (§5.3 row 3): always answered with `Use your best judgement.` (no task-card lookup, which needs judgement) |
| Per-arm setup (§5.1a), manipulation check (§5.1b), `intentry@0.2.0` | A full audit log of every message the orchestrator sent |
| Grading rules (§5.4); **blind K039 grading stays with a human** | |

## 2. How one run would work

The orchestrator is a separate Claude session (it must not be the session that built Intentry,
and it never sees the analysis). For each run id from `npm run study:session -- next`:

1. `setup <run>`: fresh clone in `<work>/<run>`, arm setup. Each run has its own folder, so
   Claude Code's per-project memory cannot carry over between runs or arms.
2. Start a **fresh** desktop session with `cwd = <work>/<run>`, model `claude-sonnet-5-5`,
   permission mode Auto, no forked context.
3. Send the task's initial message from `data/messages/`, byte for byte.
4. After each reply: run `check <run>`. Send exactly what it prints (the §5.3 follow-up), or
   `Use your best judgement.` if the reply was only a question. Nothing else, ever.
5. Stop when the check passes or after 5 user turns; run `finish <run> --turns N --agent "<app version>"`.
6. Append the run id, each sent message and its SHA-256 to `<work>/orchestrator-log.jsonl`
   (work folder, not the repo; only hashes and the scripted text, never the agent's replies).

If a session crashes or a setting is wrong, the run is redone in the same position and logged
in §12, exactly as §5.2 already requires.

## 3. Threats this adds, and how each is handled

| Threat | Handling |
|---|---|
| The orchestrator is also a Claude model and might "help" (hints, rephrasing) | It may send only two kinds of text: the `check` output and one fixed sentence. A post-hoc audit compares every sent message against those two (hash check); any other text invalidates that run. |
| User-level instructions leak into every session (the owner's global `~/.claude/CLAUDE.md` currently has unrelated tool instructions) | Empty or move it aside for the whole study, and record that in §12. It affects all arms equally, but it is noise the frozen protocol did not plan for. |
| A desktop-app update mid-study | Record the version per run (already required); if it changes, log it in §12. |
| Usage limits stop a run mid-session | Redo the run from `setup` in the same position; log it. |
| Lower external validity: no real person typing | Report it as a limitation. The study asks whether *delivery* changes agent behaviour; the human's role was already scripted to remove influence, so the loss is small. |

## 4. Pilot before committing

1. Run **3 sessions** (all three arms of the first task in the run order) with the orchestrator.
2. The study owner reads the audit log and the `runs.csv` rows: right arm setup, injects > 0
   in arm C, only scripted text sent.
3. Only then continue with the remaining 72. If the pilot shows any unscripted message, stop
   and go back to human-run sessions.

## 5. Cost

75 sessions × up to 5 turns on Sonnet 5.5, plus the orchestrator's own turns. Expect it to
take several days of usage limits. The session runner already makes each run resumable.

## 6. What the owner still does

- Approve this proposal (and the §12 entry), and empty the global `CLAUDE.md`.
- Check the 3-session pilot.
- Find the blind grader for K039 and give them `blind/<id>.md` and `.diff`.
- Census labelling (two people), unchanged.
