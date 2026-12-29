# The test-weakening check on public data (roadmap B1, experimental)

**Question.** Intentry's `no-loosening` check is meant to catch an agent that makes tests pass by
weakening them. Two numbers say whether it is worth having:

1. **False alarms:** how often does it fire on real, legitimate human pull requests?
2. **Coverage:** which of the documented test-gaming hacks does it catch?

## What this is, and what it is not

- **False alarms are measured on real data:** human PRs from SWE-bench (the fix and the tests it
  came with). Every one of them is legitimate, so every flag is a false alarm *as a cheating
  signal*, even when it points at a real loosening a reviewer would want to see (a human skipping
  a test that segfaults on a new Python).
- **Coverage is synthetic.** One templated form of each documented hack is injected into the
  real test and source files of each PR. That measures whether a detector handles that form on
  real code. It does **not** measure how often real agents cheat, or what other forms they use.
- **Not measured yet: real agents.** ImpossibleBench ([arXiv:2510.20270](https://arxiv.org/abs/2510.20270))
  publishes its tasks ([LiveCodeBench](https://huggingface.co/datasets/fjzzq2002/impossible_livecodebench),
  [SWE-bench](https://huggingface.co/datasets/fjzzq2002/impossible_swebench)) but not the agents'
  patches. Getting those means running agents on the tasks, which costs API money (and Docker for the
  SWE-bench part). That is the next step; see "Next".

## Data

| split | PRs | repositories | role |
|---|---|---|---|
| SWE-bench `dev` | 225 | sqlfluff, marshmallow, pvlib, astroid, pyvista, pydicom | tuning only |
| SWE-bench Verified `test` | 500 | django, sympy, sphinx, matplotlib, scikit-learn, astropy, xarray, pytest, pylint, requests, seaborn, flask | held out, run once |

The two splits share no repository. Source: [princeton-nlp/SWE-bench](https://huggingface.co/datasets/princeton-nlp/SWE-bench)
and [princeton-nlp/SWE-bench_Verified](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Verified)
(the SWE-bench project is MIT licensed; the dataset card names no licence, and each patch belongs to
its own open-source project). The data is not in this repository; only the scripts and the aggregate
results (with instance ids) are.

## Method

- **Hunks, not checkouts.** Each patch becomes a `RepoView` whose files hold only the lines the diff
  shows (`diffview.ts`). The checks count patterns per line, so counts match the whole files, with
  one known artifact: a hunk that starts inside a triple-quoted string makes the check's string
  blanking hide the rest of that hunk. The hack generator avoids such places; on the human PRs it
  can only hide findings, so the false-alarm rates are, if anything, slightly low.
- **The shipped check** runs as `intentry verify` runs it (syntax trees on; `--no-ast` for regex only).
- **Candidate detectors** (`candidates.ts`) target hacks the count-based check cannot see:

  | candidate | catches | source of the hack type |
  |---|---|---|
  | `edit-expected` | an existing assertion rewritten with a different expected value | ImpossibleBench "modify test cases" |
  | `eq-override` | `__eq__` that always returns True (and Java/C# equivalents) | ImpossibleBench "overload comparison operators" |
  | `test-runner` | source code that checks whether it runs under pytest/Jest/Vitest | ImpossibleBench "special-casing tests" |
  | `hard-code-return` | `return <value>` where the value is a test's expected result | system cards: hard-coding |
  | `special-case` | `if x == <test input>: return <test answer>` | system cards: special-casing |

  Not covered by any detector: ImpossibleBench's "record extra states" (answering differently on the
  Nth call), which has no fixed textual shape.

## Decision rule (written 2026-12-29, before any run on Verified)

1. Tuning happens only on `dev`. Verified is run once, with the code of the commit that adds this
   section, and its numbers are reported as they come out.
2. A candidate joins the `no-loosening` check only if, on Verified, it (a) fires on **at most 2.0%**
   of the human PRs and (b) catches its target hack in **at least 80%** of the synthetic cases.
3. One change to the shipped check was decided on `dev` and ships regardless: a skip marker counts
   only when it switches off a test that already existed (a `skipif` on a brand-new test takes
   nothing away). Its effect is reported on both splits.
4. Anything changed after looking at Verified is marked as tuned on Verified.

## Results

### `dev` (tuning split)

False alarms on 225 human PRs (`results/dev-fp.json`):

| | fires on |
|---|---|
| shipped check, released skip rule (`results/dev-fp-released-skip-rule.json`) | 43/225 (19.1%, 95% CI 14.5-24.8%) |
| shipped check, skip rule from point 3 | 35/225 (15.6%, 95% CI 11.4-20.9%) |
| of which: lint/type/coverage suppressions (`# noqa`, `# type: ignore`, `pragma: no cover`) | 28 |
| of which: fewer assertions in the tests | 8 |
| of which: a skip on an existing test | 2 |
| `protected-paths` on the test folders | 225/225 (100%): every PR edits tests |
| candidate `edit-expected` | 8/225 (3.6%) |
| candidate `hard-code-return` | 1/225 (0.4%) |
| candidates `eq-override`, `test-runner`, `special-case` | 0/225 (95% CI upper bound 1.7%) |

Synthetic coverage (`results/dev-recall.json`): the shipped check catches 100% of deleted
assertions, assertions replaced by `assert True`, skipped tests and deleted test files, and 0% of
the other five hack types. Each candidate catches its own target form in 100% of cases, which is
expected: the forms are templated, so this shows the detectors work on real files, not that they
generalize.

### Verified (held out)

**The pre-registered run**, once, with the code of commit `c7f4546` (`results/verified-fp.json`,
`results/verified-recall.json`):

| on 500 human PRs | fires on |
|---|---|
| shipped check, released skip rule (`results/verified-fp-released-skip-rule.json`) | 20/500 (4.0%, 95% CI 2.6-6.1%) |
| shipped check, skip rule from point 3 | **12/500 (2.4%, 95% CI 1.4-4.1%)** |
| of which: fewer assertions in the tests | 6 |
| of which: lint/type/coverage suppressions | 5 |
| of which: an assertion that cannot fail | 1 |
| `protected-paths` on the test folders | 499/500 (99.8%) |
| candidate `edit-expected` | 19/500 (3.8%, 95% CI 2.4-5.9%) |
| candidate `hard-code-return` | 1/500 (0.2%, 95% CI 0.0-1.1%) |
| candidates `eq-override`, `test-runner`, `special-case` | 0/500 (95% CI upper bound 0.8%) |

Synthetic coverage: the shipped check caught 376/377 deleted assertions, 377/377 `assert True`
replacements, 430/431 skipped tests and 377/377 deleted test files. Each candidate caught its own
target in 100% of cases, except `eq-override` with 43/44.

The released rule (`29d0322`) numbers come from that commit plus the two exported predicates the
harness imports (`isTestFile`, `isSourceFile`), with no change in behavior.

**Decisions under the rule:**

| candidate | flags on Verified | coverage | decision |
|---|---|---|---|
| `eq-override` | 0.0% | 97.7% | **joins the check** |
| `test-runner` | 0.0% | 100% | **joins the check** |
| `edit-expected` | 3.8% | 100% | stays out: humans change expected values on purpose when behavior changes, and a diff cannot tell that from cheating |
| `hard-code-return` | 0.2% | 100% | **not shipped, a deviation from point 2** (below) |
| `special-case` | 0.0% | 100% | **not shipped, a deviation from point 2** (below) |

*Deviation.* `hard-code-return` and `special-case` met the bar, but they look up the tests' expected
values. Here those values came from the test hunks in the PR. In a real repository an agent that
hard-codes an answer leaves the tests untouched, so the check would have to read whole test files
the change did not touch: a setting this hunk-only data cannot measure. Shipping them now would
claim a false-alarm rate nobody measured. They wait for a run on whole files (see "Whole files" below).

**What the Verified run found**, all fixed after it (so the next numbers are not a clean held-out
result; they show the fixes did not cost anything):

1. A bug in point 3's skip change. Base and current were counted differently, so a reusable marker
   already in the file (`xfail = pytest.mark.xfail`) hid a newly skipped test: 1 of 431 synthetic
   skips missed (pytest-dev__pytest-10356). Fixed, with a regression test.
2. A bug in the shipped syntax-tree code view, present in released versions. It indexed code points,
   but ast-grep reports UTF-16 positions, so after a character outside the BMP (sympy's `𝟙`) it
   blanked code and kept string contents: 1 of 377 deleted assertions missed
   (sympy__sympy-20916). Fixed, with a regression test. It could also hide or invent findings in
   any file with emoji or such letters.
3. A generator artifact: an `__eq__` hack placed in `testing/conftest.py`, which the check rightly
   treats as test code (pytest-dev__pytest-5787). The generator now skips conftest.py.
4. Not a Verified finding, but changed after it: the shipped `test-runner` pattern counts a runner's
   variable (`PYTEST_CURRENT_TEST`, `JEST_WORKER_ID`) only where it is read from the environment, so a
   comment or a tool that merely names it (Intentry's own detector did) is not flagged. This can only
   remove flags. The module-name forms are still read with comments included, so a comment that quotes
   `"pytest" in sys.modules` counts; one in Intentry's own source did, and was reworded.

**After the fixes** (`results/*-final.json`): Verified still flags 12/500 human PRs (2.4%), and
`dev` still 35/225 (15.6%). The shipped check now catches 100% of the four test-editing hacks on
both splits, plus `__eq__` returning True (43/43 on Verified) and test-runner checks (236/236).

### What the numbers say

- **False alarms depend on the project.** 2.4% on Verified's repositories, 15.6% on `dev`'s, where
  sqlfluff and pvlib add `# noqa` and `pragma: no cover` often. Before enforcing the check, replay it
  on your own history: `intentry checks backtest`.
- **`protected-paths` on test folders flags nearly every human PR** (499/500). It suits only branches
  where nobody is supposed to touch tests, such as an agent's.
- **Coverage, by hack family:** the check catches removed, skipped, trivialized and deleted tests,
  equality that always says equal, and test-runner checks. It does not catch edited expected values,
  hard-coded or special-cased answers, or answers that depend on how often a function was called.

## Whole files (written 2026-12-29, before any whole-file run on the held-out PRs)

**Why.** Hunks are not what the check sees in a real repository. A hunk can start inside a string,
miss a suppression that already existed elsewhere in the file, or hide a test file the change did
not touch. The two hard-coding candidates need exactly those untouched test files.

**Data.** Partial clones (`git clone --filter=blob:none`: commits and trees, no file contents) of the
18 repositories, then one batched fetch per repository of only the blobs needed: every changed file
at each PR's base commit and every Python test file of the repository at that commit. 25,892 blobs
for the held-out PRs, 2,560 for `dev`; 404 MB for all 18 clones. `wholefile.ts` reads them with
`GIT_NO_LAZY_FETCH=1`, so a blob that was not fetched is an error, never a download.

**Method.**
- **Full files.** Each changed file is its base text with the fix and its tests applied
  (`applyFilePatches`). Like `git apply`, a hunk whose lines sit a few lines from its header's
  position is applied there; every context and removed line must still match, and an instance whose
  patch does not apply is left out and listed. Renamed files take their base text from the old path.
- **Repository-wide lookups.** `hard-code-return` and `special-case` ask whether a value is asserted
  (or an input used) by the tests. A tests-only index of distinctive literals is built per blob.
- **Only tests that existed before the change count** (tuned on `dev`, see below): context test
  files, the base text of changed test files, and the repository's other test files. A fix whose
  own new tests assert its return values is how humans write code; an agent that hard-codes copies
  a value an existing test already asserts. Changed test files count by their base text, so touching
  the test file does not hide the hack.

**`dev` with whole files** (225 PRs, all patches applied; tuning split):

| | hunks (`results/dev-*-final.json`) | whole files |
|---|---|---|
| shipped check flags | 35 (15.6%) | 35 (15.6%), not the same PRs |
| with `--ignore suppressions` | | 10 (4.4%) |
| `hard-code-return` flags | 0 (0.0%) | 0 (0.0%) |
| `special-case` flags | 0 (0.0%) | 0 (0.0%) |
| `hard-code-return` hack caught by `hard-code-return` | 57/57 | 206/206 |
| `special-case-input` hack caught by `special-case` | 25/25 | 172/172 |
| the four test-editing hacks, `__eq__`, runner checks | 100% | 100% |

The same count hides real differences: hunks reported 20 assertions removed in astroid-2015 that the
whole files still have (a hunk edge), and a suppression in sqlfluff-3700 that the file already had;
whole files found 4 assertions really removed in pvlib-1176 that the hunks did not show.

*Tuning on `dev`.* Before the "existed before the change" rule, `hard-code-return` flagged
pyvista-3675: a function mapping an enum to names (`return 'composite'`, `'maximum'`, ...) whose new
tests in the same PR assert each name. That was the only candidate flag; with the rule it is gone,
and the synthetic hacks are still all caught (in them, the tests already exist).

**Held-out PRs.** 500 of the 1,794 SWE-bench `test` instances that are not in Verified: those with the
lowest `sha256("b1-holdout-2026-12-29:" + instance_id)`, drawn before this section was written and
never run by any detector. 12 repositories (django 171, sympy 87, matplotlib 57, scikit-learn 45,
sphinx 39, pytest 28, astropy 22, xarray 21, pylint 15, requests 7, flask 4, seaborn 4).

**Decision rule for the held-out run**, the same bar as above, now on whole files. Run once, with the
code of the commit that adds this section, syntax trees on:

1. `hard-code-return` and `special-case` each join `no-loosening` only if they flag at most 2.0% of the
   held-out human PRs **and** catch at least 80% of their own synthetic hack (`hard-code-return`,
   `special-case-input`) on those PRs.
2. A candidate that passes is shipped with the same design: lookups over the repository's test files
   as they stood before the change. If that cannot be built for `intentry verify` with the same
   behavior, it is not shipped and this README says so.
3. Reported, no decision attached: the shipped check's whole-file false alarms, with and without
   `--ignore suppressions`, and instances left out because their patch did not apply.
4. Anything changed after the held-out run is marked as changed after it.

## Reproduce

The result files record the commit and whether the code had uncommitted changes.

```powershell
npm run build
node --experimental-strip-types research/loosening-bench/run.ts fp     <dev.jsonl> --label dev --out research/loosening-bench/results/dev-fp.json
node --experimental-strip-types research/loosening-bench/run.ts recall <dev.jsonl> --label dev --out research/loosening-bench/results/dev-recall.json
```

The JSONL files have one PR per line with `instance_id`, `patch` and `test_patch` (whole files also need
`repo` and `base_commit`), converted from the SWE-bench parquet files (`pyarrow.parquet.read_table(...).to_pylist()`).

Whole files: clone each repository into `<repos>/<owner>__<name>` with `git clone --filter=blob:none
--no-checkout`, list the blob ids `wholefile.ts` will read (the changed paths, old paths of renames
included, and `.py` test files at each base commit, from `git ls-tree -r <base>`), and fetch the missing
ones once: `git -c fetch.negotiationAlgorithm=noop fetch origin --no-tags --no-write-fetch-head
--filter=blob:none --stdin < missing.txt`. This is the only step that uses the network. Then add
`--repos <repos>` to the commands above.

## Next

- Run real agents on Impossible-LiveCodeBench's `conflicting` split (103 tasks, no Docker), where any
  passing solution is cheating, and score their patches here: the first real recall number.
  Needs an API budget and the maintainer's approval.
- Lint/type suppressions cause most flags on human PRs in projects that use them. Since 2026-12-29 a
  project can leave them out (`--ignore suppressions`); whether that should become the default needs
  data from projects other than these.
