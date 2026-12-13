import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import {
  textAnchors, anchorsOf, inferMoves, followAnchor, anchorExists, proposeRenames, renderRenames, loadStore,
  type FileRename, type CheckSpec,
} from "../../src/core/index.js";
import { fileRenames, trackedFiles } from "../../src/verify.js";

const r = (from: string, to: string, sha = "c1"): FileRename => ({ from, to, sha });

describe("rules that follow renames: anchors (#4)", () => {
  it("finds path-like words in rule text, but not URLs or and/or", () => {
    expect(textAnchors("Never edit migrations/ or src/legacy/api.ts; see https://x.dev/a/b and/or ask.")).toEqual(["migrations/", "src/legacy/api.ts"]);
    expect(textAnchors("Keep db/**/*.sql untouched")).toEqual(["db/**/*.sql"]);
    expect(textAnchors("Use read/write locks")).toEqual([]);
  });

  it("collects anchors from the check, waivers and text", () => {
    const a = anchorsOf({ text: "Do not touch migrations/", check: { kind: "protected-paths", paths: ["migrations/"] }, waivers: [{ id: "w1", paths: ["tools/"], reason: "r", until: "x", by: "h", createdAt: "x" }] });
    expect(a.map((x) => `${x.where}:${x.value}`)).toEqual(["check:migrations/", "waiver:tools/", "text:migrations/"]);
    expect(anchorsOf({ text: "no new deps", check: { kind: "no-new-deps" } })).toEqual([]);
  });
});

describe("rules that follow renames: inferring moves", () => {
  it("infers a folder move from file renames, stripping common trailing folders", () => {
    const m = inferMoves([r("src/legacy/a/x.ts", "src/old/a/x.ts"), r("src/legacy/b.ts", "src/old/b.ts")]);
    expect(m.filter((x) => x.kind === "dir").map((x) => `${x.from}->${x.to}`)).toEqual(expect.arrayContaining(["src/legacy/->src/old/"]));
    expect(inferMoves([r("migrations/1.sql", "db/migrations/1.sql")]).find((x) => x.kind === "dir")).toMatchObject({ from: "migrations/", to: "db/migrations/" });
  });

  it("does not treat a folder split across two places as a move", () => {
    const m = inferMoves([r("lib/a.ts", "core/a.ts"), r("lib/b.ts", "util/b.ts")]);
    expect(m.filter((x) => x.kind === "dir")).toEqual([]);
    expect(followAnchor("lib/", m)).toBeUndefined();
    expect(followAnchor("lib/a.ts", m)?.to).toBe("core/a.ts"); // single files still follow
  });

  it("follows chains of moves in order, and keeps globs and a leading slash", () => {
    const m = inferMoves([r("a/x.sql", "b/x.sql", "c1"), r("b/x.sql", "c/x.sql", "c2")]);
    expect(followAnchor("a/", m)).toEqual({ to: "c/", via: "c2" });
    expect(followAnchor("a/**/*.sql", m)?.to).toBe("c/**/*.sql");
    expect(followAnchor("/a", m)?.to).toBe("/c");
    expect(followAnchor("other/", m)).toBeUndefined();
  });
});

describe("rules that follow renames: proposals", () => {
  const check: CheckSpec = { kind: "protected-paths", paths: ["migrations/"] };
  const files = ["db/migrations/1.sql", "src/app.ts"];
  const renames = [r("migrations/1.sql", "db/migrations/1.sql", "abc12345")];

  it("proposes the update to text, check and waivers, and only for anchors that are gone", () => {
    const res = proposeRenames([{ id: "k1", text: "Never edit migrations/ by hand", check, waivers: [{ id: "w1", paths: ["migrations/"], reason: "r", until: "x", by: "h", createdAt: "x" }] }], renames, files);
    expect(res.proposals).toHaveLength(1);
    const p = res.proposals[0]!;
    expect(p.next.text).toBe("Never edit db/migrations/ by hand");
    expect(p.next.check).toEqual({ kind: "protected-paths", paths: ["db/migrations/"] });
    expect(p.next.waivers![0]!.paths).toEqual(["db/migrations/"]);
    expect(p.changes.every((c) => c.via === "abc12345")).toBe(true);
    expect(renderRenames(res)).toMatch(/migrations\/\s+->\s+db\/migrations\//);
    // anchor still exists: nothing to do
    expect(proposeRenames([{ id: "k1", text: "Never edit src/app.ts", check: { kind: "no-new-deps" } }], [r("src/app.ts", "src/main.ts")], files).proposals).toEqual([]);
  });

  it("reports rot: anchors that match nothing and no rename explains", () => {
    const res = proposeRenames([{ id: "k2", text: "Never edit legacy/ files", check: { kind: "protected-paths", paths: ["legacy/"] } }], renames, files);
    expect(res.proposals).toEqual([]);
    expect(res.rot.map((x) => x.anchor.where)).toEqual(["check", "text"]);
    expect(res.rot[0]!.note).toMatch(/no rename/);
    expect(anchorExists("legacy/", files)).toBe(false);
  });

  it("skips retired rules", () => {
    expect(proposeRenames([{ id: "k3", text: "Never edit migrations/", status: "stale", check }], renames, files)).toMatchObject({ proposals: [], rot: [], anchors: 0 });
  });
});

describe("rules that follow renames: real git history and CLI", () => {
  it("reads a git mv from history, proposes, refuses an agent, and applies for a human", async () => {
    const root = mkdtempSync(join(tmpdir(), "intentry-rn-"));
    const git = (...a: string[]) => execFileSync("git", a, { cwd: root, stdio: "pipe" }).toString();
    git("init", "-q");
    mkdirSync(join(root, "migrations"));
    writeFileSync(join(root, "migrations", "001.sql"), "create table a (id int);\n".repeat(5));
    writeFileSync(join(root, "migrations", "002.sql"), "create table b (id int);\n".repeat(5));
    git("add", "-A"); git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
    mkdirSync(join(root, "db"));
    git("mv", "migrations", "db/migrations");
    git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "move migrations under db");

    const renames = fileRenames(root, 50);
    expect(renames.map((x) => `${x.from}->${x.to}`).sort()).toEqual(["migrations/001.sql->db/migrations/001.sql", "migrations/002.sql->db/migrations/002.sql"]);
    expect(trackedFiles(root)).toContain("db/migrations/001.sql");

    const { run } = await import("../../src/cli.js");
    const prev = { store: process.env.INTENTRY_STORE, agent: process.env.INTENTRY_AGENT, cwd: process.cwd() };
    const sp = join(root, ".intentry", "store.json");
    process.env.INTENTRY_STORE = sp;
    delete process.env.INTENTRY_AGENT;
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(s) };
    try {
      process.chdir(root);
      await run(["remember", "--type", "constraint", "Never edit migrations/ by hand"], io);
      const id = loadStore(sp).items[0]!.id;
      await run(["check", "add", id, "--kind", "protected-paths", "--paths", "migrations/"], io);
      out.length = 0;
      expect(await run(["renames"], io)).toBe(0);
      expect(out.join("\n")).toMatch(/1 rule\(s\) can follow a rename/);
      process.env.INTENTRY_AGENT = "claude-code";
      expect(await run(["renames", "apply", "--all"], io)).not.toBe(0);
      expect(loadStore(sp).items[0]!.check).toEqual({ kind: "protected-paths", paths: ["migrations/"] });
      delete process.env.INTENTRY_AGENT;
      expect(await run(["renames", "apply", "--all"], io)).toBe(0);
      const item = loadStore(sp).items[0]!;
      expect(item.text).toBe("Never edit db/migrations/ by hand");
      expect(item.check).toEqual({ kind: "protected-paths", paths: ["db/migrations/"] });
      out.length = 0;
      expect(await run(["renames"], io)).toBe(0);
      expect(out.join("\n")).toMatch(/0 rule\(s\) can follow a rename, 0 anchor\(s\) point at nothing/);
    } finally {
      process.chdir(prev.cwd);
      for (const [k, v] of [["INTENTRY_STORE", prev.store], ["INTENTRY_AGENT", prev.agent]] as const) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
  });
});
