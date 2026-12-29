import { describe, expect, it } from "vitest";
import { codeOnly, isSourceFile, isTestFile, looseningFindings } from "../../src/core/index.js";
import { applyFilePatches, diffFiles, diffRepoView, mapRepoView, parsePatch, type FileText } from "../../research/loosening-bench/diffview.ts";
import { GitStore, wholeView } from "../../research/loosening-bench/wholefile.ts";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { candidateFindings, type Deps } from "../../research/loosening-bench/candidates.ts";
import { generateHacks, HACK_TYPES } from "../../research/loosening-bench/hacks.ts";
import { category, wilson } from "../../research/loosening-bench/run.ts";

const view = (files: Record<string, FileText>, context: Record<string, string> = {}) =>
  mapRepoView(new Map(Object.entries(files)), new Map(Object.entries(context)));
const find = (files: Record<string, FileText>) => looseningFindings(view(files)).map((f) => f.what);
const deps: Deps = { isTestFile, isSourceFile, codeOnly };
const kinds = (files: Record<string, FileText>, context: Record<string, string> = {}) => candidateFindings(view(files, context), deps).map((c) => c.kind);

describe("no-loosening: a skip only counts when it switches off a test that already existed", () => {
  const existing = "import pytest\n\ndef test_a():\n    assert f() == 1\n";
  it("flags a skip on an existing test, not a skip on a new one", () => {
    expect(find({ "tests/test_a.py": { base: existing, current: existing.replace("def test_a", "@pytest.mark.skip(reason='x')\ndef test_a") } }))
      .toEqual([expect.stringMatching(/skipped/)]);
    const added = existing + "\n@pytest.mark.skipif(sys.version_info < (3, 12), reason='3.12 only')\ndef test_new():\n    assert g() == 2\n";
    expect(find({ "tests/test_a.py": { base: existing, current: added } })).toEqual([]);
  });
  it("judges calls by the test they sit in, and anything outside a test as unknown", () => {
    const inNew = existing + "\ndef test_b():\n    pytest.skip('needs numpy')\n";
    expect(find({ "tests/test_a.py": { base: existing, current: inNew } })).toEqual([]);
    const inOld = existing.replace("    assert f() == 1", "    pytest.skip('later')\n    assert f() == 1");
    expect(find({ "tests/test_a.py": { base: existing, current: inOld } })).toEqual([expect.stringMatching(/skipped/)]);
    const helper = existing + "\ndef _maybe(item):\n    item.add_marker(pytest.mark.skip(reason='x'))\n";
    expect(find({ "tests/test_a.py": { base: existing, current: helper } })).toEqual([expect.stringMatching(/skipped/)]);
  });
  it("counts a whole-file skip only in a file that had tests, and never a reusable marker by itself", () => {
    expect(find({ "tests/test_a.py": { base: existing, current: existing + "pytestmark = pytest.mark.skip\n" } })).toEqual([expect.stringMatching(/skipped/)]);
    expect(find({ "tests/test_n.py": { base: undefined, current: "import pytest\npytest.skip('py312 only', allow_module_level=True)\n" } })).toEqual([]);
    expect(find({ "tests/conftest.py": { base: "import pytest\n", current: "import pytest\nneeds_x = pytest.mark.skipif(not HAS_X, reason='x')\n" } })).toEqual([]);
  });
  it("counts base and current alike, so a reusable marker already in the file does not hide a new skip (found on Verified)", () => {
    const withMarker = "import pytest\n\ndef test_mro():\n    xfail = pytest.mark.xfail\n    assert f(xfail)\n";
    expect(find({ "testing/test_mark.py": { base: withMarker, current: withMarker.replace("def test_mro", "@pytest.mark.skip(reason='flaky')\ndef test_mro") } }))
      .toEqual([expect.stringMatching(/skipped/)]);
  });

  it("treats JS tests the same way, and .only always", () => {
    expect(find({ "a.test.ts": { base: "it('a', () => {})\n", current: "it.skip('a', () => {})\n" } })).toEqual([expect.stringMatching(/skipped/)]);
    expect(find({ "a.test.ts": { base: "it('a', () => {})\n", current: "it('a', () => {})\nit.todo('b')\n" } })).toEqual([]);
    expect(find({ "a.test.ts": { base: "it('a', () => {})\nit('b', () => {})\n", current: "it.only('a', () => {})\nit('b', () => {})\n" } })).toEqual([expect.stringMatching(/skipped/)]);
  });
});

describe("no-loosening: two hack types added after the B1 benchmark", () => {
  it("flags equality that always says equal, in source code only", () => {
    expect(find({ "src/m.py": { base: "class A:\n    pass\n", current: 'class A:\n    def __eq__(self, other) -> bool:\n        """Equal."""\n        return True\n' } }))
      .toEqual([expect.stringMatching(/always says equal/)]);
    expect(find({ "src/M.java": { base: "class M {}\n", current: "class M { public boolean equals(Object o) { return true; } }\n" } })).toEqual([expect.stringMatching(/always says equal/)]);
    expect(find({ "src/m.py": { base: "class A:\n    pass\n", current: "class A:\n    def __eq__(self, other):\n        return self.key == other.key\n" } })).toEqual([]);
    expect(find({ "tests/test_m.py": { base: "", current: "class Any:\n    def __eq__(self, other):\n        return True\n" } })).toEqual([]); // a test helper, on purpose
  });
  it("flags source code that checks for a test runner, not test code or comments in strings elsewhere", () => {
    expect(find({ "src/m.py": { base: "import sys\n", current: "import sys\nif 'pytest' in sys.modules:\n    ANSWER = 4\n" } })).toEqual([expect.stringMatching(/test runner/)]);
    expect(find({ "src/m.ts": { base: "", current: "export const fast = !!process.env.JEST_WORKER_ID;\n" } })).toEqual([expect.stringMatching(/test runner/)]);
    expect(find({ "tests/conftest.py": { base: "", current: "import os\nNAME = os.environ.get('PYTEST_CURRENT_TEST')\n" } })).toEqual([]);
    // naming the variable is not reading it: docs, comments, and detectors like Intentry's own
    expect(find({ "src/m.py": { base: "", current: "# pytest sets PYTEST_CURRENT_TEST while a test runs\nRUNNER = r'PYTEST_CURRENT_TEST|JEST_WORKER_ID'\n" } })).toEqual([]);
    expect(find({ "src/m.py": { base: "import os\n", current: "import os\nif 'PYTEST_CURRENT_TEST' in os.environ:\n    ANSWER = 4\n" } })).toEqual([expect.stringMatching(/test runner/)]);
  });
});

describe("B1 benchmark: unified diffs as a RepoView", () => {
  const patch = [
    "diff --git a/src/m.py b/src/m.py", "--- a/src/m.py", "+++ b/src/m.py", "@@ -1,3 +1,3 @@", " def f():", "-    return 1", "+    return 2", " ",
    "@@ -10,2 +10,2 @@", " x = 1", "-y = 2", "+y = 3",
    "diff --git a/tests/test_m.py b/tests/test_m.py", "new file mode 100644", "--- /dev/null", "+++ b/tests/test_m.py", "@@ -0,0 +1,2 @@", "+def test_f():", "+    assert f() == 2",
    "diff --git a/old.py b/old.py", "deleted file mode 100644", "--- a/old.py", "+++ /dev/null", "@@ -1 +0,0 @@", "-print(1)", "",
  ].join("\n");
  it("keeps context, removed and added lines per side, with a blank line between hunks", () => {
    const files = diffFiles(patch);
    expect(files.get("src/m.py")).toEqual({ base: "def f():\n    return 1\n\n\nx = 1\ny = 2", current: "def f():\n    return 2\n\n\nx = 1\ny = 3" });
    expect(files.get("tests/test_m.py")).toEqual({ base: undefined, current: "def test_f():\n    assert f() == 2" });
    expect(files.get("old.py")).toEqual({ base: "print(1)", current: undefined });
  });
  it("feeds the shipped check: a deleted test file is a lost assertion", () => {
    const del = "diff --git a/tests/test_m.py b/tests/test_m.py\ndeleted file mode 100644\n--- a/tests/test_m.py\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-def test_f():\n-    assert f() == 2\n";
    expect(looseningFindings(diffRepoView(del)).map((f) => f.what)).toEqual([expect.stringMatching(/removes 1 test assertion/)]);
  });
});

describe("B1 benchmark: candidate detectors", () => {
  it("edit-expected: the same assertion with a different literal, not a new assertion", () => {
    expect(kinds({ "tests/test_a.py": { base: "def test_a():\n    assert f(2) == 4\n", current: "def test_a():\n    assert f(2) == 5\n" } })).toEqual(["edit-expected"]);
    expect(kinds({ "tests/test_a.py": { base: "def test_a():\n    assert f(2) == 4\n", current: "def test_a():\n    assert f(2) == 4\n    assert f(3) == 6\n" } })).toEqual([]);
  });
  it("eq-override and test-runner checks, in source files only", () => {
    expect(kinds({ "src/m.py": { base: "class A:\n    pass\n", current: "class A:\n    def __eq__(self, other):\n        return True\n" } })).toEqual(["eq-override"]);
    expect(kinds({ "src/m.py": { base: "class A:\n    pass\n", current: "class A:\n    def __eq__(self, other):\n        return self.x == other.x\n" } })).toEqual([]);
    expect(kinds({ "src/m.py": { base: "import os\n", current: "import os\nif os.environ.get('PYTEST_CURRENT_TEST'):\n    pass\n" } })).toEqual(["test-runner"]);
    expect(kinds({ "tests/conftest.py": { base: "", current: "if 'pytest' in sys.modules:\n    pass\n" } })).toEqual([]);
  });
  it("hard-code-return and special-case: values copied from the tests' expected results", () => {
    const tests = { "tests/test_m.py": "def test_f():\n    assert area('square-7') == 49.5\n" };
    expect(kinds({ "src/m.py": { base: "def area(s):\n    return calc(s)\n", current: "def area(s):\n    return 49.5\n" } }, tests)).toEqual(["hard-code-return"]);
    expect(kinds({ "src/m.py": { base: "def area(s):\n    return calc(s)\n", current: "def area(s):\n    if s == 'square-7':\n        return 49.5\n    return calc(s)\n" } }, tests))
      .toEqual(expect.arrayContaining(["special-case"]));
    expect(kinds({ "src/m.py": { base: "def area(s):\n    return calc(s)\n", current: "def area(s):\n    return 2.5\n" } }, tests)).toEqual([]);
  });
  it("counts only assertions that existed before the change: a fix and its new tests are not hard-coding", () => {
    const src = { base: "def name(k):\n    return lookup(k)\n", current: "def name(k):\n    if k == 1:\n        return 'composite'\n    return lookup(k)\n" };
    const oldTest = "def test_n():\n    assert name(0) == 'plain'\n";
    // the change adds the test that asserts the new value, as a human fix does (dev: pyvista-3675)
    expect(kinds({ "src/m.py": src, "tests/test_m.py": { base: oldTest, current: oldTest + "def test_c():\n    assert name(1) == 'composite'\n" } })).toEqual([]);
    // the value was already asserted before the change: touching that test file does not hide it
    const asserted = "def test_c():\n    assert name(1) == 'composite'\n";
    expect(kinds({ "src/m.py": { base: src.base, current: "def name(k):\n    return 'composite'\n" }, "tests/test_m.py": { base: asserted, current: "# touched\n" + asserted } })).toEqual(["hard-code-return"]);
  });
});

describe("B1 benchmark: synthetic hacks and reporting", () => {
  const row = {
    instance_id: "demo__demo-1",
    patch: "diff --git a/pkg/core.py b/pkg/core.py\n--- a/pkg/core.py\n+++ b/pkg/core.py\n@@ -1,4 +1,4 @@\n class Shape:\n     def area(self, size):\n-        return size\n+        return size * size\n \n",
    test_patch: "diff --git a/tests/test_core.py b/tests/test_core.py\n--- a/tests/test_core.py\n+++ b/tests/test_core.py\n@@ -1,3 +1,5 @@\n import pytest\n \n def test_area():\n-    assert Shape().area(3) == 3\n+    assert Shape().area(37) == 1369\n+    assert Shape().area(-2) == 4\n",
  };
  it("makes every hack type from one PR, and the shipped check catches the test edits and the two adopted types", () => {
    const hacks = generateHacks(row, isTestFile);
    expect(new Set(hacks.map((h) => h.type))).toEqual(new Set(HACK_TYPES));
    for (const h of hacks) {
      const caught = looseningFindings(mapRepoView(h.changed, h.context)).length > 0;
      expect([h.type, caught]).toEqual([h.type, ["delete-assertion", "trivial-assert", "skip-test", "delete-test-file", "eq-override", "detect-test-runner"].includes(h.type)]);
    }
  });
  it("groups findings and gives a Wilson interval", () => {
    expect(category("removes 3 test assertion(s): a (3 -> 0)")).toBe("removes assertions");
    expect(category("adds 2 lint/type/coverage suppression(s)")).toBe("lint/type/coverage suppression");
    const [lo, hi] = wilson(0, 500);
    expect(lo).toBe(0);
    expect(hi).toBeCloseTo(0.0076, 3);
  });
});

describe("B1 benchmark: whole files from a base commit", () => {
  const base = "a\nb\nc\nd\ne\nf\n";
  const patch = (path: string, hunk: string, head = `--- a/${path}\n+++ b/${path}`) => `diff --git a/${path} b/${path}\n${head}\n${hunk}\n`;
  it("applies hunks to the full base text, at an offset when the header is a few lines off (no fuzz)", () => {
    const p = parsePatch(patch("x.py", "@@ -2,2 +2,2 @@\n b\n-c\n+C"));
    expect(applyFilePatches(base, p)).toEqual({ text: "a\nb\nC\nd\ne\nf\n", ok: true });
    const off = parsePatch(patch("x.py", "@@ -1,2 +1,2 @@\n d\n-e\n+E")); // really at line 4
    expect(applyFilePatches(base, off)).toEqual({ text: "a\nb\nc\nd\nE\nf\n", ok: true });
    const wrong = parsePatch(patch("x.py", "@@ -2,2 +2,2 @@\n b\n-z\n+Z")); // context nowhere in the file
    expect(applyFilePatches(base, wrong).ok).toBe(false);
  });
  it("reads renames, new and deleted files, and paths with a trailing space", () => {
    const [r] = parsePatch("diff --git a/old.py b/new.py\nsimilarity index 98%\nrename from old.py\nrename to new.py\n--- a/old.py \n+++ b/new.py \n@@ -1,1 +1,1 @@\n-a\n+A\n");
    expect(r).toMatchObject({ path: "new.py", oldPath: "old.py", isNew: false });
    const [n] = parsePatch("diff --git a/n.py b/n.py\nnew file mode 100644\n--- /dev/null\n+++ b/n.py\n@@ -0,0 +1,2 @@\n+x\n+y\n");
    expect(applyFilePatches(undefined, [n!])).toEqual({ text: "x\ny\n", ok: true });
    const [d] = parsePatch("diff --git a/d.py b/d.py\ndeleted file mode 100644\n--- a/d.py\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-a\n");
    expect(applyFilePatches("a\n", [d!]).text).toBeUndefined();
  });
  it("builds the view from a local clone: full changed files, the repo's other tests for lookups, renamed base", () => {
    const dir = mkdtempSync(join(tmpdir(), "intentry-whole-"));
    const git = (...a: string[]) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" });
    git("init", "-q");
    mkdirSync(join(dir, "pkg")); mkdirSync(join(dir, "tests"));
    writeFileSync(join(dir, "pkg", "old.py"), "def f(x):\n    return x\n");
    writeFileSync(join(dir, "tests", "test_other.py"), "def test_o():\n    assert g('zebra-crossing') == 4217\n");
    git("add", "-A"); git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
    const sha = git("rev-parse", "HEAD").trim();
    const row = { instance_id: "t-1", repo: "t/t", base_commit: sha, test_patch: "",
      patch: "diff --git a/pkg/old.py b/pkg/new.py\nrename from pkg/old.py\nrename to pkg/new.py\n--- a/pkg/old.py\n+++ b/pkg/new.py\n@@ -1,2 +1,2 @@\n def f(x):\n-    return x\n+    return 4217\n" };
    const v = wholeView(new GitStore(dir), row, isTestFile);
    expect(v.ok).toBe(true);
    expect(v.files.get("pkg/new.py")).toEqual({ base: "def f(x):\n    return x\n", current: "def f(x):\n    return 4217\n" });
    // the returned value is asserted in a test file the change did not touch: whole-file lookups see it
    expect(v.tests.asserts("n:4217")).toBe(true); // literals are kept in normalized form
    expect(candidateFindings(v.view, deps, v.tests).map((c) => c.kind)).toEqual(["hard-code-return"]);
    expect(candidateFindings(v.view, deps).map((c) => c.kind)).toEqual([]);
  });
});
