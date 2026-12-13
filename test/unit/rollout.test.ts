import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import {
  startShadow, addHits, findHit, labelHit, rolloutSummary, promotionDecision, promote, shadowHitKey,
  backtest, backtestHitsToRollout, renderRollout, runChecks, memoryRepo, loadStore, DEFAULT_MIN_PRECISION,
  type Rollout, type RolloutHit, type CheckSpec,
} from "../../src/core/index.js";
import { recentCommits, exportChecks, readChecksFile, writeChecksFile, exitCodeFor, renderReport } from "../../src/verify.js";
import { summarize } from "../../vscode/src/model.js";

const hit = (key: string, label?: "real" | "false"): RolloutHit => ({ key, source: "backtest", ref: key.slice(3), at: "2026-12-13T00:00:00Z", details: ["x"], ...(label ? { label } : {}) });
const shadow = (hits: RolloutHit[], minPrecision = 0.8): Rollout => ({ mode: "shadow", minPrecision, startedAt: "2026-12-13T00:00:00Z", hits });
const protect: CheckSpec = { kind: "protected-paths", paths: ["migrations/"] };

describe("rollout: shadow, labels and promotion (#2)", () => {
  it("starts shadow with the default bar, and refuses a second start", () => {
    const r = startShadow({});
    expect(r).toMatchObject({ mode: "shadow", minPrecision: DEFAULT_MIN_PRECISION, hits: [] });
    expect(() => startShadow({ rollout: r }, 0.5)).toThrow(/already in shadow/);
    expect(() => startShadow({}, 0)).toThrow(/min-precision/);
    expect(() => startShadow({}, 1.5)).toThrow(/min-precision/);
  });

  it("closes the loophole: once evidence exists the bar can only rise, and defaults to the old one", () => {
    const enforced = promote(shadow([hit("bt:aaa", "real"), hit("bt:bbb", "false")], 0.5), false);
    expect(() => startShadow({ rollout: enforced }, 0.4)).toThrow(/only be raised/);
    expect(startShadow({ rollout: enforced }).minPrecision).toBe(0.5);
    const raised = startShadow({ rollout: enforced }, 0.8);
    expect(raised.minPrecision).toBe(0.8);
    expect(raised.hits).toHaveLength(2); // old evidence stays, but needs a fresh promotion
    expect(raised.mode).toBe("shadow");
    // with no evidence yet there is nothing to tune against, so any valid bar is allowed
    expect(startShadow({ rollout: promote(shadow([], 0.9), true) }, 0.3).minPrecision).toBe(0.3);
  });

  it("dedupes hits by key and finds them by key, prefix or sha", () => {
    const { rollout, added } = addHits(shadow([hit("bt:abc123")]), [hit("bt:abc123"), hit("bt:def456")]);
    expect(added).toBe(1);
    expect(findHit(rollout, "bt:def456").key).toBe("bt:def456");
    expect(findHit(rollout, "def4").key).toBe("bt:def456");
    expect(() => findHit(rollout, "zzz")).toThrow();
    expect(() => findHit(rollout, "")).toThrow();
  });

  it("refuses promotion while hits are unlabelled or precision is below the bar", () => {
    const r = shadow([hit("bt:a"), hit("bt:b"), hit("bt:c")], 0.6);
    expect(promotionDecision(r).ok).toBe(false);
    const labelled = labelHit(labelHit(labelHit(r, "bt:a", "real"), "bt:b", "false"), "bt:c", "false");
    expect(rolloutSummary(labelled)).toMatchObject({ real: 1, falseAlarms: 2, unlabelled: 0 });
    expect(promotionDecision(labelled).ok).toBe(false); // 33% < 60%
    const better = labelHit(labelled, "bt:c", "real"); // relabel: 2 real, 1 false = 67%
    const d = promotionDecision(better);
    expect(d).toMatchObject({ ok: true, forced: false });
    expect(promote(better, d.forced).mode).toBe("enforce");
    expect(() => labelHit(r, "bt:a", "maybe" as never)).toThrow();
  });

  it("allows --force only when there is no evidence at all, and records it", () => {
    expect(promotionDecision(shadow([])).ok).toBe(false);
    const d = promotionDecision(shadow([]), { force: true });
    expect(d).toMatchObject({ ok: true, forced: true });
    expect(promote(shadow([]), true).forced).toBe(true);
    // force does not override labelled evidence that misses the bar
    expect(promotionDecision(shadow([hit("bt:a", "false")]), { force: true }).ok).toBe(false);
  });

  it("gives shadow hits a stable key that ignores detail order", () => {
    expect(shadowHitKey(["a", "b"])).toBe(shadowHitKey(["b", "a"]));
    expect(shadowHitKey(["a"])).not.toBe(shadowHitKey(["b"]));
    expect(shadowHitKey(["a"])).toMatch(/^sh:[0-9a-f]{8}$/);
  });
});

describe("shadow mode in verify", () => {
  const repo = memoryRepo({ "migrations/001.sql": { base: undefined, current: "x" } });

  it("turns a shadow check's violation into a warning that does not fail verify", () => {
    const items = [{ id: "k1", text: "Never edit migrations", check: protect, rollout: { mode: "shadow" as const } }];
    const [r] = runChecks(items, repo);
    expect(r!.status).toBe("warn");
    expect(exitCodeFor([r!])).toBe(0);
    expect(renderReport([r!])).toMatch(/WARN[\s\S]*1 shadow warnings/);
    const [enforced] = runChecks([{ ...items[0]!, rollout: { mode: "enforce" as const } }], repo);
    expect(enforced!.status).toBe("violation");
    expect(exitCodeFor([enforced!])).toBe(1);
  });

  it("carries shadow mode through the committed checks file, so CI warns too", () => {
    const dir = mkdtempSync(join(tmpdir(), "intentry-ro-"));
    const item = { id: "k1", type: "constraint", text: "Never edit migrations", status: "active", createdAt: "2026-12-13T00:00:00Z", check: protect, rollout: shadow([]) } as never;
    const f = join(dir, "intentry.checks.json");
    writeChecksFile(f, exportChecks([item]));
    const checks = readChecksFile(f);
    expect(checks[0]!.rollout).toEqual({ mode: "shadow" }); // the bar and hits stay local
    expect(runChecks(checks, repo)[0]!.status).toBe("warn");
  });

  it("shows shadow warnings in the VS Code panel as non-blocking", () => {
    const s = summarize([{ id: "k1", text: "t", kind: "protected-paths", status: "warn", details: [] }, { id: "k2", text: "t", kind: "no-new-deps", status: "pass", details: [] }]);
    expect(s.level).toBe("warning");
    expect(s.message).toMatch(/shadow/);
    expect(s.message).toMatch(/not blocking/);
  });
});

describe("backtest on a real git history", () => {
  let root: string;
  const git = (...a: string[]) => execFileSync("git", a, { cwd: root, stdio: "pipe" }).toString();
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "intentry-bt-"));
    git("init", "-q");
    const commit = (file: string, msg: string) => {
      mkdirSync(join(root, file, ".."), { recursive: true });
      writeFileSync(join(root, file), msg);
      git("add", "-A");
      git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", msg);
    };
    commit("README.md", "init");
    commit("migrations/001.sql", "add migration");
    commit("src/app.js", "app change");
    commit("migrations-other/x.sql", "near miss folder");
  });

  it("flags only the commits that break the rule, newest first, and turns them into hits", () => {
    const commits = recentCommits(root, 10);
    expect(commits.map((c) => c.subject)).toEqual(["near miss folder", "app change", "add migration", "init"]);
    const res = backtest([{ id: "k1", text: "Never edit migrations", check: protect }], commits);
    expect(res.errors).toEqual([]);
    expect(res.hits.map((h) => h.subject)).toEqual(["add migration"]);
    const hits = backtestHitsToRollout(res.hits);
    expect(hits[0]!.key).toBe(`bt:${commits[2]!.sha}`);
    expect(renderRollout([{ id: "k1", text: "Never edit migrations", check: protect, rollout: shadow(hits) }])).toMatch(/add migration/);
  });

  it("never runs command checks during a replay", () => {
    const res = backtest([{ id: "k2", text: "Tests pass", check: { kind: "command", run: "node -e \"process.exit(1)\"", approvedBy: "human", approvedAt: "2026-12-13T00:00:00Z" } }], recentCommits(root, 10));
    expect(res.hits).toEqual([]);
    expect(res.skipped).toContain("k2");
  });
});

describe("rollout CLI is human-only", () => {
  it("refuses shadow, label and promote from an agent session, and records rollout in history", async () => {
    const { run } = await import("../../src/cli.js");
    const dir = mkdtempSync(join(tmpdir(), "intentry-roc-"));
    const prev = { store: process.env.INTENTRY_STORE, agent: process.env.INTENTRY_AGENT };
    const sp = join(dir, ".intentry", "store.json");
    process.env.INTENTRY_STORE = sp;
    delete process.env.INTENTRY_AGENT;
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(s) };
    try {
      await run(["remember", "--type", "constraint", "Never edit migrations"], io);
      const id = loadStore(sp).items[0]!.id;
      expect(await run(["check", "add", id, "--kind", "protected-paths", "--paths", "migrations/"], io)).toBe(0);
      process.env.INTENTRY_AGENT = "claude-code";
      for (const args of [["check", "shadow", id], ["check", "promote", id, "--force"]]) {
        expect(await run(args, io)).not.toBe(0);
      }
      expect(loadStore(sp).items[0]!.rollout).toBeUndefined();
      delete process.env.INTENTRY_AGENT;
      expect(await run(["check", "shadow", id, "--min-precision", "0.75"], io)).toBe(0);
      expect(loadStore(sp).items[0]!.rollout).toMatchObject({ mode: "shadow", minPrecision: 0.75 });
      process.env.INTENTRY_AGENT = "claude-code";
      expect(await run(["check", "label", id, "bt:x", "false"], io)).not.toBe(0);
      expect(await run(["check", "promote", id, "--force"], io)).not.toBe(0);
      delete process.env.INTENTRY_AGENT;
      expect(await run(["check", "promote", id, "--force"], io)).toBe(0);
      expect(loadStore(sp).items[0]!.rollout).toMatchObject({ mode: "enforce", forced: true });
      out.length = 0;
      expect(await run(["history", id], io)).toBe(0);
      expect(out.join("\n")).toMatch(/rollout=shadow@0\.75/);
      expect(out.join("\n")).toMatch(/rollout=enforce@0\.75\(forced\)/);
    } finally {
      for (const [k, v] of [["INTENTRY_STORE", prev.store], ["INTENTRY_AGENT", prev.agent]] as const) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
  });
});

describe("agents cannot remove or weaken a check (#8 gap)", () => {
  it("refuses check rm, retiring a checked rule and replacing a check; still lets an agent add one", async () => {
    const { run } = await import("../../src/cli.js");
    const dir = mkdtempSync(join(tmpdir(), "intentry-rm-"));
    const prev = { store: process.env.INTENTRY_STORE, agent: process.env.INTENTRY_AGENT };
    const sp = join(dir, ".intentry", "store.json");
    process.env.INTENTRY_STORE = sp;
    delete process.env.INTENTRY_AGENT;
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(s) };
    const item = (text: string) => loadStore(sp).items.find((i) => i.text === text)!;
    try {
      await run(["remember", "--type", "constraint", "Never edit migrations"], io);
      await run(["remember", "--type", "constraint", "Keep the public API stable"], io);
      await run(["remember", "--type", "constraint", "Prefer small functions"], io);
      const mig = item("Never edit migrations").id, api = item("Keep the public API stable").id, plain = item("Prefer small functions").id;
      expect(await run(["check", "add", mig, "--kind", "protected-paths", "--paths", "migrations/"], io)).toBe(0);

      process.env.INTENTRY_AGENT = "claude-code";
      out.length = 0;
      expect(await run(["check", "rm", mig], io)).not.toBe(0);
      expect(out.join("\n")).toMatch(/only a human/);
      expect(await run(["retire", mig], io)).not.toBe(0);
      expect(await run(["check", "add", mig, "--kind", "protected-paths", "--paths", "migrations/old/"], io)).not.toBe(0);
      expect(item("Never edit migrations")).toMatchObject({ status: "active", check: { kind: "protected-paths", paths: ["migrations/"] } });
      // tightening stays open to agents: a new check on a rule that has none, and retiring a rule with no check
      expect(await run(["check", "add", api, "--kind", "public-api"], io)).toBe(0);
      expect(item("Keep the public API stable").check?.kind).toBe("public-api");
      expect(await run(["retire", plain], io)).toBe(0);

      delete process.env.INTENTRY_AGENT;
      expect(await run(["check", "rm", mig], io)).toBe(0);
      expect(item("Never edit migrations").check).toBeUndefined();
      expect(await run(["retire", api], io)).toBe(0);
    } finally {
      for (const [k, v] of [["INTENTRY_STORE", prev.store], ["INTENTRY_AGENT", prev.agent]] as const) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
  });
});
