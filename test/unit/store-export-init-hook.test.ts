import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addItem, loadStore, saveStore, renderManagedBlock, upsertManagedBlock, BLOCK_START, BLOCK_END } from "../../src/core/index.js";
import { initProject } from "../../src/init.js";
import { buildHookOutput } from "../../src/hook.js";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "intentry-")); });

describe("store", () => {
  it("round-trips, redacts on write, supersedes near-duplicates", () => {
    const p = join(dir, "s", "store.json");
    const s = loadStore(p);
    const a = addItem(s, { type: "constraint", text: "Never commit API_KEY=abcdef123456 to git" });
    expect(a.text).toContain("[REDACTED");
    const b = addItem(s, { type: "decision", text: "use postgres for storage layer" });
    const c = addItem(s, { type: "decision", text: "use postgres for storage layer" });
    expect(c.supersedes).toBe(b.id);
    saveStore(p, s);
    const re = loadStore(p);
    expect(re.items.find((i) => i.id === b.id)!.status).toBe("stale");
    expect(re.items).toHaveLength(3);
  });
  it("survives a corrupt store file by backing it up", () => {
    const p = join(dir, "store.json");
    writeFileSync(p, "{ not json");
    const s = loadStore(p);
    expect(s.items).toEqual([]);
    expect(readdirSync(dir).some((f) => f.startsWith("store.json.corrupt-"))).toBe(true);
  });
  it("rejects empty text", () => {
    expect(() => addItem(loadStore(join(dir, "x.json")), { type: "doc", text: "   " })).toThrow();
  });
  it("saves with owner-only permissions (0600) on POSIX", () => {
    if (process.platform === "win32") return;
    const p = join(dir, "perm.json");
    saveStore(p, { version: 1, items: [], feedback: [] });
    expect((require("node:fs").statSync(p).mode & 0o777).toString(8)).toBe("600");
  });
});

describe("export managed block", () => {
  it("inserts, replaces and is idempotent without touching user content", () => {
    const s = loadStore(join(dir, "s.json"));
    addItem(s, { type: "constraint", text: "No new dependencies" });
    const block = renderManagedBlock(s.items);
    const original = "# My AGENTS.md\n\nHand-written rules.\n";
    const once = upsertManagedBlock(original, block);
    expect(once.startsWith(original)).toBe(true);
    expect(upsertManagedBlock(once, block)).toBe(once);
    addItem(s, { type: "constraint", text: "Support Node 20" });
    const twice = upsertManagedBlock(once, renderManagedBlock(s.items));
    expect(twice).toContain("Support Node 20");
    expect(twice.split(BLOCK_START)).toHaveLength(2);
    expect(twice.split(BLOCK_END)).toHaveLength(2);
    expect(twice).toContain("Hand-written rules.");
  });
});

describe("init", () => {
  const opts = (cwd: string) => ({ cwd, distDir: "/opt/intentry/dist", targets: ["claude", "cursor"] as ("claude" | "cursor")[], mode: "node" as const, hook: true });
  it("creates configs, is idempotent, preserves unrelated settings, backs up once", () => {
    mkdirSync(join(dir, ".claude"), { recursive: true });
    writeFileSync(join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { other: { command: "x" } } }));
    writeFileSync(join(dir, ".claude", "settings.json"), JSON.stringify({ permissions: { allow: ["Bash(ls)"] }, hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: "echo mine" }] }] } }));
    const r1 = initProject(opts(dir));
    expect(r1.changed.length).toBeGreaterThan(0);
    const mcp = JSON.parse(readFileSync(join(dir, ".mcp.json"), "utf8"));
    expect(Object.keys(mcp.mcpServers).sort()).toEqual(["intentry", "other"]);
    const st = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8"));
    expect(st.permissions.allow).toEqual(["Bash(ls)"]);
    const cmds = st.hooks.UserPromptSubmit.flatMap((g: any) => g.hooks.map((h: any) => h.command));
    expect(cmds).toContain("echo mine");
    expect(cmds.filter((c: string) => c.includes("--intentry"))).toHaveLength(1);
    expect(existsSync(join(dir, ".mcp.json.bak"))).toBe(true);
    expect(existsSync(join(dir, ".cursor", "mcp.json"))).toBe(true);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toContain(".intentry/");
    // second run: nothing changes
    const r2 = initProject(opts(dir));
    expect(r2.changed).toEqual([]);
    const st2 = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8"));
    expect(st2).toEqual(st);
  });
  it("refuses to overwrite invalid JSON", () => {
    writeFileSync(join(dir, ".mcp.json"), "{ broken");
    expect(() => initProject(opts(dir))).toThrow(/not valid JSON/);
    expect(readFileSync(join(dir, ".mcp.json"), "utf8")).toBe("{ broken");
  });
});

describe("hook", () => {
  it("adds constraints + detected error as additionalContext; valid shape", () => {
    const p = join(dir, "store.json");
    const s = loadStore(p);
    addItem(s, { type: "constraint", text: "Do not add new dependencies" });
    saveStore(p, s);
    const out = buildHookOutput({ prompt: "fix this\nTypeError: x is not a function\n    at f (/a/b.js:1:2)", cwd: dir }, { INTENTRY_STORE: p } as any);
    const j = JSON.parse(out);
    expect(j.hookSpecificOutput.hookEventName).toBe("UserPromptSubmit");
    expect(j.hookSpecificOutput.additionalContext).toContain("Do not add new dependencies");
    expect(j.hookSpecificOutput.additionalContext).toContain("TypeError");
  });
  it("outputs nothing when disabled, empty prompt, or nothing relevant", () => {
    const p = join(dir, "empty.json");
    expect(buildHookOutput({ prompt: "hello" }, { INTENTRY_STORE: p, INTENTRY_HOOK_DISABLE: "1" } as any)).toBe("");
    expect(buildHookOutput({ prompt: "  " }, { INTENTRY_STORE: p } as any)).toBe("");
    expect(buildHookOutput({ prompt: "hello there" }, { INTENTRY_STORE: p } as any)).toBe("");
  });
  it("never leaks secrets even if present in the store text", () => {
    const p = join(dir, "s2.json");
    writeFileSync(p, JSON.stringify({ version: 1, feedback: [], items: [{ id: "x", type: "constraint", text: "use AKIAIOSFODNN7EXAMPLE for deploys", createdAt: new Date().toISOString() }] }));
    const out = buildHookOutput({ prompt: "deploy now" }, { INTENTRY_STORE: p } as any);
    expect(out).not.toContain("AKIAIOSFODNN7EXAMPLE");
  });
});
