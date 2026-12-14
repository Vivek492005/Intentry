import { describe as suite, it, expect } from "vitest";
import { join } from "node:path";
import { groupItems, describe, summarize, resolveCli, problemsByFile, statusText, type CheckResult } from "../../vscode/src/model.js";

suite("VS Code panel model (#15)", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  const items = [
    { id: "a", type: "constraint", text: "No new deps", status: "active", check: { kind: "no-new-deps" }, verify: { passes: 1, violations: 2 } },
    { id: "b", type: "decision", text: "Use pnpm", status: "active", actor: "cursor" },
    { id: "c", type: "constraint", text: "Captured rule", status: "pending" },
    { id: "d", type: "constraint", text: "Retired", status: "stale" },
    { id: "e", type: "constraint", text: "Expired task rule", scope: "task", expiresAt: "2026-12-12T11:00:00Z" },
  ];

  it("groups pending first and hides retired and expired items", () => {
    const g = groupItems(items, now);
    expect(g.map((x) => x.key)).toEqual(["pending", "constraint", "decision"]);
    expect(g[1]!.items.map((i) => i.id)).toEqual(["a"]);
  });

  it("describes checks, violations and the writing agent", () => {
    expect(describe(items[0]!)).toBe("check: no-new-deps · violated 2x");
    expect(describe(items[1]!)).toBe("by cursor");
  });

  it("summarizes verify results by worst status", () => {
    const r = (status: CheckResult["status"]): CheckResult => ({ id: status, text: "", kind: "no-new-deps", status, details: [] });
    expect(summarize([]).level).toBe("info");
    expect(summarize([r("pass"), r("error")]).level).toBe("warning");
    expect(summarize([r("pass"), r("violation"), r("error")])).toMatchObject({ level: "error", message: expect.stringMatching(/1 constraint violated/) });
  });

  it("finds the CLI from the setting or the workspace only", () => {
    expect(resolveCli(" /x/cli.js ", "/ws")).toBe("/x/cli.js");
    expect(resolveCli("", "/ws", (p) => p === join("/ws", "node_modules", "intentry", "dist", "cli.js"))).toBe(join("/ws", "node_modules", "intentry", "dist", "cli.js"));
    expect(resolveCli("", "/ws", () => false)).toBeUndefined();
    expect(resolveCli("", undefined)).toBeUndefined();
  });
  it("puts violations and shadow warnings on their files, each with its own detail line", () => {
    const res: CheckResult[] = [
      { id: "a", text: "No new deps", kind: "no-new-deps", status: "violation", details: ["package.json: added left-pad", "web/package.json: added x"], files: ["package.json", "web/package.json"] },
      { id: "b", text: "Keep API", kind: "public-api", status: "warn", details: ["src/a.ts: removed f", "(shadow mode: warns only)"], files: ["src/a.ts"] },
      { id: "c", text: "Tests pass", kind: "command", status: "violation", details: ["exited 1"] },
      { id: "d", text: "ok", kind: "no-new-deps", status: "pass", details: [], files: ["x"] },
    ];
    const p = problemsByFile(res);
    expect([...p.keys()]).toEqual(["package.json", "web/package.json", "src/a.ts"]);
    expect(p.get("web/package.json")![0]).toEqual({ severity: "error", message: "No new deps [no-new-deps]\nweb/package.json: added x" });
    expect(p.get("src/a.ts")![0]).toEqual({ severity: "warning", message: "Keep API [public-api]\nsrc/a.ts: removed f" });
  });

  it("writes a short status bar text", () => {
    const r = (status: CheckResult["status"]): CheckResult => ({ id: status, text: "", kind: "no-new-deps", status, details: [] });
    expect(statusText([])).toBe("$(checklist) Intentry");
    expect(statusText([r("pass"), r("violation")])).toBe("$(error) Intentry: 1 violated");
    expect(statusText([r("pass"), r("skipped")])).toBe("$(pass) Intentry: 1/2");
  });
});
