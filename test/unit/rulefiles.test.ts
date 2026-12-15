import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ruleFileWarnings, loadRecord, isRuleFile, LIMITS } from "../../src/core/index.js";
import { recordInstructionsLoaded } from "../../src/hook.js";
import { initProject } from "../../src/init.js";
import { readAllLog } from "../../src/sessionlog.js";

describe("rule file size warnings (#11)", () => {
  it("warns on long CLAUDE.md, large rules files and a combined AGENTS.md chain over 32 KiB", () => {
    const long = "- rule\n".repeat(LIMITS.claudeLines + 1);
    const big = "x".repeat(LIMITS.claudeChars + 1);
    const w = ruleFileWarnings([
      { path: "CLAUDE.md", text: long },
      { path: ".claude/rules/api.md", text: big },
      { path: ".windsurf/rules/a.md", text: "y".repeat(LIMITS.windsurfChars + 1) },
      { path: "AGENTS.md", text: "a".repeat(20_000) },
      { path: "pkg/AGENTS.md", text: "b".repeat(20_000) },
    ]);
    expect(w.map((x) => x.file)).toEqual(["CLAUDE.md", ".claude/rules/api.md", ".windsurf/rules/a.md", "AGENTS.md, pkg/AGENTS.md"]);
    expect(w[0]!.what).toMatch(/201 lines/);
    expect(w[3]!.what).toMatch(/40000 bytes; Codex stops/);
  });
  it("stays quiet within limits and only treats real rule files as rule files", () => {
    expect(ruleFileWarnings([{ path: "CLAUDE.md", text: "- one rule\n" }, { path: "AGENTS.md", text: "x" }])).toEqual([]);
    expect(["CLAUDE.md", "a/CLAUDE.local.md", ".claude/rules/x.md", "AGENTS.md", ".windsurfrules"].every(isRuleFile)).toBe(true);
    expect(["README.md", "docs/CLAUDE.txt", ".claude/settings.json"].some(isRuleFile)).toBe(false);
  });
});

describe("InstructionsLoaded logging (#11)", () => {
  it("keeps project-relative paths and drops absolute paths outside the project", () => {
    expect(loadRecord({ file_path: "C:\\work\\app\\src\\CLAUDE.md", load_reason: "nested_traversal", memory_type: "Project", trigger_file_path: "C:\\work\\app\\src\\a.ts" }, "C:\\work\\app"))
      .toEqual({ file: "src/CLAUDE.md", reason: "nested_traversal", memoryType: "Project", trigger: "src/a.ts" });
    expect(loadRecord({ file_path: "/home/someone/.claude/CLAUDE.md", memory_type: "User" }, "/work/app")!.file).toBe("(outside project) CLAUDE.md");
    expect(loadRecord({ load_reason: "session_start" }, "/work/app")).toBeUndefined(); // no file: nothing to record
  });

  it("writes a load event to the session log and never fails on odd input", () => {
    const dir = mkdtempSync(join(tmpdir(), "intentry-load-"));
    const store = join(dir, ".intentry", "store.json");
    recordInstructionsLoaded({ hook_event_name: "InstructionsLoaded", cwd: dir, file_path: join(dir, "CLAUDE.md"), load_reason: "session_start", session_id: "s1" }, { INTENTRY_STORE: store } as any);
    recordInstructionsLoaded({ hook_event_name: "InstructionsLoaded", cwd: dir, file_path: 42 } as any, { INTENTRY_STORE: store } as any);
    const log = readAllLog(store);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ event: "load", files: ["CLAUDE.md"], loadReason: "session_start", session: "s1" });
  });

  it("init --log-loads adds the observe-only hook next to the prompt hook, and only when asked", () => {
    const dir = mkdtempSync(join(tmpdir(), "intentry-init-"));
    initProject({ cwd: dir, distDir: "/x/dist", targets: ["claude"], mode: "node", hook: true });
    expect(JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8")).hooks.InstructionsLoaded).toBeUndefined();
    initProject({ cwd: dir, distDir: "/x/dist", targets: ["claude"], mode: "node", hook: true, logLoads: true });
    initProject({ cwd: dir, distDir: "/x/dist", targets: ["claude"], mode: "node", hook: true, logLoads: true }); // idempotent
    const hooks = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8")).hooks;
    expect(hooks.InstructionsLoaded).toHaveLength(1);
    expect(hooks.UserPromptSubmit).toHaveLength(1);
  });
});
