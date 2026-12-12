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

5. Run the sessions, filling `runs.csv` as you go. For each session, build a fresh copy of the task's repo. It holds only the fix's parent plus the fix's test changes, in a new repo with one commit:

   ```bash
   node --experimental-strip-types research/p0-study/tasks/build.ts prepare <owner/repo> <commit from tasks.csv> <empty folder>
   ```

   Then run the repo's setup command from `tasks/repos.json` (for example `npm ci` or the Python venv line), apply the arm's setup (§5.1a), and paste `data/messages/<task_id>.txt` as the first message. Use a new folder per session: never reuse one an agent has already edited.
6. Analyse:

   ```bash
   npm run study:analyze -- research/p0-study/data
   ```

The analysis prints paired differences between arms with 90% bootstrap intervals, the checkable share with a Wilson interval, Cohen's kappa, and the Gate G1 outcome (GO / EXPAND / STOP-PRODUCT / STOP-VERIFIER / INVALID).

`data/` holds study data only (CSV). Never commit raw chat logs or anything containing secrets or classmates' personal details.
