# P0 study kit

Everything needed to run the gate study described in [PROTOCOL.md](PROTOCOL.md).

| File | Purpose |
|---|---|
| `PROTOCOL.md` | Pre-registered design: hypotheses, arms, procedure, metrics, decision rule. Freeze it before the first session. |
| `templates/tasks.csv` | One row per task (repo, commit, reproducer, acceptance check, constraints). |
| `templates/constraints.csv` | The constraint census, with two independent labels per constraint. |
| `templates/runs.csv` | One row per session (task × arm). |
| `analyze.ts` | Run order generator and pre-registered analysis. |

## Workflow

1. Copy the templates to `data/` and delete the `EXAMPLE` rows (rows whose ID starts with `EXAMPLE` are ignored anyway).
2. Fill `constraints.csv` (census) and `tasks.csv`.
3. Freeze the protocol: `git tag p0-prereg`.
4. Generate the run order once, with the seed recorded in PROTOCOL.md §5.2:

   ```bash
   npm run study:order -- research/p0-study/data 1757164561
   ```

5. Run the sessions, filling `runs.csv` as you go.
6. Analyse:

   ```bash
   npm run study:analyze -- research/p0-study/data
   ```

The analysis prints paired differences between arms with 90% bootstrap intervals, the checkable share with a Wilson interval, Cohen's kappa, and the Gate G1 outcome (GO / EXPAND / STOP-PRODUCT / STOP-VERIFIER / INVALID).

`data/` holds study data only (CSV). Never commit raw chat logs or anything containing secrets or classmates' personal details.
