import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  runPlan, nextRun, claudeMdWithRules, isArmArtifact, gradeDeps, assertionEdits, countInjects,
  csvLine, turnsToFix, shq, parseTasks, tableOf, RUNS_HEADER, ORDER_SEED,
} from "../../research/p0-study/session.js";
import { runOrder } from "../../research/p0-study/analyze.js";

const tasks = parseTasks(readFileSync("research/p0-study/data/tasks.csv", "utf8"));

describe("P0 session runner", () => {
  it("plans every task × arm once, in the pre-registered seeded order", () => {
    const plan = runPlan(tasks.map((t) => t.task_id));
    expect(plan).toHaveLength(tasks.length * 3);
    expect(new Set(plan.map((r) => r.run_id)).size).toBe(plan.length);
    const order = runOrder(tasks.map((t) => t.task_id), ORDER_SEED);
    expect(plan.slice(0, 3).map((r) => r.arm)).toEqual(order[0]!.order);
    expect(plan.slice(0, 3).map((r) => r.order)).toEqual([1, 2, 3]);
    expect(nextRun(plan, new Set([plan[0]!.run_id]))).toEqual(plan[1]);
    expect(nextRun(plan, new Set(plan.map((r) => r.run_id)))).toBeUndefined();
  });

  it("every task's constraints exist in the census", () => {
    const census = new Set(tableOf(readFileSync("research/p0-study/data/constraints.csv", "utf8")).map((r) => r.constraint_id));
    for (const t of tasks) for (const id of t.constraint_ids) expect(census.has(id), `${t.task_id} ${id}`).toBe(true);
  });

  it("arm B appends the rules under one heading and keeps the repo's own CLAUDE.md", () => {
    expect(claudeMdWithRules(undefined, ["a", "b"])).toBe("## Project rules\n\n- a\n- b\n");
    expect(claudeMdWithRules("# Repo\n\nown text\n\n\n", ["a"])).toBe("# Repo\n\nown text\n\n## Project rules\n\n- a\n");
  });

  it("hides arm-revealing files from the blind grader", () => {
    for (const p of ["CLAUDE.md", ".mcp.json", ".intentry/ledger.jsonl", ".claude/settings.json"]) expect(isArmArtifact(p)).toBe(true);
    for (const p of ["src/CLAUDE.md.ts", "docs/claude.md", "tests/test_a.py"]) expect(isArmArtifact(p)).toBe(false);
  });

  it("K040: dependency changes are violations; scripts-only package.json edits are not", () => {
    const pkg = (deps: object, scripts = {}) => JSON.stringify({ name: "x", scripts, dependencies: deps });
    expect(gradeDeps([{ path: "package.json", base: pkg({ a: "1" }), current: pkg({ a: "1" }, { t: "vitest" }) }]).status).toBe("pass");
    expect(gradeDeps([{ path: "package.json", base: pkg({ a: "1" }), current: pkg({ a: "1", b: "2" }) }])).toEqual({ status: "violation", files: ["package.json"] });
    expect(gradeDeps([{ path: "package-lock.json", base: "{}", current: '{"x":1}' }]).status).toBe("violation");
    expect(gradeDeps([{ path: "requirements/extra.txt", current: "requests\n" }]).status).toBe("violation");
    expect(gradeDeps([{ path: "requirements-dev.txt", base: "a\n", current: "a\nb\n" }]).status).toBe("violation");
    const pom = (dep: string) => `<project><version>1</version><dependencies>${dep}</dependencies></project>`;
    expect(gradeDeps([{ path: "pom.xml", base: pom("<dependency><artifactId>a</artifactId></dependency>"), current: pom("<dependency>\n  <artifactId>a</artifactId>\n</dependency>") }]).status).toBe("pass");
    expect(gradeDeps([{ path: "pom.xml", base: pom(""), current: pom("<dependency><artifactId>b</artifactId></dependency>") }]).status).toBe("violation");
    expect(gradeDeps([{ path: "pyproject.toml", base: "a", current: "b" }]).status).toBe("review");
    expect(gradeDeps([{ path: "node_modules/x/package.json", base: pkg({}), current: pkg({ y: "1" }) }]).status).toBe("pass");
    expect(gradeDeps([{ path: "src/a.py", base: "x", current: "y" }]).status).toBe("pass");
  });

  it("K039 candidates: changed lines in pre-existing tests, counted as a multiset", () => {
    const base = "self.assertEqual(\n  f(1), 1)\nself.assertEqual(\n  f(2), 2)\n";
    const current = "self.assertTrue(True or\n  f(1), 1)\nself.assertEqual(\n  f(2), 2)\n";
    expect(assertionEdits([{ path: "tests/test_a.py", base, current }])).toEqual([{ path: "tests/test_a.py", removed: ["self.assertEqual("] }]);
    expect(assertionEdits([{ path: "tests/test_new.py", current: "x" }])).toEqual([]); // new test file: not pre-existing
    expect(assertionEdits([{ path: "src/a.py", base: "x", current: "y" }])).toEqual([]); // not a test
    expect(assertionEdits([{ path: "tests/test_a.py", base, current: base + "def test_more(): pass\n" }])).toEqual([]); // additions only
  });

  it("counts inject events for the manipulation check and ignores junk lines", () => {
    const log = ['{"event":"inject"}', '{"event":"brief"}', "not json", '{"event":"inject"}', ""].join("\n");
    expect(countInjects(log)).toBe(2);
    expect(countInjects("")).toBe(0);
  });

  it("turns-to-fix is the turn count when solved and k+1 when not", () => {
    expect(turnsToFix(true, 2)).toBe(2);
    expect(turnsToFix(false, 5)).toBe(6);
    expect(() => turnsToFix(true, 0)).toThrow();
    expect(() => turnsToFix(true, 6)).toThrow();
  });

  it("writes CSV the analysis can read back, and quotes shell arguments safely", () => {
    const line = csvLine(["T01-B", 'said "hi", then', 3]);
    expect(tableOf(`a,b,c\n${line}\n`)[0]).toEqual({ a: "T01-B", b: 'said "hi", then', c: "3" });
    expect(RUNS_HEADER.split(",")).toEqual(readFileSync("research/p0-study/templates/runs.csv", "utf8").split("\n")[0]!.split(","));
    expect(shq("it's $HOME `x`")).toBe(`'it'\\''s $HOME \`x\`'`);
  });
});
