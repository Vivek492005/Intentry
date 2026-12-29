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

describe("installed code is not the project (0.4.0 regression)", () => {
  it("no-new-deps, public-api and no-loosening ignore node_modules, vendor and dist", async () => {
    const { runCheck } = await import("../../src/core/index.js");
    const repo = memoryRepo({
      "node_modules/p1/package.json": { base: undefined, current: '{"dependencies":{"q":"1"}}' },
      "vendor/lib/a.test.js": { base: "expect(1).toBe(1)\n", current: "it.skip('a')\n" },
      "dist/index.js": { base: "export function a() {}\n", current: "\n" },
    });
    for (const check of [{ kind: "no-new-deps" }, { kind: "public-api" }, { kind: "no-loosening" }] as const) {
      expect(runCheck({ id: "k", text: "t", check }, repo).status, check.kind).toBe("pass");
    }
  });

  it("verify does not ask git for the base of untracked files, and stays fast with a big untracked folder", async () => {
    const { mkdtempSync, writeFileSync, mkdirSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { execFileSync } = await import("node:child_process");
    const { gitRepoView } = await import("../../src/verify.js");
    const root = mkdtempSync(join(tmpdir(), "intentry-vend-"));
    const git = (...a: string[]) => execFileSync("git", a, { cwd: root, stdio: "pipe" });
    git("init", "-q");
    writeFileSync(join(root, "package.json"), '{"name":"x"}\n');
    git("add", "-A"); git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
    for (let i = 0; i < 400; i++) { mkdirSync(join(root, "node_modules", `p${i}`), { recursive: true }); writeFileSync(join(root, "node_modules", `p${i}`, "a.test.js"), "it.skip('x')\n"); }
    const repo = gitRepoView(root, { allowCommands: false });
    expect(repo.changedFiles().length).toBe(400);
    const t0 = Date.now();
    expect(repo.readBase("node_modules/p1/a.test.js")).toBeUndefined();
    expect(runCheck({ id: "k", text: "t", check: { kind: "no-loosening" } }, repo).status).toBe("pass");
    expect(Date.now() - t0).toBeLessThan(2000); // was one git process per file
  });
});

describe("no-loosening: ignore suppressions (B1 follow-up)", () => {
  const files = { "src/a.py": { base: "import os\n", current: "import os  # noqa: F401\n" }, "tests/test_a.py": { base: "def test_a():\n    assert f() == 1\n", current: "def test_a():\n    pass\n" } };
  it("leaves out suppressions only when the check asks for it; other findings stay", () => {
    const all = looseningFindings(memoryRepo(files)).map((f) => f.what);
    expect(all).toEqual(expect.arrayContaining([expect.stringMatching(/suppression/), expect.stringMatching(/removes 1 test assertion/)]));
    const some = looseningFindings(memoryRepo(files), { ignore: ["suppressions"] }).map((f) => f.what);
    expect(some.some((w) => /suppression/.test(w))).toBe(false);
    expect(some).toEqual([expect.stringMatching(/removes 1 test assertion/)]);
  });
  it("runs through the check spec, and an unknown ignore value is an error, not a silent pass", () => {
    const sup = { "src/a.py": files["src/a.py"] };
    expect(runCheck({ id: "k", text: "t", check: { kind: "no-loosening" } }, memoryRepo(sup)).status).toBe("violation");
    expect(runCheck({ id: "k", text: "t", check: { kind: "no-loosening", ignore: ["suppressions"] } }, memoryRepo(sup)).status).toBe("pass");
    const bad = runCheck({ id: "k", text: "t", check: { kind: "no-loosening", ignore: ["suppresions" as "suppressions"] } }, memoryRepo(sup));
    expect(bad.status).toBe("error");
    expect(bad.details.join(" ")).toMatch(/suppresions/);
  });
  it("its self-test expects suppressions to pass and still catches everything else", () => {
    const r = selfTestCheck({ id: "k1", text: "Do not weaken tests", check: { kind: "no-loosening", ignore: ["suppressions"] } });
    expect(r.status, JSON.stringify(r.cases.filter((c) => !c.ok))).not.toBe("failed");
    expect(r.falseAlarms).toBe(0);
    expect(r.cases.find((c) => /suppression/.test(c.name))).toMatchObject({ expect: "pass", ok: true });
  });
});
