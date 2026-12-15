import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCsvRows, parseLearnings, loadStore } from "../../src/core/index.js";
import { run } from "../../src/cli.js";

describe("importing learned rules (#6)", () => {
  it("parses quoted CSV fields with commas, doubled quotes and line breaks", () => {
    expect(parseCsvRows('a,b\n"x, y","say ""hi""\nthere"\n')).toEqual([["a", "b"], ["x, y", 'say "hi"\nthere']]);
  });

  it("reads a learnings CSV by its text and path columns", () => {
    const csv = 'id,Learning,File Path,created\n1,"Use the repo\'s logger, never console.log",src/server/,2026-11-01\n2,ok,,\n';
    expect(parseLearnings("learnings.csv", csv)).toEqual([{ type: "constraint", text: "In src/server/: Use the repo's logger, never console.log" }]);
    expect(() => parseLearnings("x.csv", "a,b\n1,2\n")).toThrow(/headers are: a, b/);
  });

  it("reads JSON lists and Markdown bullets, skipping Intentry's own managed block", () => {
    expect(parseLearnings("rules.json", JSON.stringify({ rules: [{ content: "Never call the payments API from tests", paths: ["tests/"] }, "We decided to use pnpm workspaces"] })))
      .toEqual([{ type: "constraint", text: "In tests/: Never call the payments API from tests" }, { type: "decision", text: "We decided to use pnpm workspaces" }]);
    const md = "# Learned\n- Do not mock the database in integration tests\n<!-- intentry:start -->\n- Already ours, skip me\n<!-- intentry:end -->\n1. Always validate webhook signatures\n";
    expect(parseLearnings("BUGBOT.md", md).map((f) => f.text)).toEqual(["Do not mock the database in integration tests", "Always validate webhook signatures"]);
  });

  it("redacts secrets and stores everything as pending", async () => {
    const dir = mkdtempSync(join(tmpdir(), "intentry-learn-"));
    const store = join(dir, ".intentry", "store.json");
    const f = join(dir, "learnings.csv");
    writeFileSync(f, "learning\nNever log the token ghp_0123456789abcdefghijklmnopqrstuvwxyzAB in CI\nAlways pin GitHub Actions to a commit SHA\n");
    const out: string[] = [];
    const prev = process.env.INTENTRY_STORE;
    process.env.INTENTRY_STORE = store;
    try {
      expect(await run(["import", "--learnings", f], { out: (s) => out.push(s), err: (s) => out.push(s) })).toBe(0);
    } finally { if (prev === undefined) delete process.env.INTENTRY_STORE; else process.env.INTENTRY_STORE = prev; }
    const items = loadStore(store).items;
    expect(items).toHaveLength(2);
    expect(items.every((i) => i.status === "pending" && i.source?.startsWith("learnings:"))).toBe(true);
    expect(items.map((i) => i.text).join(" ")).not.toContain("ghp_0123");
  });
});
