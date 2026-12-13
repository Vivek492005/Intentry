import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  makeWaiver, parseUntil, waiverState, revokeWaiver, applyWaivers, waiverProblem, renderWaivers, runChecks, memoryRepo, loadStore,
  MAX_WAIVER_DAYS, type CheckSpec, type Waiver,
} from "../../src/core/index.js";
import { exportChecks, readChecksFile, writeChecksFile, exitCodeFor } from "../../src/verify.js";

const now = new Date("2026-12-13T12:00:00Z");
const protect: CheckSpec = { kind: "protected-paths", paths: ["migrations/", "tools/"] };
const rule = (waivers?: Waiver[]) => ({ id: "k1", text: "Never edit migrations or tools", check: protect, ...(waivers ? { waivers } : {}) });
const waive = (o: Partial<Parameters<typeof makeWaiver>[1]>, at = now) =>
  makeWaiver({ check: protect }, { reason: "tools migration in progress", until: "2027-01-31", by: "human", ...o }, at);
const repo = memoryRepo({ "tools/build.js": { base: "a", current: "b" }, "migrations/001.sql": { base: undefined, current: "x" }, "src/app.js": { base: "a", current: "b" } });

describe("waivers: granting (#3)", () => {
  it("needs a reason, a scope and a future date within the limit", () => {
    expect(() => waive({ reason: "" , paths: ["tools/"] })).toThrow(/reason/);
    expect(() => waive({})).toThrow(/--paths .* --all-files/);
    expect(() => waive({ paths: ["tools/"], allFiles: true })).toThrow(/either/);
    expect(() => waive({ paths: ["tools/"], until: "2026-12-01" })).toThrow(/future/);
    expect(() => waive({ paths: ["tools/"], until: "2027-06-01" })).toThrow(new RegExp(`${MAX_WAIVER_DAYS} days`));
    expect(() => waive({ paths: ["tools/"], until: "soon" })).toThrow(/date/);
    expect(() => makeWaiver({}, { reason: "because of x", until: "2027-01-01", by: "human", allFiles: true }, now)).toThrow(/no check/);
    expect(() => makeWaiver({ check: { kind: "command", run: "npm test", approvedBy: "human", approvedAt: "x" } }, { reason: "flaky suite", until: "2027-01-01", by: "human", paths: ["a/"] }, now)).toThrow(/all-files/);
  });

  it("treats a bare date as the end of that day (UTC) and gives each waiver a distinct id", () => {
    expect(parseUntil("2027-01-31", now)).toBe("2027-01-31T23:59:59.999Z");
    const a = waive({ paths: ["tools/"] });
    const b = makeWaiver({ check: protect, waivers: [a] }, { reason: "tools migration in progress", until: "2027-01-31", by: "human", paths: ["tools/"] }, now);
    expect(a.id).toMatch(/^w[0-9a-f]{6}$/);
    expect(b.id).not.toBe(a.id);
  });
});

describe("waivers: verify honours them, then flags their end", () => {
  it("hides only the waived paths from the check while it holds", () => {
    const w = waive({ paths: ["tools/"] });
    const [r] = runChecks([rule([w])], repo, now);
    expect(r!.status).toBe("violation"); // migrations/ is still protected
    expect(r!.details.join("\n")).toMatch(/changed migrations\/001\.sql/);
    expect(r!.details.join("\n")).not.toMatch(/changed tools\/build\.js/);
    expect(r!.details.join("\n")).toMatch(new RegExp(`not checked: 1 file\\(s\\) under waiver ${w.id}`));
    const onlyTools = memoryRepo({ "tools/build.js": { base: "a", current: "b" } });
    expect(runChecks([rule([w])], onlyTools, now)[0]!.status).toBe("pass");
  });

  it("skips the whole check for an --all-files waiver, which does not fail verify", () => {
    const w = waive({ allFiles: true });
    const [r] = runChecks([rule([w])], repo, now);
    expect(r!.status).toBe("skipped");
    expect(r!.details[0]).toMatch(/waived by .* until 2027-01-31: "tools migration in progress"/);
    expect(exitCodeFor([r!])).toBe(0);
  });

  it("warns in the last week, and after expiry enforces again and says so", () => {
    const w = waive({ paths: ["tools/"] });
    const lastWeek = new Date("2027-01-28T12:00:00Z");
    expect(runChecks([rule([w])], repo, lastWeek)[0]!.details.join("\n")).toMatch(/ends in 4 day\(s\), on 2027-01-31/);
    const after = new Date("2027-02-05T12:00:00Z");
    const [r] = runChecks([rule([w])], repo, after);
    expect(r!.details.join("\n")).toMatch(/changed tools\/build\.js/);
    expect(r!.details.join("\n")).toMatch(/expired on 2027-01-31; the check applies there again/);
    expect(waiverState(w, after)).toBe("expired");
    // the reminder fades after a month so old waivers do not clutter every report
    expect(runChecks([rule([w])], repo, new Date("2027-04-01T00:00:00Z"))[0]!.details.join("\n")).not.toMatch(/expired/);
  });

  it("revocation ends a waiver early but keeps it on record", () => {
    const w = waive({ paths: ["tools/"] });
    const ws = revokeWaiver([w], w.id.slice(0, 4), now);
    expect(ws[0]!.revokedAt).toBeTruthy();
    expect(waiverState(ws[0]!, now)).toBe("revoked");
    expect(runChecks([rule(ws)], repo, now)[0]!.details.join("\n")).toMatch(/changed tools\/build\.js/);
    expect(() => revokeWaiver(ws, w.id, now)).toThrow(/already revoked/);
    expect(() => revokeWaiver(ws, "zz", now)).toThrow();
    expect(renderWaivers([rule(ws)], { now })).toMatch(/No active waivers/);
    expect(renderWaivers([rule(ws)], { now, all: true })).toMatch(/revoked/);
  });

  it("ignores hand-edited waivers that are malformed or longer than the limit", () => {
    const forever: Waiver = { id: "wbad", reason: "forever", until: "2099-01-01T00:00:00Z", by: "human", createdAt: now.toISOString(), paths: ["tools/"] };
    expect(waiverProblem(forever)).toMatch(/longer than/);
    expect(waiverProblem({ ...forever, until: "2027-01-01T00:00:00Z", paths: "tools/" })).toMatch(/paths/);
    expect(waiverProblem({ ...forever, reason: " " })).toMatch(/reason/);
    const [r] = runChecks([rule([forever])], repo, now);
    expect(r!.details.join("\n")).toMatch(/changed tools\/build\.js/);
    expect(r!.details.join("\n")).toMatch(/ignored waiver wbad: longer than/);
  });

  it("ships active and recently expired waivers to CI through the checks file, never revoked ones", () => {
    const active = waive({ paths: ["tools/"] });
    const revoked = { ...waive({ paths: ["migrations/"], reason: "old migration work" }), revokedAt: now.toISOString() };
    const item = { type: "constraint", status: "active", createdAt: now.toISOString(), ...rule([active, revoked]) } as never;
    const dir = mkdtempSync(join(tmpdir(), "intentry-wv-"));
    const f = join(dir, "intentry.checks.json");
    writeChecksFile(f, exportChecks([item], now));
    const checks = readChecksFile(f);
    expect(checks[0]!.waivers?.map((w) => w.id)).toEqual([active.id]);
    expect(runChecks(checks, repo, now)[0]!.details.join("\n")).toMatch(/not checked: 1 file/);
  });
});

describe("waiver CLI", () => {
  it("is human-only to grant, open to anyone to revoke, and recorded in history", async () => {
    const { run } = await import("../../src/cli.js");
    const dir = mkdtempSync(join(tmpdir(), "intentry-wvc-"));
    const prev = { store: process.env.INTENTRY_STORE, agent: process.env.INTENTRY_AGENT };
    const sp = join(dir, ".intentry", "store.json");
    process.env.INTENTRY_STORE = sp;
    delete process.env.INTENTRY_AGENT;
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(s) };
    const soon = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    try {
      await run(["remember", "--type", "constraint", "Never edit migrations"], io);
      const id = loadStore(sp).items[0]!.id;
      expect(await run(["check", "add", id, "--kind", "protected-paths", "--paths", "migrations/"], io)).toBe(0);
      process.env.INTENTRY_AGENT = "claude-code";
      expect(await run(["check", "waive", id, "--until", soon, "--reason", "squash old migrations", "--paths", "migrations/old/"], io)).not.toBe(0);
      expect(loadStore(sp).items[0]!.waivers).toBeUndefined();
      delete process.env.INTENTRY_AGENT;
      expect(await run(["check", "waive", id, "--until", soon, "--reason", "squash old migrations", "--paths", "migrations/old/"], io)).toBe(0);
      const w = loadStore(sp).items[0]!.waivers![0]!;
      expect(w).toMatchObject({ paths: ["migrations/old/"], by: "human", reason: "squash old migrations" });
      out.length = 0;
      expect(await run(["checks", "waivers"], io)).toBe(0);
      expect(out.join("\n")).toMatch(new RegExp(`${w.id}\\s+active`));
      process.env.INTENTRY_AGENT = "claude-code";
      expect(await run(["check", "unwaive", id, w.id], io)).toBe(0); // tightening: allowed for agents
      delete process.env.INTENTRY_AGENT;
      expect(loadStore(sp).items[0]!.waivers![0]!.revokedAt).toBeTruthy();
      out.length = 0;
      expect(await run(["history", id], io)).toBe(0);
      expect(out.join("\n")).toMatch(new RegExp(`waivers=${w.id}\\(revoked\\)`));
      // replacing the check drops waivers granted for the old one
      expect(await run(["check", "add", id, "--kind", "protected-paths", "--paths", "db/"], io)).toBe(0);
      expect(loadStore(sp).items[0]!.waivers).toBeUndefined();
    } finally {
      for (const [k, v] of [["INTENTRY_STORE", prev.store], ["INTENTRY_AGENT", prev.agent]] as const) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
  });
});
