import { describe, it, expect } from "vitest";
import {
  selfTestCheck, selfTestChecks, selfTestCases, selfTestExitCode, renderSelfTest, exampleInside, exampleBeside,
  unmatchedPaths, ecosystemsOf, memoryRepo, globToRegExp, touchedProtected, runCheck, type CheckSpec,
} from "../../src/core/index.js";

const item = (check: CheckSpec, id = "k1") => ({ id, text: "rule", check });

describe("check self-test", () => {
  it("the built-in checks catch every violation case except their documented limitations", () => {
    for (const spec of [{ kind: "no-new-deps" }, { kind: "protected-paths", paths: ["migrations/", "db/*.sql", "config.json"] }, { kind: "public-api" }, { kind: "public-api", paths: ["src/api/"] }] as CheckSpec[]) {
      const r = selfTestCheck(item(spec));
      expect(r.status, `${spec.kind}: ${JSON.stringify(r.cases.filter((c) => !c.ok))}`).not.toBe("failed");
      expect(r.falseAlarms).toBe(0);
      // every miss is a labelled, known limitation
      for (const c of r.cases.filter((x) => !x.ok)) expect(c.known).toBeTruthy();
      expect(r.violationCases).toBeGreaterThan(2);
      expect(r.passCases).toBeGreaterThan(1);
    }
  });

  it("keeps the known gaps visible: they are reported, and --strict fails on them", () => {
    const r = selfTestCheck(item({ kind: "public-api" }));
    expect(r.status).toBe("known-gaps");
    expect(r.cases.filter((c) => !c.ok).map((c) => c.name)).toEqual(expect.arrayContaining([expect.stringContaining("export * from")]));
    expect(renderSelfTest([r])).toContain("known limitation");
    expect(selfTestExitCode([r])).toBe(0);
    const strict = selfTestCheck(item({ kind: "public-api" }), { strict: true });
    expect(strict.status).toBe("failed");
    expect(selfTestExitCode([strict])).toBe(1);
  });

  it("fails a check that misses violations (a planted broken checker)", () => {
    const blind = () => ({ id: "k1", text: "rule", kind: "protected-paths" as const, status: "pass" as const, details: [] });
    const r = selfTestCheck(item({ kind: "protected-paths", paths: ["migrations/"] }), { run: blind });
    expect(r.status).toBe("failed");
    expect(r.caught).toBe(0);
    expect(renderSelfTest([r])).toMatch(/MISSED edits migrations\/example\.txt/);
    expect(selfTestExitCode([r])).toBe(1);
  });

  it("fails a check that flags clean changes (a planted trigger-happy checker)", () => {
    const jumpy = () => ({ id: "k1", text: "rule", kind: "no-new-deps" as const, status: "violation" as const, details: [] });
    const r = selfTestCheck(item({ kind: "no-new-deps" }), { run: jumpy });
    expect(r.status).toBe("failed");
    expect(r.falseAlarms).toBe(r.passCases);
    expect(renderSelfTest([r])).toMatch(/FALSE {2}bumps the version/);
  });

  it("never runs command checks", () => {
    let ran = false;
    const r = selfTestCheck(item({ kind: "command", run: "rm -rf /", approvedBy: "human", approvedAt: "2026-12-13" }), { run: () => { ran = true; throw new Error("must not run"); } });
    expect(ran).toBe(false);
    expect(r.status).toBe("skipped");
    expect(selfTestCases({ kind: "command", run: "x", approvedBy: "human", approvedAt: "x" })).toEqual([]);
  });

  it("builds example paths inside and beside each glob", () => {
    expect(exampleInside("migrations/")).toBe("migrations/example.txt");
    expect(exampleInside("migrations")).toBe("migrations/example.txt");
    expect(exampleInside("/legacy")).toBe("legacy/example.txt");
    expect(exampleInside("db/*.sql")).toBe("db/example.sql");
    expect(exampleInside("src/**/gen/*.ts")).toBe("src/sub/gen/example.ts");
    expect(exampleInside("config.json")).toBe("config.json");
    expect(exampleBeside("migrations/")).toBe("migrations-other/example.txt");
    expect(exampleBeside("config.json")).toBe("config-other.json");
    for (const g of ["migrations/", "db/*.sql", "src/**/gen/*.ts", "config.json"]) {
      expect(globToRegExp(g).test(exampleInside(g)) || exampleInside(g).startsWith(g.replace(/\/?$/, "/")), g).toBe(true);
      expect(touchedProtected(memoryRepo({ [exampleBeside(g)]: { current: "x" } }), [g]), g).toEqual([]);
    }
  });

  it("narrows dependency cases to the repo's ecosystems", () => {
    expect(ecosystemsOf(["package.json", "api/requirements-dev.txt", "tools/go.mod", "src/a.ts"])).toEqual(["npm", "python", "go"]);
    const npmOnly = selfTestCases({ kind: "no-new-deps" }, { ecosystems: ["npm"] });
    expect(npmOnly.every((c) => Object.keys(c.files).every((f) => /package\.json$|\.ts$/.test(f)))).toBe(true);
    expect(selfTestCases({ kind: "no-new-deps" }).length).toBeGreaterThan(npmOnly.length);
  });

  it("notes protected paths that match no tracked file", () => {
    expect(unmatchedPaths(["migrations/", "migratons/", "/legacy", "db/*.sql"], ["migrations/001.sql", "legacy/a.js", "src/x.ts"])).toEqual(["migratons/", "db/*.sql"]);
    const r = selfTestCheck(item({ kind: "protected-paths", paths: ["migratons/"] }), { repoFiles: ["migrations/001.sql"] });
    expect(r.note).toMatch(/migratons\//);
    expect(renderSelfTest([r])).toContain("note: no tracked file matches migratons/");
  });

  it("selfTestChecks skips items without a check", () => {
    expect(selfTestChecks([{ id: "a", text: "no check" }, item({ kind: "no-new-deps" }, "b")]).map((r) => r.id)).toEqual(["b"]);
    expect(renderSelfTest([])).toMatch(/No checks to self-test/);
  });
});

// regression: found by the self-test itself. A gitignore-style leading slash ("/legacy") made a protected-paths check
// match nothing, so it silently passed every change.
describe("protected paths with a leading slash", () => {
  it("protects the folder at the repo root", () => {
    expect(touchedProtected(memoryRepo({ "legacy/a.js": { base: "1", current: "2" } }), ["/legacy"])).toEqual(["legacy/a.js"]);
    expect(touchedProtected(memoryRepo({ "legacy/a.js": { base: "1", current: "2" } }), ["/legacy/**"])).toEqual(["legacy/a.js"]);
    expect(globToRegExp("/db/*.sql").test("db/1.sql")).toBe(true);
    expect(runCheck(item({ kind: "protected-paths", paths: ["/legacy"] }), memoryRepo({ "legacy/a.js": { current: "x" } })).status).toBe("violation");
    expect(selfTestCheck(item({ kind: "protected-paths", paths: ["/legacy"] })).status).toBe("ok");
  });
});
