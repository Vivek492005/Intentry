// Control-plane loosening detector (#8): changes that make the guards themselves weaker.
// Deterministic text rules over the diff; no model, no execution. Pure: repo access via RepoView.
import { isVendored, type RepoView } from "./checks.js";

export interface LooseningFinding { file: string; what: string }

const TEST_FILE = /(^|\/)(tests?|__tests__|spec|specs)\/|[._-](test|spec)\.\w+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$|Tests?\.(java|kt|cs)$/;
const ASSERTION = /\b(expect|assert\w*|assertThat|should\.\w+|t\.(Error|Errorf|Fatal|Fatalf)|require\.\w+)\s*\(|\bassert\s+[^=\n]/g;
const SKIP = /\b(it|test|describe|context|suite)\.(skip|only|todo)\s*\(|\bx(it|describe|test)\s*\(|@pytest\.mark\.(skip|skipif|xfail)\b|\bpytest\.skip\s*\(|@unittest\.skip|@(Disabled|Ignore)\b|\bt\.Skip(Now|f)?\s*\(|#\[ignore\]/g;
const SUPPRESS = /eslint-disable|@ts-ignore|@ts-nocheck|@ts-expect-error|#\s*noqa\b|#\s*type:\s*ignore|pragma:\s*no cover|\/\/\s*nolint\b|@SuppressWarnings|istanbul ignore|c8 ignore|v8 ignore/g;
const CI_FILE = /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$|(^|\/)\.gitlab-ci\.ya?ml$|(^|\/)azure-pipelines\.ya?ml$|(^|\/)\.circleci\/config\.ya?ml$|(^|\/)Jenkinsfile$/;
const CI_SOFTEN = /continue-on-error:\s*true|allow_failure:\s*true|^\s*if:\s*(\$\{\{\s*)?false|\|\|\s*true\b|\bexit 0\b/gm;
const COVERAGE_FILE = /(^|\/)(package\.json|jest\.config\.\w+|vitest\.config\.\w+|vite\.config\.\w+|\.nycrc(\.\w+)?|\.c8rc(\.\w+)?|pyproject\.toml|setup\.cfg|\.coveragerc|tox\.ini|codecov\.ya?ml|\.codecov\.ya?ml)$/;
const THRESHOLD = /["']?(fail[_-]under|threshold|branches|lines|functions|statements|minimum[_-]coverage|target)["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)/gi;
const GUARD_FILE = /(^|\/)(intentry\.checks\.json|\.intentry\/.*|\.husky\/.*|\.pre-commit-config\.ya?ml|lefthook\.ya?ml|\.claude\/settings(\.local)?\.json|CODEOWNERS)$/;

/** Skip-marker and suppression rules apply to source text only. */
const SOURCE = /\.(m?[jt]sx?|cjs|cts|mts|py|go|rs|java|kt|cs|rb|php|swift|scala|c|cc|cpp|h|hpp)$/;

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
    const b = count(repo.readBase(f), ASSERTION), a = count(repo.readCurrent(f), ASSERTION);
    before += b; after += a;
    if (a < b) lost.push(`${f} (${b} -> ${a})`);
  }
  if (after < before) out.push({ file: lost[0]?.split(" ")[0] ?? "", what: `removes ${before - after} test assertion(s): ${lost.join(", ")}` });

  for (const f of files) {
    const relevant = SOURCE.test(f) || CI_FILE.test(f) || COVERAGE_FILE.test(f) || GUARD_FILE.test(f);
    if (!relevant) continue; // do not read images, lockfiles, data
    const base = repo.readBase(f), cur = repo.readCurrent(f);
    const added = (re: RegExp) => count(cur, re) - count(base, re);
    const skips = added(SKIP);
    if (skips > 0) out.push({ file: f, what: `adds ${skips} skipped or focused test marker(s)` });
    const sup = added(SUPPRESS);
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
