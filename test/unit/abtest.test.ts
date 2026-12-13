import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fisherExact, holm, abDraw, abWithhold, abEligible, abConfig, abResults, effectScores, renderAbReport, selectContext,
  loadStore, saveStore, addItem, updateItem, type LogLike, type ContextItem,
} from "../../src/core/index.js";
import { buildHookOutput } from "../../src/hook.js";
import { readAllLog } from "../../src/sessionlog.js";
import { writeAb, readAb } from "../../src/abconfig.js";

const rule = (id: string, extra: Partial<ContextItem> = {}) => ({ id, type: "constraint" as const, text: `rule ${id}`, status: "active" as const, createdAt: "2026-12-01T00:00:00Z", check: { kind: "no-new-deps" as const }, ...extra });

describe("A/B statistics (#9)", () => {
  it("matches known Fisher exact values", () => {
    expect(fisherExact(3, 1, 1, 3)).toBeCloseTo(0.4857, 4); // R: fisher.test(matrix(c(3,1,1,3)))
    expect(fisherExact(1, 9, 11, 3)).toBeCloseTo(0.002759, 5); // the textbook 1/10 vs 11/14 example
    expect(fisherExact(5, 5, 5, 5)).toBeCloseTo(1, 6);
  });

  it("applies the Holm correction", () => {
    const a = holm([0.01, 0.04, 0.03]);
    expect(a[0]).toBeCloseTo(0.03);
    expect(a[1]).toBeCloseTo(0.06);
    expect(a[2]).toBeCloseTo(0.06);
  });

  it("draws stably and close to the share", () => {
    expect(abDraw("s1", "k1")).toBe(abDraw("s1", "k1"));
    const n = 4000, hits = Array.from({ length: n }, (_, i) => abDraw(`session-${i}`, "k1") < 0.1).filter(Boolean).length;
    expect(hits / n).toBeGreaterThan(0.08);
    expect(hits / n).toBeLessThan(0.12);
  });
});

describe("who may be withheld", () => {
  const cfg = abConfig({ share: 0.5, by: "human" });
  it("only checked, in-force, non-critical constraints, and only while enabled", () => {
    expect(abEligible(rule("k1"))).toBe(true);
    expect(abEligible(rule("k2", { critical: true }))).toBe(false);
    expect(abEligible(rule("k3", { check: undefined }))).toBe(false);
    expect(abEligible(rule("k4", { status: "stale" }))).toBe(false);
    expect(abEligible({ ...rule("k5"), type: "decision" as const })).toBe(false);
    const sessions = Array.from({ length: 200 }, (_, i) => `s${i}`);
    expect(sessions.some((s) => abWithhold(cfg, s, rule("k1")))).toBe(true);
    expect(sessions.some((s) => abWithhold(cfg, s, rule("k2", { critical: true })))).toBe(false);
    expect(sessions.some((s) => abWithhold({ ...cfg, enabled: false }, s, rule("k1")))).toBe(false);
    expect(sessions.some((s) => abWithhold(undefined, s, rule("k1")))).toBe(false);
  });

  it("refuses shares outside (0, 0.5] and tiny arms", () => {
    expect(() => abConfig({ share: 0.9, by: "h" })).toThrow();
    expect(() => abConfig({ share: 0, by: "h" })).toThrow();
    expect(() => abConfig({ minPerArm: 2, by: "h" })).toThrow();
  });
});

describe("pre-specified analysis and the effect-aware budget (#10)", () => {
  const cfg = { startedAt: "2026-12-01T00:00:00Z", minPerArm: 20 };
  const out = (session: string, item: string, arm: "d" | "w", violation: boolean, at = "2026-12-05T00:00:00Z"): LogLike =>
    ({ at, event: "outcome", item, session, status: violation ? "violation" : "pass", delivered: arm === "d", withheldThisSession: arm === "w" });

  it("counts one unit per session and rule, waits for enough data, then gives a verdict", () => {
    const log: LogLike[] = [];
    // k1 helps: 2/30 violated when delivered, 15/30 when withheld
    for (let i = 0; i < 30; i++) log.push(out(`d${i}`, "k1", "d", i < 2), out(`w${i}`, "k1", "w", i < 15));
    log.push(out("d0", "k1", "d", true)); // a second run in session d0: still one unit, now a violation
    // k2 no effect: 10/30 vs 10/30
    for (let i = 0; i < 30; i++) log.push(out(`d${i}`, "k2", "d", i < 10), out(`w${i}`, "k2", "w", i < 10));
    // k3 too little data
    for (let i = 0; i < 5; i++) log.push(out(`d${i}`, "k3", "d", false), out(`w${i}`, "k3", "w", true));
    log.push(out("old", "k1", "w", true, "2026-11-01T00:00:00Z")); // before the test started
    const rows = abResults(log, [{ id: "k1", text: "helps" }, { id: "k2", text: "no effect" }, { id: "k3", text: "few" }], cfg);
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by.k1!.delivered).toEqual({ n: 30, violations: 2 });
    expect(by.k1!.withheld).toEqual({ n: 30, violations: 15 });
    expect(by.k1!.verdict).toBe("helps");
    expect(by.k2!.verdict).toBe("no detectable effect");
    expect(by.k3!.verdict).toBe("insufficient data");
    expect(by.k3!.p).toBeUndefined();
    const scores = effectScores(rows);
    expect([scores.get("k1"), scores.get("k2"), scores.get("k3")]).toEqual([1, -0.5, undefined]);
    const text = renderAbReport(rows, { version: 1, enabled: true, share: 0.1, minPerArm: 20, startedAt: cfg.startedAt, consentBy: "human", consentAt: cfg.startedAt });
    expect(text).toMatch(/Fisher exact/);
    expect(text).toMatch(/Review: 1 rule/);
  });

  it("ranks a rule that helps ahead of one with no benefit when the budget is tight", () => {
    const now = new Date("2026-12-13T00:00:00Z");
    const items = [
      { ...rule("a"), text: "Never add dependencies to the payments service" },
      { ...rule("b"), text: "Never add dependencies to the billing service" },
    ] as ContextItem[];
    const tight = { query: "add a dependency", budgetTokens: 12, pinTypes: ["constraint" as const], now };
    const pick = (effect?: Map<string, number>) => selectContext(items, { ...tight, ...(effect ? { effect } : {}) }).map((s) => s.item.id);
    expect(pick(new Map([["a", -0.5], ["b", 1]]))).toEqual(["b"]);
    expect(pick(new Map([["a", 1], ["b", -0.5]]))).toEqual(["a"]);
  });
});

describe("A/B test in the hook and CLI", () => {
  it("withholds per session, logs it (even when nothing is shown), and never withholds critical rules", () => {
    const dir = mkdtempSync(join(tmpdir(), "intentry-ab-"));
    const sp = join(dir, ".intentry", "store.json");
    const store = loadStore(sp);
    const plain = addItem(store, { type: "constraint", text: "Do not add new dependencies", source: "cli" });
    updateItem(store, plain.id, { check: { kind: "no-new-deps" } });
    const crit = addItem(store, { type: "constraint", text: "Never touch the payments folder", source: "cli" });
    updateItem(store, crit.id, { check: { kind: "protected-paths", paths: ["payments/"] }, critical: true });
    saveStore(sp, store);
    writeAb(sp, abConfig({ share: 0.5, by: "human" }));
    for (let i = 0; i < 40; i++) buildHookOutput({ prompt: "add a dependency for payments", session_id: `s${i}` }, { INTENTRY_STORE: sp } as any);
    const injects = readAllLog(sp).filter((e) => e.event === "inject");
    expect(injects).toHaveLength(40);
    const withheldSessions = injects.filter((e) => e.withheld?.includes(plain.id));
    expect(withheldSessions.length).toBeGreaterThan(5);
    expect(withheldSessions.length).toBeLessThan(35);
    expect(injects.some((e) => e.withheld?.includes(crit.id))).toBe(false);
    for (const e of withheldSessions) expect(e.itemIds).not.toContain(plain.id);
    // the same session always gets the same decision
    const again = JSON.parse(buildHookOutput({ prompt: "another prompt about dependencies", session_id: withheldSessions[0]!.session }, { INTENTRY_STORE: sp } as any) || "{}");
    expect(JSON.stringify(again)).not.toMatch(/Do not add new dependencies/);
  });

  it("enable is human-only and needs the explicit flag; disable is open; critical --off is human-only", async () => {
    const { run } = await import("../../src/cli.js");
    const dir = mkdtempSync(join(tmpdir(), "intentry-abc-"));
    const prev = { store: process.env.INTENTRY_STORE, agent: process.env.INTENTRY_AGENT };
    const sp = join(dir, ".intentry", "store.json");
    process.env.INTENTRY_STORE = sp;
    delete process.env.INTENTRY_AGENT;
    const io = { out: () => {}, err: () => {} };
    try {
      await run(["remember", "--type", "constraint", "Do not add new dependencies"], io);
      const id = loadStore(sp).items[0]!.id;
      expect(await run(["ab", "enable", "--share", "0.1"], io)).not.toBe(0); // no consent flag
      process.env.INTENTRY_AGENT = "claude-code";
      expect(await run(["ab", "enable", "--share", "0.1", "--yes-withhold-rules"], io)).not.toBe(0);
      expect(readAb(sp)).toBeUndefined();
      expect(await run(["critical", id], io)).toBe(0); // tightening: allowed
      expect(await run(["critical", id, "--off"], io)).not.toBe(0);
      expect(loadStore(sp).items[0]!.critical).toBe(true);
      delete process.env.INTENTRY_AGENT;
      expect(await run(["ab", "enable", "--share", "0.1", "--yes-withhold-rules"], io)).toBe(0);
      expect(readAb(sp)).toMatchObject({ enabled: true, share: 0.1, consentBy: "human" });
      expect(await run(["ab", "enable", "--share", "0.3", "--yes-withhold-rules"], io)).not.toBe(0); // no mid-test change
      process.env.INTENTRY_AGENT = "claude-code";
      expect(await run(["ab", "disable"], io)).toBe(0);
      expect(readAb(sp)).toMatchObject({ enabled: false });
      expect(await run(["ab", "report"], io)).toBe(0);
    } finally {
      for (const [k, v] of [["INTENTRY_STORE", prev.store], ["INTENTRY_AGENT", prev.agent]] as const) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
  });
});
