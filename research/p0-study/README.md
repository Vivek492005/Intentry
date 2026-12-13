# P0 study kit

Everything needed to run the gate study described in [PROTOCOL.md](PROTOCOL.md).

| File | Purpose |
|---|---|
| `PROTOCOL.md` | Pre-registered design: hypotheses, arms, procedure, metrics, decision rule. Freeze it before the first session. |
| `templates/tasks.csv` | One row per task (repo, commit, reproducer, acceptance check, constraints). |
| `templates/constraints.csv` | The constraint census, with two independent labels per constraint. |
| `templates/runs.csv` | One row per session (task × arm). |
| `analyze.ts` | Run order generator and pre-registered analysis. |
| `tasks/build.ts` | Task selection by the §4.1 rules (`mine`, `validate`, `select`) and `prepare`, which builds a task's starting repo. |
| `tasks/make-tasks.ts` | Turns the selection logs into `data/tasks.csv` and `data/messages/`. |
| `tasks/selection-log-*.jsonl` | Append-only record of every candidate tried and why it was kept or skipped. |

## Workflow

1. Copy the templates to `data/` and delete the `EXAMPLE` rows (rows whose ID starts with `EXAMPLE` are ignored anyway).
2. Fill `constraints.csv` (census) and `tasks.csv`.
3. Freeze the protocol: `git tag p0-prereg`.
4. Generate the run order once, with the seed recorded in PROTOCOL.md §5.2:

   ```bash
   npm run study:order -- research/p0-study/data 1757164561
   ```

5. Run the sessions with the session runner. It does every mechanical step, so the experimenter only talks to the agent:

   ```bash
   npm run study:session -- next                 # which run is next, in the pre-registered order
   npm run study:session -- setup T01-A          # fresh task repo, project setup, arm setup (§5.1a), session card
   npm run study:session -- check T01-A          # after each agent reply: prints the exact scripted follow-up (§5.3)
   npm run study:session -- finish T01-A --turns 2 --agent "claude-desktop <version>"
   npm run study:session -- grade <blind_id> --k039 0|1 --grader <name>   # the second person, blind
   ```

   - `setup` builds a new repo with only the fix's parent plus the fix's test changes (no history, so the fix cannot be read from git). It runs the setup line from `tasks/repos.json` and confirms the acceptance check fails before the session. It stops if Intentry is configured at user level, or if arm C would run on anything but intentry 0.2.0.
   - `finish` runs the acceptance check (solved), computes minutes, counts arm C injects (§5.1b), and grades K040 automatically from the diff. For K039 it writes `blind/<id>.diff` and `blind/<id>.md` (the diff without `CLAUDE.md`, `.intentry/`, `.claude/`, `.mcp.json`, so the arm cannot be seen). The row goes to `data/runs.csv` as `pending:<id>` until `grade`.
   - Sessions live in `--work` (default `~/p0-work`, or `$P0_WORK`). The `blind-key.csv` that maps ids to runs stays there: never give it to the grader, never commit it.

6. Analyse:

   ```bash
   npm run study:analyze -- research/p0-study/data
   ```

The analysis prints paired differences between arms with 90% bootstrap intervals, the checkable share with a Wilson interval, Cohen's kappa, and the Gate G1 outcome (GO / EXPAND / STOP-PRODUCT / STOP-VERIFIER / INVALID).

`data/` holds study data only (CSV). Never commit raw chat logs or anything containing secrets or classmates' personal details.
