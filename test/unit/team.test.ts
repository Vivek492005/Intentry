import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { exportTeam, planSync, parseTeamRules, renderTeamFile, teamLoosening, looseningFindings, memoryRepo, loadStore, TEAM_FILE, type ContextItem, type TeamRule } from "../../src/core/index.js";
import { run } from "../../src/cli.js";

const item = (id: string, text: string, extra: Partial<ContextItem> = {}): ContextItem => ({ id, type: "constraint", text, createdAt: "2026-12-01T00:00:00.000Z", status: "active", ...extra });
const rule = (key: string, text: string, extra: Partial<TeamRule> = {}): TeamRule => ({ key, type: "constraint", text, addedAt: "2026-12-01T00:00:00.000Z", ...extra });

describe("team rules file", () => {
  it("writes one rule per line, sorted by key, and reads it back", () => {
    const text = renderTeamFile([rule("b", "Second rule here"), rule("a", "First rule here", { check: { kind: "no-new-deps" } })]);
    const lines = text.split("\n");
    expect(lines.filter((l) => l.includes('"key"'))).toHaveLength(2);
    expect(lines.findIndex((l) => l.includes('"key":"a"'))).toBeLessThan(lines.findIndex((l) => l.includes('"key":"b"')));
    expect(parseTeamRules(text).map((r) => r.key)).toEqual(["a", "b"]);
    expect(() => parseTeamRules('{"rules":[]}')).toThrow(/team rules file/);
    expect(text.split("\n")[0]).toBe('{"intentry":"team-rules","version":1}');
  });

  it("after a union merge, a key that appears twice resolves to the newer version", () => {
    const older = rule("a", "Old wording", { check: { kind: "no-new-deps" } });
    const newer = rule("a", "New wording", { check: { kind: "no-new-deps" }, updatedAt: "2026-12-10T00:00:00.000Z" });
    const merged = renderTeamFile([newer]) + renderTeamFile([older]).split("\n").slice(1).join("\n");
    expect(parseTeamRules(merged)).toEqual([newer]);
    expect(parseTeamRules(renderTeamFile([older]) + "not json\n")).toEqual([older]); // a broken line is skipped
  });
});

describe("exportTeam", () => {
  const items = [
    item("ci_a", "Do not add dependencies without asking", { check: { kind: "no-new-deps" } }),
    item("ci_t", "Finish the login page today", { scope: "task" }),
    item("ci_p", "Maybe use pnpm", { status: "pending" }),
    item("ci_d", "Architecture notes live in docs/", { type: "doc" as never }),
    item("ci_s", "Deploy key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH never commit it"),
    item("ci_c", "Run the unit tests before pushing", { check: { kind: "command", run: "npm test", approvedBy: "human" } as never }),
  ];

  it("shares only what was picked, never tasks, pending items or docs, with secrets redacted", () => {
    const r = exportTeam(items, [], { all: true });
    expect(r.rules.map((x) => x.key).sort()).toEqual(["ci_a", "ci_c", "ci_s"]);
    expect(r.rules.find((x) => x.key === "ci_s")!.text).not.toMatch(/sk-ant-api03/);
    expect(exportTeam(items, [], { ids: ["ci_a"] }).rules.map((x) => x.key)).toEqual(["ci_a"]);
    expect(exportTeam(items, [], { ids: ["ci_t", "ci_p"] }).skipped.map((s) => s.why)).toEqual(["task-scoped", "pending, accept it first"]);
  });

  it("strips approval from command checks", () => {
    const c = exportTeam(items, [], { ids: ["ci_c"] }).rules[0]!.check as Record<string, unknown>;
    expect(c).toEqual({ kind: "command", run: "npm test" });
  });

  it("keeps linked rules current and turns a local retirement into a tombstone", () => {
    const existing = [rule("ci_a", "Do not add dependencies without asking", { check: { kind: "no-new-deps" } }), rule("ci_x", "Someone else's rule")];
    const r = exportTeam([item("ci_a", "Do not add dependencies without asking", { status: "stale", check: { kind: "no-new-deps" } })], existing, {});
    expect(r.retired).toEqual(["ci_a"]);
    expect(r.rules.find((x) => x.key === "ci_a")!.retired).toBeTruthy();
    expect(r.rules.find((x) => x.key === "ci_x")).toBeTruthy(); // other people's rules stay
  });

  it("does not bring back a rule the team retired", () => {
    const r = exportTeam([item("ci_a", "Old rule text")], [rule("ci_a", "Old rule text", { retired: "2026-12-10T00:00:00.000Z" })], {});
    expect(r.skipped[0]!.why).toMatch(/team sync/);
    expect(r.rules[0]!.retired).toBeTruthy();
  });
});

describe("planSync", () => {
  it("adds new rules, skips near-duplicates of yours, updates and retires linked ones", () => {
    const mine = [
      item("ci_m", "Never add a dependency without asking first"),
      item("ci_l", "Old text", { source: "team:k_upd" }),
      item("ci_r", "Keep the public API", { source: "team:k_ret", check: { kind: "public-api" } }),
      item("ci_gone", "Something I retired", { source: "team:k_mine", status: "stale" }),
    ];
    const plan = planSync(mine, [
      rule("k_new", "Use UTC in all stored timestamps"),
      rule("k_dup", "Never add a dependency without asking first!"),
      rule("k_upd", "New text"),
      rule("k_ret", "Keep the public API", { retired: "2026-12-10T00:00:00.000Z" }),
      rule("k_mine", "Something I retired"),
    ]);
    expect(plan.map((a) => `${a.op}:${a.rule.key}`)).toEqual(["add:k_new", "skip:k_dup", "update:k_upd", "retire:k_ret", "skip:k_mine"]);
    expect(plan.find((a) => a.op === "retire")).toMatchObject({ loosens: true });
    expect(plan.find((a) => a.op === "update")).toMatchObject({ loosens: false });
  });
});

describe("no-loosening on the team file", () => {
  const base = renderTeamFile([rule("k1", "No new deps", { check: { kind: "no-new-deps" } }), rule("k2", "A note without a check")]);
  it("flags a rule with a check retired, deleted, or its check removed, but not added rules", () => {
    const retired = renderTeamFile([rule("k1", "No new deps", { check: { kind: "no-new-deps" }, retired: "2026-12-16T00:00:00.000Z" }), rule("k2", "A note without a check")]);
    expect(teamLoosening(base, retired).map((c) => c.what)).toEqual([expect.stringMatching(/retires team rule k1/)]);
    expect(teamLoosening(base, renderTeamFile([rule("k2", "A note without a check")]))[0]!.what).toMatch(/removes team rule k1/);
    expect(teamLoosening(base, renderTeamFile([rule("k1", "No new deps"), rule("k2", "A note without a check")]))[0]!.what).toMatch(/removes the no-new-deps check/);
    expect(teamLoosening(base, renderTeamFile([...parseTeamRules(base), rule("k3", "Brand new rule", { check: { kind: "public-api" } })]))).toEqual([]);
    expect(teamLoosening(base, renderTeamFile([rule("k1", "No new deps", { check: { kind: "no-new-deps" } })]))).toEqual([]); // k2 had no check
  });
  it("is reported by looseningFindings", () => {
    const out = looseningFindings(memoryRepo({ [TEAM_FILE]: { base, current: renderTeamFile([rule("k2", "A note without a check")]) } }));
    expect(out).toEqual([{ file: TEAM_FILE, what: expect.stringMatching(/removes team rule k1/) }]);
  });
});

describe("team export and sync between two ledgers", () => {
  let dir = "", prev = "", prevStore: string | undefined, prevAgent: string | undefined, alice = "", bob = "";
  const out: string[] = [];
  const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(s) };
  const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "pipe" }).toString();
  const as = (store: string) => { process.env.INTENTRY_STORE = store; };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "intentry-team-"));
    git("init", "-q"); git("config", "user.email", "t@t"); git("config", "user.name", "t"); git("config", "core.autocrlf", "false");
    writeFileSync(join(dir, "README.md"), "x\n"); git("add", "-A"); git("commit", "-qm", "base");
    prev = process.cwd(); prevStore = process.env.INTENTRY_STORE; prevAgent = process.env.INTENTRY_AGENT;
    process.chdir(dir); delete process.env.INTENTRY_AGENT;
    alice = join(mkdtempSync(join(tmpdir(), "intentry-alice-")), "store.json");
    bob = join(mkdtempSync(join(tmpdir(), "intentry-bob-")), "store.json");
  });
  afterEach(() => {
    process.chdir(prev);
    if (prevStore === undefined) delete process.env.INTENTRY_STORE; else process.env.INTENTRY_STORE = prevStore;
    if (prevAgent === undefined) delete process.env.INTENTRY_AGENT; else process.env.INTENTRY_AGENT = prevAgent;
  });

  it("carries a rule and its retirement from Alice to Bob; an agent cannot apply the retirement", async () => {
    as(alice);
    expect(await run(["remember", "--type", "constraint", "Do not add dependencies without asking"], io)).toBe(0);
    const id = loadStore(alice).items[0]!.id;
    expect(await run(["check", "add", id, "--kind", "no-new-deps"], io)).toBe(0);
    expect(await run(["team", "export", "--all"], io)).toBe(0);
    expect(parseTeamRules(readFileSync(join(dir, TEAM_FILE), "utf8"))).toEqual([expect.objectContaining({ key: id, check: { kind: "no-new-deps" } })]);

    as(bob);
    expect(await run(["team", "sync"], io)).toBe(0);
    const synced = loadStore(bob).items[0]!;
    expect(synced).toMatchObject({ source: `team:${id}`, actor: "team", status: "active", check: { kind: "no-new-deps" } });

    as(alice);
    expect(await run(["retire", id], io)).toBe(0);
    expect(await run(["team", "export"], io)).toBe(0);
    expect(parseTeamRules(readFileSync(join(dir, TEAM_FILE), "utf8"))[0]!.retired).toBeTruthy();

    as(bob);
    process.env.INTENTRY_AGENT = "claude";
    out.length = 0;
    expect(await run(["team", "sync"], io)).toBe(1);
    expect(out.join("\n")).toMatch(/only a human/);
    expect(loadStore(bob).items[0]!.status).toBe("active");
    delete process.env.INTENTRY_AGENT;
    expect(await run(["team", "sync"], io)).toBe(0);
    expect(loadStore(bob).items[0]!.status).toBe("stale");
  }, 60_000);

  it("two people adding rules on separate branches merge without a conflict", async () => {
    as(alice);
    await run(["remember", "--type", "constraint", "Base rule everyone shares"], io);
    await run(["team", "export", "--all"], io);
    git("add", "-A"); git("commit", "-qm", "team file"); // with the .gitattributes line export added
    expect(readFileSync(join(dir, ".gitattributes"), "utf8")).toMatch(/intentry\.rules\.jsonl merge=union/);
    const main = git("rev-parse", "--abbrev-ref", "HEAD").trim();

    git("checkout", "-qb", "alice");
    await run(["remember", "--type", "decision", "Store all timestamps in UTC"], io);
    await run(["team", "export", "--all"], io);
    git("commit", "-qam", "alice rule");

    git("checkout", "-q", main); git("checkout", "-qb", "bob");
    as(bob);
    await run(["team", "sync"], io);
    await run(["remember", "--type", "constraint", "Never log request bodies"], io);
    await run(["team", "export", "--all"], io);
    git("commit", "-qam", "bob rule");

    git("checkout", "-q", "alice");
    expect(() => git("merge", "-q", "--no-edit", "bob")).not.toThrow();
    expect(parseTeamRules(readFileSync(join(dir, TEAM_FILE), "utf8")).map((r) => r.text).sort()).toEqual(["Base rule everyone shares", "Never log request bodies", "Store all timestamps in UTC"]);
  }, 60_000); // many git calls; slow on a loaded machine

  it("refuses an export with nothing chosen", async () => {
    as(alice);
    await run(["remember", "--type", "constraint", "Some private rule of mine"], io);
    out.length = 0;
    expect(await run(["team", "export"], io)).toBe(1);
    expect(out.join("\n")).toMatch(/say which rules/);
  });
});
