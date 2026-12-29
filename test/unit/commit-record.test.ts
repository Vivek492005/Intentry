import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { buildRecord, rulesetHash, parseRecord, renderRecord, RECORD_SCHEMA, type CheckResult, type CheckItem, type Waiver } from "../../src/core/index.js";
import { run } from "../../src/cli.js";

const AT = new Date("2026-12-20T10:00:00.000Z");
const waiver = (id: string, until: string, extra: Partial<Waiver> = {}): Waiver =>
  ({ id, paths: ["tools/"], reason: "migration in progress", until, by: "human", createdAt: "2026-12-01T00:00:00.000Z", ...extra });
const items: CheckItem[] = [
  { id: "deps", text: "Do not add dependencies", check: { kind: "no-new-deps" } },
  { id: "api", text: "Keep the public API stable", check: { kind: "public-api" }, rollout: { mode: "shadow" } },
];
const res = (id: string, status: CheckResult["status"], details: string[] = []): CheckResult => ({ id, text: id, kind: "no-new-deps", status, details });

describe("commit record (B2): core", () => {
  it("hashes the rule set independent of order, and changes when a rule or its check changes", () => {
    const h = rulesetHash(items);
    expect(h).toMatch(/^sha256:[0-9a-f]{16}$/);
    expect(rulesetHash([...items].reverse())).toBe(h);
    expect(rulesetHash([{ ...items[0]!, text: "Do not add any dependencies" }, items[1]!])).not.toBe(h);
    expect(rulesetHash([{ ...items[0]!, check: { kind: "no-new-deps", lockfiles: true } }, items[1]!])).not.toBe(h);
    // waivers are recorded on their own, not as a different rule set
    expect(rulesetHash([{ ...items[0]!, waivers: [waiver("w1", "2027-01-31T00:00:00.000Z")] }, items[1]!])).toBe(h);
  });

  it("gives one verdict: a violation beats an error beats a pass; shadow warnings do not fail", () => {
    const rec = (results: CheckResult[]) => buildRecord({ gate: "pre-commit", at: AT, version: "1.2.3", source: "store", items, results });
    expect(rec([res("deps", "pass"), res("api", "warn")]).verdict).toBe("pass");
    expect(rec([res("deps", "error"), res("api", "pass")]).verdict).toBe("error");
    expect(rec([res("deps", "violation"), res("api", "error")]).verdict).toBe("violation");
    expect(buildRecord({ gate: "pre-commit", at: AT, version: "1.2.3", source: "store", items: [], results: [] }).verdict).toBe("no-checks");
    const r = rec([res("deps", "violation", ["package.json: added lodash"]), res("api", "warn")]);
    expect(r).toMatchObject({ schema: RECORD_SCHEMA, gate: "pre-commit", at: AT.toISOString(), tool: { name: "intentry", version: "1.2.3" }, ruleset: { hash: rulesetHash(items), checks: 2, source: "store" } });
    expect(r.counts).toEqual({ pass: 0, violation: 1, warn: 1, error: 0, skipped: 0 });
    expect(r.checks[0]).toMatchObject({ id: "deps", status: "violation", details: ["package.json: added lodash"] });
  });

  it("keeps at most 5 details per check and redacts secrets, since notes travel with the code", () => {
    const secret = "OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz0123456789";
    const r = buildRecord({ gate: "replay", at: AT, version: "1", source: "store", items, results: [res("deps", "violation", [secret, "b", "c", "d", "e", "f", "g"])] });
    expect(r.checks[0]!.details).toHaveLength(6);
    expect(r.checks[0]!.details![5]).toBe("... and 2 more");
    expect(JSON.stringify(r)).not.toContain("sk-abcdefghijklmnopqrstuvwxyz0123456789");
  });

  it("lists the waivers in force at the time, with who granted them and why", () => {
    const withW: CheckItem[] = [{ ...items[0]!, waivers: [
      waiver("w-active", "2027-01-31T00:00:00.000Z"),
      waiver("w-expired", "2026-12-10T00:00:00.000Z"),
      waiver("w-revoked", "2027-01-31T00:00:00.000Z", { revokedAt: "2026-12-15T00:00:00.000Z" }),
    ] }, items[1]!];
    const r = buildRecord({ gate: "pre-commit", at: AT, version: "1", source: "checks-file", items: withW, results: [res("deps", "pass")] });
    expect(r.waivers).toEqual([{ check: "deps", id: "w-active", by: "human", reason: "migration in progress", until: "2027-01-31T00:00:00.000Z", paths: ["tools/"] }]);
  });

  it("parses only its own records and renders them for people", () => {
    const r = { ...buildRecord({ gate: "pre-commit", at: AT, version: "1", source: "store", items, results: [res("deps", "violation", ["package.json: added lodash"]), res("api", "pass")] }), commit: "a".repeat(40) };
    expect(parseRecord(JSON.stringify(r))).toEqual(r);
    expect(parseRecord("not json")).toBeUndefined();
    expect(parseRecord(JSON.stringify({ ...r, schema: "other/v1" }))).toBeUndefined();
    const text = renderRecord(r);
    expect(text).toContain("aaaaaaaaaaa");
    expect(text).toContain("violation: 1 of 2 checks failed (checked by the pre-commit hook)");
    expect(text).toContain("FAIL  Do not add dependencies");
    expect(text).toContain("package.json: added lodash");
  });
});

describe("commit record (B2): git and CLI", () => {
  const git = (dir: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const note = (dir: string, rev = "HEAD") => JSON.parse(git(dir, "notes", "--ref", "intentry", "show", rev));
  const io = (out: string[]) => ({ out: (s: string) => out.push(s), err: (s: string) => out.push(s) });

  async function inRepo(fn: (dir: string, out: string[]) => Promise<void>) {
    const dir = mkdtempSync(join(tmpdir(), "intentry-record-"));
    git(dir, "init", "-q");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x", dependencies: { "left-pad": "1.0.0" } }, null, 2) + "\n");
    writeFileSync(join(dir, "README.md"), "# x\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "--no-verify", "-m", "base");
    const prev = process.cwd(), prevStore = process.env.INTENTRY_STORE, prevLog = process.env.INTENTRY_LOG;
    const prevGlobal = process.env.GIT_CONFIG_GLOBAL, prevNoSystem = process.env.GIT_CONFIG_NOSYSTEM;
    process.chdir(dir);
    process.env.INTENTRY_STORE = join(dir, ".intentry", "store.json");
    process.env.INTENTRY_LOG = "0";
    // like a CI runner: no git identity anywhere (the test's own git calls pass one with -c)
    const emptyConfig = join(dir, ".no-global-gitconfig");
    writeFileSync(emptyConfig, "");
    process.env.GIT_CONFIG_GLOBAL = emptyConfig;
    process.env.GIT_CONFIG_NOSYSTEM = "1";
    const out: string[] = [];
    try {
      expect(await run(["remember", "--type", "constraint", "Do not add new dependencies", "--with-check"], io([]))).toBe(0);
      await fn(dir, out);
    } finally {
      process.chdir(prev);
      if (prevStore === undefined) delete process.env.INTENTRY_STORE; else process.env.INTENTRY_STORE = prevStore;
      if (prevLog === undefined) delete process.env.INTENTRY_LOG; else process.env.INTENTRY_LOG = prevLog;
      if (prevGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = prevGlobal;
      if (prevNoSystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM; else process.env.GIT_CONFIG_NOSYSTEM = prevNoSystem;
    }
  }
  const addDep = (dir: string) => writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x", dependencies: { "left-pad": "1.0.0", lodash: "4.17.21" } }, null, 2) + "\n");

  it("attaches what the pre-commit check saw to the commit as a git note", async () => {
    await inRepo(async (dir, out) => {
      writeFileSync(join(dir, "README.md"), "# x\n\nmore\n");
      git(dir, "add", "-A");
      expect(await run(["verify", "--staged"], io(out))).toBe(0);
      git(dir, "commit", "-q", "--no-verify", "-m", "docs");
      expect(await run(["record", "--hook"], io(out))).toBe(0);
      const r = note(dir);
      expect(r).toMatchObject({ schema: RECORD_SCHEMA, commit: git(dir, "rev-parse", "HEAD"), tree: git(dir, "rev-parse", "HEAD^{tree}"), gate: "pre-commit", verdict: "pass" });
      expect(r.checks).toHaveLength(1);
      expect(r.checks[0]).toMatchObject({ text: "Do not add new dependencies", kind: "no-new-deps", status: "pass" });
      // used once: the next commit does not inherit it
      expect(existsSync(join(dir, ".intentry", "last-staged-verify.json"))).toBe(false);
    });
  });

  it("records a violation that was committed anyway, and an unverified commit as unverified", async () => {
    await inRepo(async (dir, out) => {
      addDep(dir);
      git(dir, "add", "-A");
      expect(await run(["verify", "--staged"], io(out))).toBe(1);
      git(dir, "commit", "-q", "--no-verify", "-m", "add lodash");
      await run(["record", "--hook"], io(out));
      const bad = note(dir);
      expect(bad).toMatchObject({ gate: "pre-commit", verdict: "violation" });
      expect(bad.checks[0].details).toContain("package.json: added lodash");

      // verified, then changed again before committing: the record must not claim the check saw this tree
      writeFileSync(join(dir, "a.txt"), "a\n");
      git(dir, "add", "-A");
      expect(await run(["verify", "--staged"], io(out))).toBe(0);
      writeFileSync(join(dir, "b.txt"), "b\n");
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "--no-verify", "-m", "two files");
      await run(["record", "--hook"], io(out));
      expect(note(dir)).toMatchObject({ gate: "none", verdict: "unverified", checks: [] });
      expect(note(dir).note).toMatch(/did not run for this commit/);
    });
  });

  it("verify --no-record leaves nothing for the post-commit hook", async () => {
    await inRepo(async (dir, out) => {
      writeFileSync(join(dir, "c.txt"), "c\n");
      git(dir, "add", "-A");
      expect(await run(["verify", "--staged", "--no-record"], io(out))).toBe(0);
      git(dir, "commit", "-q", "--no-verify", "-m", "c");
      await run(["record", "--hook"], io(out));
      expect(note(dir).verdict).toBe("unverified");
    });
  });

  it("replays checks for an old commit, with the rules as they stood then, and never replaces a pre-commit record unasked", async () => {
    await inRepo(async (dir, out) => {
      addDep(dir);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "--no-verify", "-m", "add lodash");
      const sha = git(dir, "rev-parse", "HEAD");
      expect(await run(["record", sha, "--dry-run"], io(out))).toBe(0);
      expect(() => note(dir)).toThrow(); // dry run writes nothing
      expect(await run(["record", sha], io(out))).toBe(0);
      expect(note(dir)).toMatchObject({ commit: sha, gate: "replay", verdict: "violation" });

      writeFileSync(join(dir, "d.txt"), "d\n");
      git(dir, "add", "-A");
      await run(["verify", "--staged"], io(out));
      git(dir, "commit", "-q", "--no-verify", "-m", "d");
      await run(["record", "--hook"], io(out));
      out.length = 0;
      expect(await run(["record", "HEAD"], io(out))).toBe(1);
      expect(out.join("\n")).toMatch(/already has a record from the pre-commit hook/);
      expect(note(dir).gate).toBe("pre-commit");
      expect(await run(["record", "HEAD", "--force"], io(out))).toBe(0);
      expect(note(dir).gate).toBe("replay");
    });
  });

  it("shows one record and lists recent commits with their verdicts", async () => {
    await inRepo(async (dir, out) => {
      addDep(dir);
      git(dir, "add", "-A");
      await run(["verify", "--staged"], io(out));
      git(dir, "commit", "-q", "--no-verify", "-m", "add lodash");
      await run(["record", "--hook"], io(out));
      out.length = 0;
      expect(await run(["record", "show"], io(out))).toBe(0);
      expect(out.join("\n")).toContain("violation: 1 of 1 checks failed (checked by the pre-commit hook)");
      out.length = 0;
      expect(await run(["record", "list", "--commits", "5"], io(out))).toBe(0);
      const list = out.join("\n");
      expect(list).toMatch(/violation\s+1 of 1 failed\s+add lodash/);
      expect(list).toMatch(/no record\s+base/);
      out.length = 0;
      expect(await run(["record", "show", "HEAD~1"], io(out))).toBe(0);
      expect(out.join("\n")).toMatch(/No Intentry record for [0-9a-f]{11}/);
    });
  });

  it("init --records installs the pre-commit and post-commit hooks and never overwrites someone else's", async () => {
    await inRepo(async (dir, out) => {
      const hooks = join(dir, ".git", "hooks");
      expect(await run(["init", "--no-hook", "--records"], io(out))).toBe(0);
      expect(readFileSync(join(hooks, "pre-commit"), "utf8")).toContain("verify --staged");
      expect(readFileSync(join(hooks, "post-commit"), "utf8")).toContain("record --hook");
      expect(out.join("\n")).toContain("git push origin refs/notes/intentry");

      const dir2 = mkdtempSync(join(tmpdir(), "intentry-record-foreign-"));
      git(dir2, "init", "-q");
      mkdirSync(join(dir2, ".git", "hooks"), { recursive: true });
      writeFileSync(join(dir2, ".git", "hooks", "post-commit"), "#!/bin/sh\necho mine\n");
      process.chdir(dir2);
      out.length = 0;
      expect(await run(["init", "--no-hook", "--records"], io(out))).toBe(0);
      expect(readFileSync(join(dir2, ".git", "hooks", "post-commit"), "utf8")).toBe("#!/bin/sh\necho mine\n");
      expect(out.join("\n")).toMatch(/skipped\s+.*post-commit/);
      process.chdir(dir);
      expect(dirname(hooks)).toBe(join(dir, ".git"));
    });
  });
});
