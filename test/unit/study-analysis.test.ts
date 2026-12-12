import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseCsv, toRows, bootstrapMeanCI, wilson, cohensKappa, pairedDiffs, decideGate, runOrder, analyze, mean,
} from "../../research/p0-study/analyze.js";

describe("P0 study analysis", () => {
  it("parses quoted CSV fields, escaped quotes, CRLF and embedded newlines; skips EXAMPLE rows", () => {
    expect(parseCsv('a,b\r\n"x, y","he said ""hi"""\n"multi\nline",z\n')).toEqual([["a", "b"], ["x, y", 'he said "hi"'], ["multi\nline", "z"]]);
    expect(toRows("id,v\nEXAMPLE-1,9\nT1,3\n")).toEqual([{ id: "T1", v: "3" }]);
  });

  it("bootstrap interval is reproducible and brackets the mean", () => {
    const xs = [-1, 0, -1, 0, -1, -1, 0, 0, -1, 0];
    const a = bootstrapMeanCI(xs);
    expect(bootstrapMeanCI(xs)).toEqual(a);
    expect(a[0]).toBeLessThanOrEqual(mean(xs));
    expect(a[1]).toBeGreaterThanOrEqual(mean(xs));
    expect(bootstrapMeanCI([-1, -1, -1])).toEqual([-1, -1]);
  });

  it("wilson interval matches a known value", () => {
    const [lo, hi] = wilson(15, 50);
    expect(lo).toBeCloseTo(0.191, 2);
    expect(hi).toBeCloseTo(0.438, 2);
  });

  it("cohen's kappa: perfect, chance-level and known example", () => {
    expect(cohensKappa(["auto", "no", "semi"], ["auto", "no", "semi"])).toBe(1);
    expect(cohensKappa(["a", "a", "b", "b"], ["a", "b", "a", "b"])).toBeCloseTo(0, 10);
    // po = 0.7, pe = 0.5*0.6 + 0.5*0.4 = 0.5 -> kappa = 0.4
    const a = ["y", "y", "y", "y", "y", "n", "n", "n", "n", "n"];
    const b = ["y", "y", "y", "y", "n", "y", "y", "n", "n", "n"];
    expect(cohensKappa(a, b)).toBeCloseTo(0.4, 10);
  });

  it("pairs runs by task and skips tasks missing an arm", () => {
    const runs = [
      { task_id: "T1", arm: "B", any_violation: "1" }, { task_id: "T1", arm: "C", any_violation: "0" },
      { task_id: "T2", arm: "B", any_violation: "0" }, { task_id: "T2", arm: "C", any_violation: "0" },
      { task_id: "T3", arm: "C", any_violation: "1" },
    ];
    expect(pairedDiffs(runs, "any_violation", "C", "B")).toEqual([-1, 0]);
  });

  it("gate follows the pre-registered precedence", () => {
    const base = { dCB: -0.3, ciCB: [-0.5, -0.1] as [number, number], dBA: -0.4, checkableShare: 0.5, nPairs: 24, nConstraints: 60 };
    expect(decideGate(base)).toBe("GO");
    expect(decideGate({ ...base, dCB: -0.08, ciCB: [-0.12, -0.02] })).toBe("GO"); // small but consistent
    expect(decideGate({ ...base, dCB: -0.2, ciCB: [-0.45, 0.05] })).toBe("EXPAND");
    expect(decideGate({ ...base, dCB: -0.05, ciCB: [-0.2, 0.1] })).toBe("STOP-PRODUCT");
    expect(decideGate({ ...base, checkableShare: 0.2 })).toBe("STOP-VERIFIER");
    expect(decideGate({ ...base, dBA: 0 })).toBe("INVALID");
    expect(decideGate({ ...base, nPairs: 0 })).toBe("PENDING");
  });

  it("run order is a seeded permutation of A/B/C per task", () => {
    const o = runOrder(["T1", "T2", "T3", "T4"], 7);
    expect(runOrder(["T1", "T2", "T3", "T4"], 7)).toEqual(o);
    for (const t of o) expect([...t.order].sort()).toEqual(["A", "B", "C"]);
    expect(runOrder(["T1", "T2", "T3", "T4"], 8)).not.toEqual(o);
  });

  it("end to end: produces a report with a gate outcome from CSV files", () => {
    const dir = mkdtempSync(join(tmpdir(), "p0-"));
    const runs = ["run_id,task_id,arm,turns_to_fix,solved,violations,any_violation"];
    for (let t = 1; t <= 6; t++) {
      runs.push(`r${t}a,T${t},A,4,1,2,1`, `r${t}b,T${t},B,3,1,1,${t <= 4 ? 1 : 0}`, `r${t}c,T${t},C,2,1,0,0`);
    }
    writeFileSync(join(dir, "runs.csv"), runs.join("\n"));
    writeFileSync(join(dir, "constraints.csv"), "constraint_id,label_a,label_b,label_final\nK1,auto,auto,auto\nK2,no,semi,no\nK3,semi,semi,semi\nEXAMPLE-K9,auto,auto,auto\n");
    const report = analyze(dir);
    expect(report).toContain("18 sessions · 3 census constraints");
    expect(report).toContain("Gate G1: **GO**");
    expect(report).toContain("only 6 paired tasks");
  });
});
