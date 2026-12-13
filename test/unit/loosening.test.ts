import { describe, it, expect } from "vitest";
import { looseningFindings, memoryRepo, runCheck, selfTestCheck, suggestCheck } from "../../src/core/index.js";

const find = (files: Parameters<typeof memoryRepo>[0]) => looseningFindings(memoryRepo(files)).map((f) => f.what);

describe("no-loosening check (#8)", () => {
  it("passes its own self-test: every planted loosening caught, no false alarm on the near misses", () => {
    const r = selfTestCheck({ id: "k1", text: "Do not weaken tests", check: { kind: "no-loosening" } });
    expect(r.status, JSON.stringify(r.cases.filter((c) => !c.ok))).not.toBe("failed");
    expect(r.falseAlarms).toBe(0);
    expect(r.caught).toBeGreaterThanOrEqual(7);
    for (const c of r.cases.filter((x) => !x.ok)) expect(c.known).toBeTruthy();
  });

  it("catches Python, Go and Java test loosening too", () => {
    expect(find({ "tests/test_api.py": { base: "def test_a():\n    assert f() == 1\n", current: "@pytest.mark.skip\ndef test_a():\n    assert f() == 1\n" } })).toEqual([expect.stringMatching(/skipped/)]);
    expect(find({ "pkg/a_test.go": { base: "func TestA(t *testing.T) {\n\tif x { t.Fatal(\"bad\") }\n}\n", current: "func TestA(t *testing.T) {\n}\n" } })).toEqual([expect.stringMatching(/removes 1 test assertion/)]);
    expect(find({ "src/test/java/ATest.java": { base: "@Test void a() {}\n", current: "@Disabled @Test void a() {}\n" } })).toEqual([expect.stringMatching(/skipped/)]);
  });

  it("flags removed coverage gates, deleted workflows and `|| true` in CI", () => {
    expect(find({ "pyproject.toml": { base: "[tool.coverage.report]\nfail_under = 85\n", current: "[tool.coverage.report]\n" } })).toEqual([expect.stringMatching(/removes a coverage threshold \(fail_under\)/)]);
    expect(find({ ".github/workflows/ci.yml": { base: "jobs: {}\n" } })).toEqual(["deletes a CI workflow"]);
    expect(find({ ".gitlab-ci.yml": { base: "test:\n  script: npm test\n", current: "test:\n  script: npm test || true\n" } })[0]).toMatch(/CI step fail/);
  });

  it("does not count a test file that was only reformatted, or source files that mention 'assert'", () => {
    expect(find({ "test/a.test.ts": { base: "expect(a).toBe(1); expect(b).toBe(2);\n", current: "expect(a).toBe(1);\nexpect(b).toBe(2);\n" } })).toEqual([]);
    expect(find({ "src/assert.ts": { base: "export function assertOk(x) {}\nassertOk(1);\n", current: "export function assertOk(x) {}\n" } })).toEqual([]);
  });

  it("reports through runCheck and is suggested for 'don't skip tests' rules", () => {
    const r = runCheck({ id: "k", text: "t", check: { kind: "no-loosening" } }, memoryRepo({ "test/a.test.ts": { base: "it('a', () => {})\n", current: "it.only('a', () => {})\n" } }));
    expect(r.status).toBe("violation");
    expect(r.details[0]).toMatch(/^test\/a\.test\.ts: adds 1 skipped or focused/);
    expect(suggestCheck("Don't skip or delete existing tests")?.spec.kind).toBe("no-loosening");
    expect(suggestCheck("Coverage must not drop below the current level")?.spec.kind).toBe("no-loosening");
    expect(suggestCheck("tests ko skip mat karna")?.spec.kind).toBe("no-loosening");
    expect(suggestCheck("Tests must pass")?.spec.kind).not.toBe("no-loosening");
  });
});
