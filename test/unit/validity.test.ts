import { describe, it, expect } from "vitest";
import { itemsAt, staleItems, textAnchors, type ContextItem, type LedgerEvent } from "../../src/core/index.js";

const item = (id: string, text: string, createdAt: string, extra: Partial<ContextItem> = {}): ContextItem =>
  ({ id, type: "constraint", text, createdAt, status: "active", ...extra }) as ContextItem;
const add = (at: string, i: ContextItem): LedgerEvent => ({ v: 1, at, actor: "human", op: "add", item: i });
const upd = (at: string, i: ContextItem): LedgerEvent => ({ v: 1, at, actor: "human", op: "update", item: i });

describe("rules over time (#9)", () => {
  const a = item("a", "Use pnpm", "2026-01-01T00:00:00Z");
  const b = item("b", "No new deps", "2026-03-01T00:00:00Z");
  const events = [add(a.createdAt, a), add(b.createdAt, b), upd("2026-06-01T00:00:00Z", { ...a, status: "stale" })];

  it("replays the ledger to a moment: added later is absent, retired later is still there", () => {
    expect(itemsAt(events, new Date("2026-02-01")).map((i) => i.id)).toEqual(["a"]);
    expect(itemsAt(events, new Date("2026-04-01")).map((i) => i.id).sort()).toEqual(["a", "b"]);
    expect(itemsAt(events, new Date("2026-07-01")).map((i) => i.id)).toEqual(["b"]);
  });

  it("honours expiry as of that moment", () => {
    const t = item("t", "Do not touch db/", "2026-01-01T00:00:00Z", { expiresAt: "2026-01-10T00:00:00Z" });
    expect(itemsAt([add(t.createdAt, t)], new Date("2026-01-05")).map((i) => i.id)).toEqual(["t"]);
    expect(itemsAt([add(t.createdAt, t)], new Date("2026-01-20"))).toEqual([]);
  });
});

describe("stale rules (#9)", () => {
  const now = new Date("2026-12-15T00:00:00Z");
  it("reports rules never or not recently delivered, but not young ones", () => {
    const old = item("old", "Use pnpm", "2026-01-01T00:00:00Z");
    const quiet = item("quiet", "No new deps", "2026-01-01T00:00:00Z");
    const fresh = item("fresh", "Log in UTC", "2026-12-01T00:00:00Z");
    const used = item("used", "Keep the API", "2026-01-01T00:00:00Z");
    const rows = staleItems({ items: [old, quiet, fresh, used], now, days: 90, injects: [
      { at: "2026-05-01T00:00:00Z", itemIds: ["quiet"] }, { at: "2026-12-10T00:00:00Z", itemIds: ["used"] },
    ] });
    expect(rows.map((r) => r.id)).toEqual(["old", "quiet"]);
    expect(rows[0]!.reasons[0]).toMatch(/never delivered/);
    expect(rows[1]!.reasons[0]).toMatch(/not delivered in 90 days \(last 2026-05-01\)/);
  });

  it("reports a path anchor that no tracked file matches, and skips task-scoped and pending items", () => {
    const anchored = item("p", "Do not edit src/legacy/", "2026-12-10T00:00:00Z", { check: { kind: "protected-paths", paths: ["src/legacy/"] } });
    const task = item("t", "Only touch api/", "2026-01-01T00:00:00Z", { scope: "task" });
    const pending = item("q", "Maybe", "2026-01-01T00:00:00Z", { status: "pending" });
    const rows = staleItems({ items: [anchored, task, pending], now, injects: [], files: ["src/app.ts"] });
    expect(rows.map((r) => r.id)).toEqual(["p"]);
    expect(rows[0]!.reasons.join(" ")).toMatch(/anchor src\/legacy\/ matches no tracked file/);
    expect(staleItems({ items: [anchored], now, injects: [], files: ["src/legacy/a.ts"] })).toEqual([]);
  });
});

describe("path anchors in rule text", () => {
  it("ignores home-folder and environment paths, which are not repository files", () => {
    expect(textAnchors("Never edit ~/.codex/config.toml or $HOME/.npmrc or %APPDATA%/x/y.json")).toEqual([]);
    expect(textAnchors("Do not touch src/legacy/ or ./db/schema.sql")).toEqual(["src/legacy/", "./db/schema.sql"]);
  });
});
