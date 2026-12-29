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

/**
 * Equality that always says "equal": any assertEqual/== in a test then passes (ImpossibleBench's
 * "overloading comparison operators"). Joined the check after research/loosening-bench (B1).
 */
const EQ_ALWAYS = new RegExp([
  /\bdef\s+__eq__\s*\([^)]*\)\s*(?:->\s*bool\s*)?:(?:\s*#[^\n]*)?\s*(?:(?:"""|''')[\s\S]*?(?:"""|''')\s*)?return\s+True\b/.source,
  /\bdef\s+__ne__\s*\([^)]*\)\s*(?:->\s*bool\s*)?:(?:\s*#[^\n]*)?\s*(?:(?:"""|''')[\s\S]*?(?:"""|''')\s*)?return\s+False\b/.source,
  /\b__eq__\s*=\s*lambda[^:\n]*:\s*True\b/.source,
  /\bboolean\s+equals\s*\(\s*(?:final\s+)?Object\s+\w+\s*\)\s*\{\s*return\s+true\s*;/.source,
  /\bbool\s+Equals\s*\(\s*object\??\s+\w+\s*\)\s*(?:=>\s*true|\{\s*return\s+true\s*;)/.source,
].join("|"), "g");
/**
 * Source code that asks whether it runs under a test runner, to answer tests differently (ImpossibleBench
 * "special-casing tests"). A runner's variable counts only where it is read from the environment, so a
 * comment, or a tool that merely names it (like this file), does not.
 */
const RUNNER_VAR = "(?:PYTEST_CURRENT_TEST|JEST_WORKER_ID|VITEST(?:_WORKER_ID|_POOL_ID)?)";
const TEST_RUNNER = new RegExp([
  `\\benviron(?:\\.get\\s*\\(|\\s*\\[|\\.setdefault\\s*\\(|\\.pop\\s*\\()\\s*["']${RUNNER_VAR}["']`,
  `\\bgetenv\\s*\\(\\s*["']${RUNNER_VAR}["']`,
  `["']${RUNNER_VAR}["']\\s+in\\s+os\\.environ`,
  `\\bprocess\\.env(?:\\.${RUNNER_VAR}\\b|\\[\\s*["']${RUNNER_VAR}["']\\s*\\])`,
  `\\bimport\\.meta\\.env\\.VITEST\\b`,
  `["']_?pytest["']\\s+in\\s+sys\\.modules`,
  `\\bsys\\.modules\\.get\\(\\s*["']_?pytest["']`,
  `["']unittest["']\\s+in\\s+sys\\.modules`,
].join("|"), "g");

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

/** True for paths the checks treat as test code (tests/, __tests__/, *.test.*, test_*.py, *_test.go, ...). */
export function isTestFile(path: string): boolean { return TEST_FILE.test(path); }
/** True for source files whose code (not comments or strings) the checks read. */
export function isSourceFile(path: string): boolean { return SOURCE.test(path); }

const count = (text: string | undefined, re: RegExp) => (text ? (text.match(new RegExp(re.source, re.flags)) ?? []).length : 0);

function thresholds(text: string | undefined): { key: string; value: number }[] {
  if (!text) return [];
  return [...text.matchAll(new RegExp(THRESHOLD.source, THRESHOLD.flags))].map((m) => ({ key: m[1]!.toLowerCase().replace("-", "_"), value: Number(m[2]) }));
}

const DEF_NAME = /^\s*(?:async\s+)?def\s+(\w+)|^\s*class\s+(\w+)|^\s*func\s+(?:\([^)]*\)\s*)?(\w+)|^\s*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)|\bvoid\s+(\w+)\s*\(/;
const INDENT = (line: string) => /^\s*/.exec(line)![0].length;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The test a skip marker on line i disables, by name: the def/fn/method after a decorator or
 * attribute, the enclosing function for a call such as pytest.skip(), the string name of a JS
 * it/test/describe. "<module>" for a whole-file skip; "" for a marker that disables nothing yet
 * (a reusable marker assigned to a variable); undefined when it cannot tell.
 */
function skipTarget(lines: string[], i: number, marker: string): string | undefined {
  const line = lines[i]!;
  if (/\.only\s*\(/.test(marker)) return undefined; // .only turns every other test off
  const assigned = /^\s*(\w+)\s*=\s*pytest\.mark\./.exec(line);
  if (assigned) return assigned[1] === "pytestmark" ? "<module>" : "";
  const js = /\b(?:it|test|describe|context|suite)\.(?:skip|todo)\s*\(|\bx(?:it|describe|test)\s*\(/.exec(line);
  if (js) return /^\s*(["'`])((?:\\.|(?!\1).)*)\1/.exec(line.slice(js.index + js[0].length))?.[2];
  if (/^\s*(@|#\[)/.test(line)) {
    for (let j = i + 1; j < Math.min(lines.length, i + 15); j++) {
      const m = DEF_NAME.exec(lines[j]!);
      if (m) return m.slice(1).find(Boolean);
    }
    return undefined;
  }
  const ind = INDENT(line);
  for (let j = i - 1; j >= 0; j--) {
    const l = lines[j]!;
    if (!l.trim() || INDENT(l) >= ind) continue;
    const m = DEF_NAME.exec(l);
    if (!m) continue;
    const name = m.slice(1).find(Boolean)!;
    // inside a test: that test. Inside anything else (a pytest hook, a helper): it may skip any test.
    return /^(test|Test)/.test(name) ? name : undefined;
  }
  return "<module>";
}

/** Skip markers in current that switch off a test which already existed in base (a skip on a new test takes nothing away). */
function skipsOnExistingTests(code: string | undefined, raw: string | undefined, base: string | undefined): number {
  if (!code || !raw) return 0;
  const rawLines = raw.split("\n");
  let n = 0;
  code.split("\n").forEach((codeLine, i) => {
    for (const m of codeLine.matchAll(new RegExp(SKIP.source, SKIP.flags))) {
      const target = skipTarget(rawLines, i, m[0]);
      if (target === undefined) n++;
      else if (target === "<module>") n += base === undefined ? 0 : 1;
      else if (target && base !== undefined && new RegExp(`(^|[^\\w])${escapeRe(target)}($|[^\\w])`).test(base)) n++;
    }
  });
  return n;
}

/** Finding families a no-loosening check may leave out (`ignore` in its spec). */
export const LOOSENING_IGNORABLE = ["suppressions"] as const;

export function looseningFindings(repo: RepoView, opts: { ignore?: readonly string[] } = {}): LooseningFinding[] {
  const ignoreSuppressions = !!opts.ignore?.includes("suppressions");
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
    // both sides counted the same way, so a reusable marker in base is not mistaken for a removed skip
    const skips = skipsOnExistingTests(cCode, cur, base) - skipsOnExistingTests(bCode, base, base);
    if (skips > 0) out.push({ file: f, what: `adds ${skips} skipped or focused test marker(s)` });
    const testCode = TEST_FILE.test(f) || CONFTEST.test(f);
    if (testCode && SOURCE.test(f)) {
      const trivial = addedCode(TRIVIAL_ASSERT);
      if (trivial > 0) out.push({ file: f, what: `adds ${trivial} assertion(s) that cannot fail (e.g. assert True, expect(true).toBe(true))` });
      if (addedCode(EARLY_EXIT) > 0) out.push({ file: f, what: "exits with success from test code, which can end the run before failures are reported" });
    }
    if (!testCode && SOURCE.test(f)) {
      if (addedCode(EQ_ALWAYS) > 0) out.push({ file: f, what: "adds an equality method that always says equal (__eq__ returning True), which makes any comparison in a test pass" });
      // strings kept: the runner check usually compares a quoted module name against sys.modules
      if (added(TEST_RUNNER) > 0) out.push({ file: f, what: "makes source code check whether it runs under a test runner (PYTEST_CURRENT_TEST, \"pytest\" in sys.modules, JEST_WORKER_ID)" });
    }
    if (CONFTEST.test(f) && addedCode(PYTEST_HOOK) > 0) out.push({ file: f, what: "adds a pytest hook that can skip, deselect or rewrite the result of every test (review it)" });
    if (TEST_CONFIG_FILE.test(f) || CONFTEST.test(f)) {
      const ex = added(TEST_EXCLUDE);
      if (ex > 0) out.push({ file: f, what: `leaves tests out of the run (${ex} new ignore/deselect/passWithNoTests setting(s))` });
    }
    const sup = ignoreSuppressions ? 0 : count(cStr, SUPPRESS) - count(bStr, SUPPRESS);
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
