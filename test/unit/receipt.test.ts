import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { buildReceipt, renderReceipt, loadStore, type ContextItem, type CheckResult } from "../../src/core/index.js";
import { readAllLog } from "../../src/sessionlog.js";

const now = new Date("2026-12-13T12:00:00Z");
const item = (id: string, text: string, extra: Partial<ContextItem> = {}): ContextItem => ({ id, type: "constraint", text, status: "active", createdAt: "2026-12-01T00:00:00Z", source: "cli", ...extra } as ContextItem);
const result = (id: string, status: CheckResult["status"]): CheckResult => ({ id, text: id, kind: "protected-paths", status, details: [] });

describe("delivery-to-check receipt (#7)", () => {
  const items = [
    item("k1", "Never edit db/migrations/ by hand", { check: { kind: "protected-paths", paths: ["db/migrations/"] } }),
    item("k2", "Do not add new dependencies", { check: { kind: "no-new-deps" } }),
    item("k3", "Use the logger in src/log.ts, never console.log"),
    item("k4", "Write docs in British English"),
    item("k5", "Old rule about src/log.ts", { status: "stale" }),
  ];
  const results = [result("k1", "violation"), result("k2", "pass")];
  const log = [
    { at: "2026-12-13T10:00:00Z", event: "inject", session: "s1", itemIds: ["k2"] },
    { at: "2026-12-10T10:00:00Z", event: "inject", session: "s0", itemIds: ["k3"] }, // before the branch
  ];

  it("joins delivered, checked and passed per relevant rule, and marks gaps", () => {
    const r = buildReceipt({ items, results, log, since: new Date("2026-12-12T00:00:00Z"), changedFiles: ["db/migrations/7.sql", "src/log.ts"], query: "add logging", now });
    const by = Object.fromEntries(r.rows.map((x) => [x.id, x]));
    expect(Object.keys(by).sort()).toEqual(["k1", "k2", "k3"]); // k4 unrelated, k5 retired
    expect(by.k1).toMatchObject({ delivered: false, check: "violation", gap: false });
    expect(by.k2).toMatchObject({ delivered: true, check: "pass", gap: false });
    expect(by.k3).toMatchObject({ delivered: false, gap: true }); // relevant, but neither delivered nor checked
    expect(by.k3!.why).toContain("names a changed path");
    expect(r.rows[0]!.id).toBe("k3"); // gaps first
    const md = renderReceipt(r);
    expect(md).toMatch(/\| Use the logger in src\/log\.ts, never console\.log \*\*\(gap\)\*\* \| no \| no \| - \|/);
    expect(md).toMatch(/3 relevant rule\(s\): 1 delivered, 2 checked, 1 failed, 1 gap\(s\)/);
  });

  it("says delivery is unknown when there is no session log (CI)", () => {
    const r = buildReceipt({ items, results, log: [], since: new Date("2026-12-12T00:00:00Z"), changedFiles: ["db/migrations/7.sql"], query: "", now });
    expect(r.rows.every((x) => x.delivered === undefined)).toBe(true);
    expect(renderReceipt(r)).toMatch(/Delivery unknown/);
    expect(renderReceipt({ since: now.toISOString(), sessions: 0, logKnown: false, rows: [] })).toMatch(/no stored rule/);
  });

  it("runs end to end on a branch: verify records outcomes, receipt reads them back", async () => {
    const root = mkdtempSync(join(tmpdir(), "intentry-rc-"));
    const git = (...a: string[]) => execFileSync("git", a, { cwd: root, stdio: "pipe" }).toString();
    const commit = (m: string) => { git("add", "-A"); git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", m); };
    git("init", "-q", "-b", "main");
    mkdirSync(join(root, "db", "migrations"), { recursive: true });
    writeFileSync(join(root, "db", "migrations", "1.sql"), "create table a(id int);\n");
    commit("init");
    git("checkout", "-q", "-b", "feature");
    writeFileSync(join(root, "db", "migrations", "1.sql"), "create table a(id bigint);\n");
    commit("widen id column");

    const { run } = await import("../../src/cli.js");
    const prev = { store: process.env.INTENTRY_STORE, agent: process.env.INTENTRY_AGENT, cwd: process.cwd() };
    const sp = join(root, ".intentry", "store.json");
    process.env.INTENTRY_STORE = sp;
    delete process.env.INTENTRY_AGENT;
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(s) };
    try {
      process.chdir(root);
      await run(["remember", "--type", "constraint", "Never edit db/migrations/ by hand"], io);
      const id = loadStore(sp).items[0]!.id;
      await run(["check", "add", id, "--kind", "protected-paths", "--paths", "db/migrations/"], io);
      appendFileSync(join(root, ".intentry", "session.log.jsonl"), JSON.stringify({ at: new Date().toISOString(), channel: "hook", event: "inject", actor: "claude-code", session: "sess-1", itemIds: [id] }) + "\n");
      expect(await run(["verify", "--base", "main"], io)).toBe(1);
      const outcome = readAllLog(sp).filter((e) => e.event === "outcome").at(-1)!;
      expect(outcome).toMatchObject({ item: id, status: "violation", agent: "claude-code", attribution: "recent-inject", session: "sess-1", delivered: true, files: ["db/migrations/1.sql"] });
      out.length = 0;
      expect(await run(["receipt", "--base", "main"], io)).toBe(0);
      expect(out.join("\n")).toMatch(/\| Never edit db\/migrations\/ by hand \| yes \| yes \| FAIL \|/);
      out.length = 0;
      expect(await run(["report", "agents"], io)).toBe(0);
      expect(out.join("\n")).toMatch(/claude-code\s+0% compliant\s+\(0\/1 runs\)/);
    } finally {
      process.chdir(prev.cwd);
      for (const [k, v] of [["INTENTRY_STORE", prev.store], ["INTENTRY_AGENT", prev.agent]] as const) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
  });
});
