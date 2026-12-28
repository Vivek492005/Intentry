import { describe, it, expect } from "vitest";
import { shouldSuggest, specificityScore, selectContext, searchContext, markSuperseded, type ContextItem } from "../../src/core/index.js";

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

describe("search (relevance first)", () => {
  const items = [
    item("c1", "constraint", "Do not add new dependencies", 2),
    item("c2", "constraint", "Never skip or delete a failing test", 2),
    item("c3", "constraint", "Keep the public API of src/index.ts stable", 2),
    item("d1", "decision", "Use Zustand for state management", 1),
    item("d2", "decision", "Keep global state in small Zustand stores, one per feature", 1),
    item("d3", "decision", "Deploy the web app on Vercel", 1),
  ];
  it("puts the matching decisions first and leaves unrelated constraints out (regression: constraints were always listed first)", () => {
    const ids = searchContext(items, { query: "which state management library", budgetTokens: 800, now: NOW }).map((s) => s.item.id);
    expect(ids[0]).toBe("d1");
    expect(ids).toContain("d2");
    for (const c of ["c1", "c2", "c3", "d3"]) expect(ids).not.toContain(c);
  });
  it("still finds a constraint when the query is about it", () => {
    const ids = searchContext(items, { query: "can I skip a failing test", budgetTokens: 800, now: NOW }).map((s) => s.item.id);
    expect(ids[0]).toBe("c2");
  });
  it("leaves out pending, retired and expired items, and respects the budget", () => {
    const more = [
      ...items,
      item("p1", "decision", "Use Redux for state management", 0, { status: "pending" }),
      item("s1", "decision", "Use MobX for state management", 0, { status: "stale" }),
      item("e1", "decision", "Use Jotai for state management", 0, { expiresAt: new Date(NOW.getTime() - 1000).toISOString() }),
    ];
    const ids = searchContext(more, { query: "state management", budgetTokens: 800, now: NOW }).map((s) => s.item.id);
    for (const x of ["p1", "s1", "e1"]) expect(ids).not.toContain(x);
    expect(searchContext(more, { query: "state management", budgetTokens: 9, now: NOW }).length).toBe(1);
    expect(searchContext(more, { query: "kubernetes ingress", budgetTokens: 800, now: NOW })).toEqual([]);
  });
});
