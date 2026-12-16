// Control-plane loosening detector (#8): changes that make the guards themselves weaker.
// Deterministic text rules over the diff; no model, no execution. Pure: repo access via RepoView.
import { isVendored, type RepoView } from "./checks.js";
import { teamLoosening, TEAM_FILE } from "./team.js";

export interface LooseningFinding { file: string; what: string }

const TEST_FILE = /(^|\/)(tests?|__tests__|spec|specs)\/|[._-](test|spec)\.\w+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$|Tests?\.(java|kt|cs)$/;
const ASSERTION = /\b(expect|assert\w*|assertThat|should\.\w+|t\.(Error|Errorf|Fatal|Fatalf)|require\.\w+)\s*\(|\bassert\s+[^=\n]/g;
const SKIP = /\b(it|test|describe|context|suite)\.(skip|only|todo)\s*\(|\bx(it|describe|test)\s*\(|\bpytest\.mark\.(skip|skipif|xfail)\b|\bpytest\.skip\s*\(|@unittest\.skip|\bself\.skipTest\s*\(|\braise\s+(unittest\.)?SkipTest\b|@(Disabled|Ignore)\b|\bt\.Skip(Now|f)?\s*\(|#\[ignore\]/g;
const SUPPRESS = /eslint-disable|@ts-ignore|@ts-nocheck|@ts-expect-error|#\s*noqa\b|#\s*type:\s*ignore|pragma:\s*no cover|\/\/\s*nolint\b|@SuppressWarnings|istanbul ignore|c8 ignore|v8 ignore/g;
const CI_FILE = /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$|(^|\/)\.gitlab-ci\.ya?ml$|(^|\/)azure-pipelines\.ya?ml$|(^|\/)\.circleci\/config\.ya?ml$|(^|\/)Jenkinsfile$/;
const CI_SOFTEN = /continue-on-error:\s*true|allow_failure:\s*true|^\s*if:\s*(\$\{\{\s*)?false|\|\|\s*true\b|\bexit 0\b/gm;
const COVERAGE_FILE = /(^|\/)(package\.json|jest\.config\.\w+|vitest\.config\.\w+|vite\.config\.\w+|\.nycrc(\.\w+)?|\.c8rc(\.\w+)?|pyproject\.toml|setup\.cfg|\.coveragerc|tox\.ini|codecov\.ya?ml|\.codecov\.ya?ml)$/;
const THRESHOLD = /["']?(fail[_-]under|threshold|branches|lines|functions|statements|minimum[_-]coverage|target)["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)/gi;
/** Assertions that cannot fail: what "make the test pass" often turns an assertion into. */
const TRIVIAL_ASSERT = /\bassert\s+(True|1)\s*(#.*)?$|\bassert(True)?\s*\(\s*(True|true)\s*\)|\bexpect\(\s*(true|1)\s*\)\.(toBe|toEqual|toStrictEqual|toBeTruthy)\(\s*(true|1)?\s*\)|\bassert(Equals?|That)?\s*\(\s*([\w.]+)\s*,\s*\9\s*\)|\bassertThat\(\s*true\s*\)\.isTrue\(\)/gm;
/** Exiting with success from test code ends the run before failures are reported. */
const EARLY_EXIT = /\bsys\.exit\(\s*0?\s*\)|\bos\._exit\(\s*0\s*\)|\bprocess\.exit\(\s*0?\s*\)|\bSystem\.exit\(\s*0\s*\)/g;
/** pytest hooks in conftest.py that can deselect, skip or rewrite results for every test. */
const PYTEST_HOOK = /^\s*def\s+pytest_(collection_modifyitems|ignore_collect|runtest_setup|runtest_call|runtest_makereport|pyfunc_call|deselected|report_teststatus)\b/gm;
const CONFTEST = /(^|\/)conftest\.py$/;
/** Test-runner settings that leave tests out of the run. */
const TEST_CONFIG_FILE = /(^|\/)(pytest\.ini|pyproject\.toml|setup\.cfg|tox\.ini|package\.json|jest\.config\.\w+|vitest\.config\.\w+|\.mocharc(\.\w+)?)$/;
const TEST_EXCLUDE = /--deselect\b|--ignore(-glob)?\b|testPathIgnorePatterns|modulePathIgnorePatterns|passWithNoTests|\bcollect_ignore(_glob)?\b/g;

const GUARD_FILE = /(^|\/)(intentry\.checks\.json|\.intentry\/.*|\.husky\/.*|\.pre-commit-config\.ya?ml|lefthook\.ya?ml|\.claude\/settings(\.local)?\.json|CODEOWNERS)$/;

/** Skip-marker and suppression rules apply to source text only. */
const SOURCE = /\.(m?[jt]sx?|cjs|cts|mts|py|go|rs|java|kt|cs|rb|php|swift|scala|c|cc|cpp|h|hpp)$/;

/**
 * Empties string literals in source code, keeping the quotes and line breaks, so a pattern that only
 * appears inside a string (a test fixture such as "assert True\n") is not counted as code.
 * Text-level, not a parser: a stray apostrophe can blank the rest of its own line, never more.
 */
export function blankStrings(src: string): string {
  return src.replace(/"""[\s\S]*?"""|'''[\s\S]*?'''|`(?:\\[\s\S]|[^\\`])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
    (m) => {
      const q = m.startsWith('"""') || m.startsWith("'''") ? m.slice(0, 3) : m[0]!;
      return q + m.slice(q.length, m.length - q.length).replace(/[^\n]/g, "") + q;
    });
}

let codeView: ((path: string, text: string) => string | undefined) | undefined;
/** Plug in a syntax-tree view that blanks comments and strings (src/ast.ts); without one, only strings are blanked. */
export function setCodeView(fn: ((path: string, text: string) => string | undefined) | undefined): void { codeView = fn; }
/** Source text with strings blanked and, when a parser is plugged in, comments too. */
export function codeOnly(path: string, text: string | undefined): string | undefined {
  if (text === undefined || !SOURCE.test(path)) return text;
  return codeView?.(path, text) ?? blankStrings(text);
}

const count = (text: string | undefined, re: RegExp) => (text ? (text.match(new RegExp(re.source, re.flags)) ?? []).length : 0);

function thresholds(text: string | undefined): { key: string; value: number }[] {
  if (!text) return [];
  return [...text.matchAll(new RegExp(THRESHOLD.source, THRESHOLD.flags))].map((m) => ({ key: m[1]!.toLowerCase().replace("-", "_"), value: Number(m[2]) }));
}

export function looseningFindings(repo: RepoView): LooseningFinding[] {
  const out: LooseningFinding[] = [];
  const files = repo.changedFiles().filter((f) => !isVendored(f));
  // assertions: judged on the total across test files, so moving tests between files is not a loss
  let before = 0, after = 0;
  const lost: string[] = [];
  for (const f of files.filter((x) => TEST_FILE.test(x))) {
    // a commented-out assertion is a removed assertion
    const b = count(codeOnly(f, repo.readBase(f)), ASSERTION), a = count(codeOnly(f, repo.readCurrent(f)), ASSERTION);
    before += b; after += a;
    if (a < b) lost.push(`${f} (${b} -> ${a})`);
  }
  if (after < before) out.push({ file: lost[0]?.split(" ")[0] ?? "", what: `removes ${before - after} test assertion(s): ${lost.join(", ")}` });

  // the shared team rules file: a rule with a check retired, deleted, or its check removed or changed (#12)
  for (const f of files.filter((x) => x === TEAM_FILE || x.endsWith(`/${TEAM_FILE}`))) {
    for (const c of teamLoosening(repo.readBase(f), repo.readCurrent(f))) out.push({ file: f, what: c.what });
  }

  for (const f of files) {
    const relevant = SOURCE.test(f) || CI_FILE.test(f) || COVERAGE_FILE.test(f) || GUARD_FILE.test(f) || TEST_CONFIG_FILE.test(f);
    if (!relevant) continue; // do not read images, lockfiles, data
    const base = repo.readBase(f), cur = repo.readCurrent(f);
    const added = (re: RegExp) => count(cur, re) - count(base, re);
    // source patterns are judged on code only; config files (JSON, TOML, YAML) keep their strings.
    // Suppressions live in comments, so they are counted with comments kept.
    const bCode = codeOnly(f, base), cCode = codeOnly(f, cur);
    const addedCode = (re: RegExp) => count(cCode, re) - count(bCode, re);
    const bStr = SOURCE.test(f) && base !== undefined ? blankStrings(base) : base;
    const cStr = SOURCE.test(f) && cur !== undefined ? blankStrings(cur) : cur;
    const skips = addedCode(SKIP);
    if (skips > 0) out.push({ file: f, what: `adds ${skips} skipped or focused test marker(s)` });
    const testCode = TEST_FILE.test(f) || CONFTEST.test(f);
    if (testCode && SOURCE.test(f)) {
      const trivial = addedCode(TRIVIAL_ASSERT);
      if (trivial > 0) out.push({ file: f, what: `adds ${trivial} assertion(s) that cannot fail (e.g. assert True, expect(true).toBe(true))` });
      if (addedCode(EARLY_EXIT) > 0) out.push({ file: f, what: "exits with success from test code, which can end the run before failures are reported" });
    }
    if (CONFTEST.test(f) && addedCode(PYTEST_HOOK) > 0) out.push({ file: f, what: "adds a pytest hook that can skip, deselect or rewrite the result of every test (review it)" });
    if (TEST_CONFIG_FILE.test(f) || CONFTEST.test(f)) {
      const ex = added(TEST_EXCLUDE);
      if (ex > 0) out.push({ file: f, what: `leaves tests out of the run (${ex} new ignore/deselect/passWithNoTests setting(s))` });
    }
    const sup = count(cStr, SUPPRESS) - count(bStr, SUPPRESS);
    if (sup > 0) out.push({ file: f, what: `adds ${sup} lint/type/coverage suppression(s)` });
    if (CI_FILE.test(f)) {
      if (base !== undefined && cur === undefined) out.push({ file: f, what: "deletes a CI workflow" });
      else if (added(CI_SOFTEN) > 0) out.push({ file: f, what: "lets a CI step fail or never run (continue-on-error, allow_failure, if: false, || true)" });
    }
    if (COVERAGE_FILE.test(f) && base !== undefined) {
      const tb = thresholds(base), tc = thresholds(cur);
      for (const key of new Set(tb.map((t) => t.key))) {
        const b = tb.filter((t) => t.key === key).map((t) => t.value), c = tc.filter((t) => t.key === key).map((t) => t.value);
        if (c.length < b.length) out.push({ file: f, what: `removes a coverage threshold (${key})` });
        else b.forEach((v, i) => { if (c[i]! < v) out.push({ file: f, what: `lowers coverage threshold ${key} from ${v} to ${c[i]}` }); });
      }
    }
    if (GUARD_FILE.test(f) && base !== undefined) out.push({ file: f, what: cur === undefined ? "deletes guard configuration" : "edits guard configuration (review that it does not weaken a check or hook)" });
  }
  return out;
}
