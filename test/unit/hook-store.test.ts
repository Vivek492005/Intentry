import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addItem, loadStore, saveStore, findStoreUp } from "../../src/core/index.js";
import { buildHookOutput, hookStorePath, storeArg } from "../../src/hook.js";

/** A project root (marked by a .git folder) with one rule in its store, and a deep subfolder of it. */
function project(rule: string) {
  const root = mkdtempSync(join(tmpdir(), "intentry-hookstore-"));
  mkdirSync(join(root, ".git"));
  const store = join(root, ".intentry", "store.json");
  const s = loadStore(store);
  addItem(s, { type: "constraint", text: rule });
  saveStore(store, s);
  const sub = join(root, "packages", "app", "src");
  mkdirSync(sub, { recursive: true });
  return { root, store, sub };
}

const NO_LOG = { INTENTRY_LOG: "0" } as NodeJS.ProcessEnv;
const rulesIn = (out: string) => (out ? (JSON.parse(out).hookSpecificOutput.additionalContext.match(/^- \[/gm) ?? []).length : 0);

describe("hook store discovery", () => {
  it("finds the project's store from a subfolder (regression: rules stopped after the agent ran cd)", () => {
    const p = project("Never edit generated files under dist/");
    expect(findStoreUp(p.sub)).toBe(p.store);
    const out = buildHookOutput({ prompt: "fix the build", cwd: p.sub, session_id: "s1" }, NO_LOG);
    expect(rulesIn(out)).toBe(1);
    expect(out).toContain("generated files");
  });

  it("stops at the repository root: a store in a folder above the repo is not used", () => {
    const outer = project("Outer project rule about deployments");
    const inner = join(outer.root, "vendor", "lib");
    mkdirSync(join(inner, ".git"), { recursive: true });
    mkdirSync(join(inner, "src"));
    expect(findStoreUp(join(inner, "src"))).toBeUndefined();
    expect(rulesIn(buildHookOutput({ prompt: "deployments", cwd: join(inner, "src") }, NO_LOG))).toBe(0);
  });

  it("finds a store whose snapshot is missing but whose ledger exists", () => {
    const p = project("Keep the ledger append-only");
    rmSync(p.store);
    expect(findStoreUp(p.sub)).toBe(p.store);
  });

  it("INTENTRY_STORE still wins over the search", () => {
    const p = project("Rule from the folder's own project");
    const other = project("Rule from the pinned store");
    const out = buildHookOutput({ prompt: "rule", cwd: p.sub }, { ...NO_LOG, INTENTRY_STORE: other.store });
    expect(out).toContain("pinned store");
    expect(out).not.toContain("own project");
    expect(hookStorePath(p.sub, { INTENTRY_STORE: other.store })).toBe(other.store);
  });

  it("falls back to the folder's own (empty) store when there is none", () => {
    const loose = mkdtempSync(join(tmpdir(), "intentry-nostore-"));
    mkdirSync(join(loose, ".git"));
    expect(hookStorePath(loose, {})).toBe(join(loose, ".intentry", "store.json"));
    expect(buildHookOutput({ prompt: "anything", cwd: loose }, NO_LOG)).toBe("");
  });
});

describe("hook --store argument", () => {
  it("reads --store <path> and --store=<path> as absolute paths", () => {
    expect(storeArg(["--intentry", "--store", "/data/s.json"])).toBe(resolve("/data/s.json"));
    expect(storeArg(["--store=rel/s.json", "--intentry"])).toBe(resolve("rel/s.json"));
  });

  it("ignores a missing value instead of taking the next flag", () => {
    expect(storeArg(["--store"])).toBeUndefined();
    expect(storeArg(["--store", "--intentry"])).toBeUndefined();
    expect(storeArg(["--store="])).toBeUndefined();
    expect(storeArg(["--intentry"])).toBeUndefined();
  });
});
