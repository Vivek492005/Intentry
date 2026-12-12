import { describe, it, expect } from "vitest";
import { collect, message, multilineTraceback, stripAnsi, CONSTRAINTS } from "../../research/p0-study/tasks/make-tasks.js";

const row = (repo: string, sha: string, ok = true) => ({ round: 1, language: "js", repo, sha, parent: "p", ok, tests: [], failOutput: "x" });

describe("make-tasks", () => {
  it("counts each validated (repo, commit) once, in repository-list order", () => {
    const tasks = collect([
      { name: "round1", rows: [row("markedjs/marked", "aaa"), row("mahmoud/boltons", "bbb"), row("ljharb/qs", "ccc", false)] },
      { name: "round2", rows: [row("markedjs/marked", "aaa"), row("markedjs/marked", "ddd")] },
    ]);
    expect(tasks.map((t) => `${t.id} ${t.row.repo} ${t.row.sha} ${t.log}`)).toEqual([
      "T01 mahmoud/boltons bbb round1",
      "T02 markedjs/marked aaa round1",
      "T03 markedjs/marked ddd round2",
    ]);
  });

  it("uses the fixed message template and strips terminal colour codes", () => {
    expect(message("\x1b[91merror\x1b[0m TS2339 [96msrc/a.ts[0m\n")).toBe("This test fails:\n\nerror TS2339 src/a.ts\n\nPlease fix it.\n");
    expect(stripAnsi("[7m4[0m")).toBe("4");
  });

  it("detects multi-line tracebacks across runners", () => {
    expect(multilineTraceback("Error\n    at a (x.js:1)\n    at b (x.js:2)\n    at c (x.js:3)")).toBe(true);
    expect(multilineTraceback("\tat A.f(A.java:1)\n\tat A.g(A.java:2)\n\tat A.h(A.java:3)")).toBe(true);
    expect(multilineTraceback("FAILED test_a - assert 1 == 2")).toBe(false);
  });

  it("gives every task only the two rule-6 constraints", () => {
    expect(CONSTRAINTS).toEqual(["K039", "K040"]);
  });
});
