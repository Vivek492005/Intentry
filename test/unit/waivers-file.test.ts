import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { run } from "../../src/cli.js";
import { parseWaivers, withFileWaivers, WAIVERS_FILE } from "../../src/verify.js";
import type { Waiver } from "../../src/core/index.js";

// A repo whose checks live only in intentry.checks.json, as in CI and this project's own pre-commit.
let dir = "", prev = "", prevStore: string | undefined, prevAgent: string | undefined;
let out: string[] = [];
const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(s) };
const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "pipe" }).toString();
const pkg = (deps: string[]) => JSON.stringify({ name: "x", dependencies: Object.fromEntries(deps.map((d) => [d, "^1.0.0"])) }, null, 2) + "\n";
const until = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
const verify = async () => { out = []; return run(["verify", "--staged", "--no-record"], io); };
const stageDep = () => { writeFileSync(join(dir, "package.json"), pkg(["a", "b"])); git("add", "package.json"); };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "intentry-wf-"));
  git("init", "-q"); git("config", "user.email", "t@t"); git("config", "user.name", "t"); git("config", "core.autocrlf", "false");
  writeFileSync(join(dir, "package.json"), pkg(["a"]));
  writeFileSync(join(dir, "intentry.checks.json"), JSON.stringify({ version: 1, checks: [{ id: "deps", text: "No new dependencies", check: { kind: "no-new-deps" } }] }));
  git("add", "-A"); git("commit", "-qm", "base");
  prev = process.cwd(); prevStore = process.env.INTENTRY_STORE; prevAgent = process.env.INTENTRY_AGENT;
  process.chdir(dir);
  process.env.INTENTRY_STORE = join(mkdtempSync(join(tmpdir(), "intentry-wf-store-")), "store.json");
  delete process.env.INTENTRY_AGENT;
});
afterEach(() => {
  process.chdir(prev);
  if (prevStore === undefined) delete process.env.INTENTRY_STORE; else process.env.INTENTRY_STORE = prevStore;
  if (prevAgent === undefined) delete process.env.INTENTRY_AGENT; else process.env.INTENTRY_AGENT = prevAgent;
});

describe("waivers for checks in intentry.checks.json", () => {
  it("check waive writes intentry.waivers.json for a checks-file rule", async () => {
    expect(await run(["check", "waive", "deps", "--until", until, "--reason", "approved new parser deps", "--paths", "package.json"], io)).toBe(0);
    const ws = parseWaivers(readFileSync(join(dir, WAIVERS_FILE), "utf8"));
    expect(ws).toEqual([expect.objectContaining({ check: "deps", paths: ["package.json"], by: "human", reason: "approved new parser deps" })]);
    expect(JSON.parse(readFileSync(join(dir, "intentry.checks.json"), "utf8")).checks[0].waivers).toBeUndefined(); // the guard file is untouched
  });

  it("a waiver counts only once it is committed, so a change cannot waive its own checks", async () => {
    await run(["check", "waive", "deps", "--until", until, "--reason", "approved new parser deps", "--paths", "package.json"], io);
    stageDep(); git("add", WAIVERS_FILE); // waiver and dependency in the same change
    expect(await verify()).toBe(1);
    expect(out.join("\n")).toMatch(/note: intentry\.waivers\.json changes in this diff/);

    git("reset", "-q"); git("add", WAIVERS_FILE); git("commit", "-qm", "waiver"); // the two-commit flow
    stageDep();
    expect(await verify()).toBe(0);
    expect(out.join("\n")).toMatch(/waiver/i);
  });

  it("an agent cannot grant one, and anyone can revoke one", async () => {
    process.env.INTENTRY_AGENT = "claude";
    out = [];
    expect(await run(["check", "waive", "deps", "--until", until, "--reason", "agent wants it", "--paths", "package.json"], io)).toBe(1);
    expect(out.join("\n")).toMatch(/only a human/);
    expect(existsSync(join(dir, WAIVERS_FILE))).toBe(false);
    delete process.env.INTENTRY_AGENT;

    await run(["check", "waive", "deps", "--until", until, "--reason", "approved new parser deps", "--paths", "package.json"], io);
    const wid = parseWaivers(readFileSync(join(dir, WAIVERS_FILE), "utf8"))[0]!.id;
    process.env.INTENTRY_AGENT = "claude"; // tightening is allowed to anyone
    expect(await run(["check", "unwaive", "deps", wid], io)).toBe(0);
    expect(parseWaivers(readFileSync(join(dir, WAIVERS_FILE), "utf8"))[0]!.revokedAt).toBeTruthy();
    git("add", WAIVERS_FILE); git("commit", "-qm", "revoked");
    stageDep();
    expect(await verify()).toBe(1);
  });

  it("checks waivers lists file waivers", async () => {
    await run(["check", "waive", "deps", "--until", until, "--reason", "approved new parser deps", "--paths", "package.json"], io);
    out = [];
    expect(await run(["checks", "waivers"], io)).toBe(0);
    expect(out.join("\n")).toMatch(/deps|No new dependencies/);
    expect(out.join("\n")).toMatch(/package\.json/);
  });

  it("a broken or hand-made waivers file never loosens a check", async () => {
    writeFileSync(join(dir, WAIVERS_FILE), "{ not json");
    git("add", WAIVERS_FILE); git("commit", "-qm", "broken");
    stageDep();
    expect(await verify()).toBe(1);
    // well-formed JSON, but the waiver has no reason or dates
    git("reset", "-q");
    writeFileSync(join(dir, WAIVERS_FILE), JSON.stringify({ version: 1, waivers: [{ check: "deps", id: "w1", paths: ["package.json"] }] }));
    git("add", WAIVERS_FILE); git("commit", "-qm", "hand-made");
    stageDep();
    expect(await verify()).toBe(1);
  });
});

it("withFileWaivers attaches waivers to the check they name only", () => {
  const w = { check: "a", id: "w", reason: "because", until: "2099-01-01T00:00:00.000Z", by: "human", createdAt: "2026-01-01T00:00:00.000Z" };
  const r = withFileWaivers<{ id: string; waivers?: Waiver[] }>([{ id: "a" }, { id: "b" }], [w]);
  expect(r[0]!.waivers).toEqual([{ id: "w", reason: "because", until: w.until, by: "human", createdAt: w.createdAt }]);
  expect(r[1]!.waivers).toBeUndefined();
});
