import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addItem, loadStore, saveStore, updateItem, ledgerPathFor, readLedger, historyOf, findConflicts, selectContext,
  renderManagedBlock, summarizeChat, classifyFact, isFailure, languageOf, sentences, isUsable,
} from "../../src/core/index.js";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "intentry-f-")); });

describe("multilingual patterns (#4)", () => {
  it("classifies English and Hinglish constraints and decisions", () => {
    expect(classifyFact("Do not add new dependencies")).toBe("constraint");
    expect(classifyFact("naye dependencies mat add karo")).toBe("constraint");
    expect(classifyFact("legacy folder ko kabhi nahi chhedna")).toBe("constraint");
    expect(classifyFact("sirf standard library use karni hai")).toBe("constraint");
    expect(classifyFact("We will use Postgres for storage")).toBe("decision");
    expect(classifyFact("hum Postgres use karenge")).toBe("decision");
    expect(classifyFact("the weather is nice today")).toBeUndefined();
  });
  it("detects failure reports in both languages and tags language", () => {
    expect(isFailure("abhi bhi same error aa raha hai")).toBe(true);
    expect(isFailure("kaam nahi kar raha")).toBe(true);
    expect(isFailure("it still fails")).toBe(true);
    expect(isFailure("works now, thanks")).toBe(false);
    expect(languageOf("yeh kaam nahi kar raha")).toBe("hinglish");
    expect(languageOf("this does not work")).toBe("english");
  });
  it("rescue brief now captures Hinglish constraints and failed attempts (regression)", () => {
    const s = summarizeChat([
      { role: "user", text: "Ek CSV importer banana hai. Naye dependencies mat add karo." },
      { role: "user", text: "Abhi bhi same error aa raha hai." },
    ]);
    expect(s.constraints.join(" ")).toContain("mat add karo");
    expect(s.failedAttempts.join(" ")).toContain("Abhi bhi");
  });
  it("splits bullets and numbered lists into sentences", () => {
    expect(sentences("- Never touch legacy/\n2) Use pnpm only")).toEqual(["Never touch legacy/", "Use pnpm only"]);
  });
});

describe("ledger (#6)", () => {
  it("appends events instead of rewriting, and replays to the same state", () => {
    const p = join(dir, "store.json");
    const s = loadStore(p);
    const a = addItem(s, { type: "constraint", text: "No new dependencies" });
    saveStore(p, s, { actor: "claude-code" });
    const s2 = loadStore(p);
    updateItem(s2, a.id, { status: "resolved" });
    saveStore(p, s2);
    const { events } = readLedger(ledgerPathFor(p));
    expect(events.map((e) => e.op)).toEqual(["add", "update"]);
    expect(events[0]!.actor).toBe("claude-code");
    expect(historyOf(events, a.id)).toHaveLength(2);
    expect(loadStore(p).items[0]!.status).toBe("resolved");
    expect(JSON.parse(readFileSync(p, "utf8")).items[0].status).toBe("resolved"); // snapshot kept in sync
  });
  it("saving without changes appends nothing", () => {
    const p = join(dir, "store.json");
    const s = loadStore(p);
    addItem(s, { type: "decision", text: "We use Postgres" });
    saveStore(p, s);
    saveStore(p, loadStore(p));
    expect(readLedger(ledgerPathFor(p)).events).toHaveLength(1);
  });
  it("migrates a legacy store.json on first save", () => {
    const p = join(dir, "store.json");
    writeFileSync(p, JSON.stringify({ version: 1, feedback: [], items: [{ id: "old1", type: "constraint", text: "Support Node 20", createdAt: "2026-01-01T00:00:00Z" }] }));
    const s = loadStore(p);
    addItem(s, { type: "decision", text: "We use Vitest" });
    saveStore(p, s);
    expect(existsSync(ledgerPathFor(p))).toBe(true);
    expect(loadStore(p).items.map((i) => i.id)).toContain("old1");
  });
  it("two writers that loaded the same state do not lose each other's items", () => {
    const p = join(dir, "store.json");
    const a = loadStore(p), b = loadStore(p);
    addItem(a, { type: "constraint", text: "Never edit generated files" });
    addItem(b, { type: "decision", text: "We deploy on Fridays only after review" });
    saveStore(p, a, { actor: "claude-code" });
    saveStore(p, b, { actor: "cursor" });
    const texts = loadStore(p).items.map((i) => i.text);
    expect(texts).toEqual(expect.arrayContaining(["Never edit generated files", "We deploy on Fridays only after review"]));
  });
  it("skips a torn or hand-edited ledger line instead of failing", () => {
    const p = join(dir, "store.json");
    const s = loadStore(p);
    addItem(s, { type: "constraint", text: "Keep the public API stable" });
    saveStore(p, s);
    appendFileSync(ledgerPathFor(p), "{ this is not json\n");
    const r = readLedger(ledgerPathFor(p));
    expect(r.badLines).toBe(1);
    expect(loadStore(p).items).toHaveLength(1);
  });
});

describe("conflicts (#9)", () => {
  it("flags different choices in the same category", () => {
    const s = loadStore(join(dir, "c.json"));
    const pg = addItem(s, { type: "decision", text: "We use Postgres for the main database" });
    const lite = addItem(s, { type: "decision", text: "Let's go with SQLite" });
    expect(lite.conflictsWith).toEqual([pg.id]);
    expect(lite.conflicts![0]!.reason).toContain("database");
  });
  it("flags opposite polarity of the same statement", () => {
    const s = loadStore(join(dir, "c2.json"));
    const a = addItem(s, { type: "constraint", text: "Use Redux for global state management" });
    const b = addItem(s, { type: "constraint", text: "Do not use Redux for global state management" });
    expect(b.conflictsWith).toEqual([a.id]);
  });
  it("does not flag unrelated or compatible facts", () => {
    const s = loadStore(join(dir, "c3.json"));
    addItem(s, { type: "decision", text: "We use Postgres" });
    expect(addItem(s, { type: "decision", text: "We use React for the frontend" }).conflictsWith).toBeUndefined();
    expect(findConflicts(s.items, "Write tests for every bug fix", "constraint")).toEqual([]);
  });
  it("flags Redux vs Zustand for state management (regression: README promised it, nothing warned)", () => {
    const s = loadStore(join(dir, "c4.json"));
    const redux = addItem(s, { type: "decision", text: "Use Redux for state management" });
    const zus = addItem(s, { type: "decision", text: "Use Zustand for state management" });
    expect(zus.conflictsWith).toEqual([redux.id]);
    expect(zus.conflicts![0]!.reason).toContain("state management");
  });
  it("flags new auth, queue and search choices", () => {
    const s = loadStore(join(dir, "c5.json"));
    addItem(s, { type: "decision", text: "We use Auth0 for login" });
    addItem(s, { type: "decision", text: "Background jobs go through RabbitMQ" });
    addItem(s, { type: "decision", text: "Product search runs on Elasticsearch" });
    expect(findConflicts(s.items, "Switch sign-in to Clerk", "decision")[0]?.reason).toContain("auth");
    expect(findConflicts(s.items, "Kafka handles the job queue", "decision")[0]?.reason).toContain("queue");
    expect(findConflicts(s.items, "Move search to Meilisearch", "decision")[0]?.reason).toContain("search");
  });
  it("flags two tools for the same purpose even when neither is in a category list", () => {
    const s = loadStore(join(dir, "c6.json"));
    const zod = addItem(s, { type: "constraint", text: "Use zod for request validation." });
    const yup = addItem(s, { type: "constraint", text: "Use yup for request validation and keep schemas in src/schemas" });
    expect(yup.conflictsWith).toEqual([zod.id]);
    expect(yup.conflicts![0]!.reason).toContain("request validation");
    // Hinglish phrasing of the same purpose
    expect(findConflicts(s.items, "request validation ke liye valibot use karo", "constraint").map((c) => c.id)).toContain(zod.id);
  });
  it("does not flag the same tool, a refinement of it, or different purposes", () => {
    const s = loadStore(join(dir, "c7.json"));
    addItem(s, { type: "decision", text: "Use Redux for state management" });
    addItem(s, { type: "decision", text: "Use zod for validation" });
    expect(findConflicts(s.items, "Use Redux for state management", "decision")).toEqual([]);
    expect(findConflicts(s.items, "Use Redux Toolkit for state management", "decision")).toEqual([]);
    expect(findConflicts(s.items, "Use pnpm for installs", "decision")).toEqual([]);
    expect(findConflicts(s.items, "Use a helper for it", "decision")).toEqual([]);
  });
});

describe("pending, task scope and expiry", () => {
  it("pending and expired items are never context, export skips task scope", () => {
    const now = new Date("2026-12-12T12:00:00Z");
    const s = loadStore(join(dir, "p.json"));
    addItem(s, { type: "constraint", text: "Never touch the billing module", status: "pending", now });
    addItem(s, { type: "constraint", text: "Do not touch the auth module today", scope: "task", expiresAt: "2026-12-12T11:00:00Z", now });
    addItem(s, { type: "constraint", text: "Do not touch the payments module this task", scope: "task", expiresAt: "2026-12-13T00:00:00Z", now });
    const sel = selectContext(s.items, { query: "touch module", budgetTokens: 500, now }).map((x) => x.item.text);
    expect(sel).toEqual(["Do not touch the payments module this task"]);
    expect(renderManagedBlock(s.items)).not.toContain("payments");
    expect(isUsable(s.items[0]!, now)).toBe(false);
  });
});
