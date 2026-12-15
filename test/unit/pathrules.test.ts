import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { anchorGlob, pathGroups, renderPathRules, type ContextItem } from "../../src/core/index.js";
import { run } from "../../src/cli.js";

const item = (id: string, text: string, extra: Partial<ContextItem> = {}): ContextItem =>
  ({ id, type: "constraint", text, createdAt: "2026-12-01T00:00:00Z", status: "active", ...extra }) as ContextItem;

describe("path-scoped export (#5a)", () => {
  it("turns anchors into globs", () => {
    expect(["src/legacy/", "src/legacy", "./db/schema.sql", "src/**/*.ts"].map(anchorGlob)).toEqual(["src/legacy/**", "src/legacy/**", "db/schema.sql", "src/**/*.ts"]);
  });

  it("groups rules by the paths they name and leaves pathless, task and pending rules out", () => {
    const g = pathGroups([
      item("a", "Never edit src/legacy/ by hand"),
      item("b", "Do not touch it", { check: { kind: "protected-paths", paths: ["src/legacy/"] } }),
      item("c", "Use pnpm"),
      item("d", "Only edit api/", { scope: "task" }),
      item("e", "Maybe keep db/schema.sql stable", { status: "pending" }),
    ]);
    expect(g).toHaveLength(1);
    expect(g[0]!.globs).toEqual(["src/legacy/**"]);
    expect(g[0]!.items.map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("writes each agent's frontmatter", () => {
    const g = pathGroups([item("a", "Never edit src/legacy/ or db/schema.sql by hand")]);
    const [claude] = renderPathRules("claude-rules", g), [cursor] = renderPathRules("cursor-rules", g), [copilot] = renderPathRules("copilot-paths", g);
    expect(claude!.path).toBe(".claude/rules/intentry-db-schema-sql-and-1.md");
    expect(claude!.content).toMatch(/^---\npaths:\n {2}- "db\/schema.sql"\n {2}- "src\/legacy\/\*\*"\n---/);
    expect(cursor!.path).toMatch(/^\.cursor\/rules\/.*\.mdc$/);
    expect(cursor!.content).toMatch(/globs: db\/schema.sql,src\/legacy\/\*\*\nalwaysApply: false/);
    expect(copilot!.path).toMatch(/^\.github\/instructions\/.*\.instructions\.md$/);
    expect(copilot!.content).toMatch(/applyTo: "db\/schema.sql,src\/legacy\/\*\*"/);
  });

  it("export --to replaces only its own old files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "intentry-paths-"));
    execFileSync("git", ["init", "-q"], { cwd: dir });
    mkdirSync(join(dir, ".claude", "rules"), { recursive: true });
    writeFileSync(join(dir, ".claude", "rules", "team.md"), "---\npaths:\n  - \"x/**\"\n---\nours, keep\n");
    writeFileSync(join(dir, ".claude", "rules", "intentry-handwritten.md"), "no marker, so not ours\n");
    const prev = process.cwd(), prevStore = process.env.INTENTRY_STORE;
    process.chdir(dir);
    process.env.INTENTRY_STORE = join(dir, ".intentry", "store.json");
    const io = { out: () => {}, err: () => {} };
    try {
      await run(["remember", "--type", "constraint", "Never edit src/legacy/ by hand"], io);
      expect(await run(["export", "--to", "claude-rules"], io)).toBe(0);
      const first = readdirSync(join(dir, ".claude", "rules")).sort();
      expect(first).toEqual(["intentry-handwritten.md", "intentry-src-legacy.md", "team.md"]);
      await run(["retire", ...JSON.parse(readFileSync(process.env.INTENTRY_STORE!, "utf8")).items.map((i: ContextItem) => i.id)], io);
      expect(await run(["export", "--to", "claude-rules"], io)).toBe(0);
      expect(existsSync(join(dir, ".claude", "rules", "intentry-src-legacy.md"))).toBe(false);
      expect(existsSync(join(dir, ".claude", "rules", "intentry-handwritten.md"))).toBe(true);
      expect(existsSync(join(dir, ".claude", "rules", "team.md"))).toBe(true);
    } finally {
      process.chdir(prev);
      if (prevStore === undefined) delete process.env.INTENTRY_STORE; else process.env.INTENTRY_STORE = prevStore;
    }
  });
});
