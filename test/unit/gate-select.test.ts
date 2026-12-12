import { describe, it, expect } from "vitest";
import { shouldSuggest, specificityScore, selectContext, markSuperseded, type ContextItem } from "../../src/core/index.js";

const NOW = new Date("2026-11-18T12:00:00Z");
const item = (id: string, type: ContextItem["type"], text: string, hoursAgo = 0, extra: Partial<ContextItem> = {}): ContextItem => ({
  id, type, text, createdAt: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(), ...extra,
});

describe("gate", () => {
  it("always suggests when user-initiated", () => {
    expect(shouldSuggest({ draft: "x".repeat(10), trigger: "user_initiated" }).suggest).toBe(true);
  });
  it("stays silent on already-specific drafts", () => {
    const draft = "Fix the failing test in src/cart.test.ts: total should return 120 for 2 items; do not change the public API and verify with npm test so that CI passes.";
    expect(specificityScore(draft)).toBeGreaterThanOrEqual(0.7);
    expect(shouldSuggest({ draft, trigger: "assistant_done" })).toMatchObject({ suggest: false, reason: "draft_already_specific" });
  });
  it("respects cooldown and budget", () => {
    expect(shouldSuggest({ draft: "help", trigger: "assistant_done", secondsSinceLastSuggestion: 3 }).reason).toBe("cooldown");
    expect(shouldSuggest({ draft: "help", trigger: "assistant_done", budgetExceeded: true }).reason).toBe("budget_exceeded");
  });
  it("does not interrupt while typing or when the assistant asked a question", () => {
    expect(shouldSuggest({ draft: "help me", trigger: "typing" }).suggest).toBe(false);
    expect(shouldSuggest({ draft: "", lastAssistantText: "Which database do you use?", trigger: "assistant_done" }).reason).toBe("assistant_asked_question");
  });
  it("suggests after assistant is done with vague draft", () => {
    expect(shouldSuggest({ draft: "it broke", trigger: "assistant_done" }).suggest).toBe(true);
  });
});

describe("select", () => {
  it("never exceeds the token budget", () => {
    const items = Array.from({ length: 50 }, (_, i) => item(`m${i}`, "message", "database connection pool timeout error ".repeat(20), i));
    const sel = selectContext(items, { query: "database timeout", budgetTokens: 400, now: NOW });
    expect(sel.reduce((a, s) => a + s.tokens, 0)).toBeLessThanOrEqual(400);
  });
  it("pins constraints and prefers relevant over irrelevant", () => {
    const items = [
      item("c1", "constraint", "Never add new dependencies", 1000),
      item("r1", "message", "postgres connection refused on port 5432", 1),
      item("x1", "message", "what is a good pasta recipe for dinner", 1),
    ];
    const sel = selectContext(items, { query: "postgres connection refused", budgetTokens: 300, now: NOW });
    const ids = sel.map((s) => s.item.id);
    expect(ids).toContain("c1");
    expect(ids).toContain("r1");
    expect(ids).not.toContain("x1");
  });
  it("drops stale/superseded items", () => {
    const items = [
      item("d1", "decision", "use MySQL for storage", 10),
      item("d2", "decision", "use Postgres for storage instead of MySQL", 1, { supersedes: "d1" }),
    ];
    expect(markSuperseded(items).find((i) => i.id === "d1")!.status).toBe("stale");
    const ids = selectContext(items, { query: "storage database", budgetTokens: 500, now: NOW }).map((s) => s.item.id);
    expect(ids).toContain("d2");
    expect(ids).not.toContain("d1");
  });
  it("penalizes redundancy (near-duplicates not both selected)", () => {
    const items = [
      item("a", "message", "redis cache eviction policy allkeys-lru configuration", 1),
      item("b", "message", "redis cache eviction policy allkeys-lru configuration", 2),
      item("c", "message", "redis cache memory limit maxmemory setting", 3),
    ];
    const ids = selectContext(items, { query: "redis cache", budgetTokens: 1000, now: NOW }).map((s) => s.item.id);
    expect(ids.filter((i) => i === "a" || i === "b").length).toBe(1);
  });
  it("is deterministic", () => {
    const items = Array.from({ length: 20 }, (_, i) => item(`m${i}`, "message", `topic ${i % 4} detail ${i}`, i));
    const a = selectContext(items, { query: "topic 1", budgetTokens: 200, now: NOW }).map((s) => s.item.id);
    const b = selectContext(items, { query: "topic 1", budgetTokens: 200, now: NOW }).map((s) => s.item.id);
    expect(a).toEqual(b);
  });
  it("handles empty input and zero budget", () => {
    expect(selectContext([], { query: "x", budgetTokens: 100 })).toEqual([]);
    expect(selectContext([item("a", "message", "hello world")], { query: "hello", budgetTokens: 0 })).toEqual([]);
  });
});
