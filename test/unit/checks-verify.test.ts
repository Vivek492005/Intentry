import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addedDependencies, touchedProtected, removedExports, exportedSymbols, runChecks, suggestCheck, globToRegExp, type RepoView } from "../../src/core/index.js";
import { gitRepoView, exportChecks, readChecksFile, exitCodeFor, renderReport, installPreCommit, detectTestCommand, CHECKS_FILE } from "../../src/verify.js";

function fakeRepo(base: Record<string, string>, cur: Record<string, string | undefined>, run?: RepoView["run"]): RepoView {
  return {
    changedFiles: () => Object.keys(cur),
    readBase: (p) => base[p],
    readCurrent: (p) => cur[p],
    run,
  };
}

describe("checks (#7)", () => {
  it("finds added dependencies across ecosystems", () => {
    const repo = fakeRepo(
      { "package.json": JSON.stringify({ dependencies: { a: "1" } }), "requirements.txt": "flask==2\n", "Cargo.toml": "[dependencies]\nserde = \"1\"\n", "go.mod": "module x\nrequire (\n\tgithub.com/a/b v1.0.0\n)\n" },
      { "package.json": JSON.stringify({ dependencies: { a: "1" }, devDependencies: { lodash: "4" } }), "requirements.txt": "flask==2\nrequests>=2 # http\n", "Cargo.toml": "[dependencies]\nserde = \"1\"\ntokio = { version = \"1\" }\n", "go.mod": "module x\nrequire (\n\tgithub.com/a/b v1.0.0\n\tgithub.com/c/d v0.2.0\n)\n", "pyproject.toml": "[project]\ndependencies = [\"httpx>=0.27\"]\n" },
    );
    const got = Object.fromEntries(addedDependencies(repo).map((x) => [x.file, x.added]));
    expect(got).toEqual({ "package.json": ["lodash"], "requirements.txt": ["requests"], "Cargo.toml": ["tokio"], "go.mod": ["github.com/c/d"], "pyproject.toml": ["httpx"] });
  });
  it("protected paths: globs, folders and exact files", () => {
    const repo = fakeRepo({}, { "legacy/a.py": "", "src/app.ts": "", "docs/x.md": "", "config/prod.yml": "" });
    expect(touchedProtected(repo, ["legacy/"]).sort()).toEqual(["legacy/a.py"]);
    expect(touchedProtected(repo, ["*.md"])).toEqual([]); // * does not cross folders
    expect(touchedProtected(repo, ["**/*.md", "config/prod.yml"]).sort()).toEqual(["config/prod.yml", "docs/x.md"]);
    expect(globToRegExp("src/**").test("src/a/b.ts")).toBe(true);
  });
  it("public API: detects removed TS and Python exports, ignores tests and new files", () => {
    expect([...exportedSymbols("a.ts", "export function f(){}\nexport const g = 1\nexport { h as k, j }\nexport default class X {}")].sort()).toEqual(["X", "default", "f", "g", "j", "k"]);
    expect([...exportedSymbols("m.py", "def run():\n  pass\ndef _private():\n  pass\nclass Api:\n  pass\n")].sort()).toEqual(["Api", "run"]);
    const repo = fakeRepo(
      { "src/api.ts": "export function a(){}\nexport function b(){}", "lib/m.py": "def run(): pass\n", "src/a.test.ts": "export const t=1" },
      { "src/api.ts": "export function a(){}", "lib/m.py": undefined, "src/a.test.ts": "", "src/new.ts": "export const z=1" },
    );
    expect(removedExports(repo)).toEqual([{ file: "src/api.ts", removed: ["b"], changed: [] }, { file: "lib/m.py", removed: ["run"], changed: [] }]);
  });
  it("runChecks: command checks run only when human-approved", () => {
    const calls: string[] = [];
    const repo = fakeRepo({}, {}, (cmd) => { calls.push(cmd); return { code: cmd === "ok" ? 0 : 3, output: "boom" }; });
    const res = runChecks([
      { id: "1", text: "tests pass", check: { kind: "command", run: "ok", approvedBy: "human", approvedAt: "x" } },
      { id: "2", text: "lint", check: { kind: "command", run: "bad", approvedBy: "human", approvedAt: "x" } },
      { id: "3", text: "sneaky", check: { kind: "command", run: "rm -rf /", approvedBy: "agent" as any, approvedAt: "x" } },
      { id: "4", text: "no check" },
    ], repo);
    expect(res.map((r) => r.status)).toEqual(["pass", "violation", "skipped"]);
    expect(calls).toEqual(["ok", "bad"]);
    expect(exitCodeFor(res)).toBe(1);
    expect(renderReport(res)).toContain("1 passed, 1 violated");
  });
  it("suggests checks from English and Hinglish constraints; command needs approval", () => {
    expect(suggestCheck("Do not add new dependencies")?.spec.kind).toBe("no-new-deps");
    expect(suggestCheck("naye packages mat add karo")?.spec.kind).toBe("no-new-deps");
    expect(suggestCheck("Never touch the legacy folder")?.spec).toEqual({ kind: "protected-paths", paths: ["legacy/"] });
    expect(suggestCheck("Don't modify `src/generated/`")?.spec).toEqual({ kind: "protected-paths", paths: ["src/generated/"] });
    expect(suggestCheck("legacy ko mat chhedo")?.spec).toEqual({ kind: "protected-paths", paths: ["legacy/"] });
    expect(suggestCheck("Keep the public API stable")?.spec.kind).toBe("public-api");
    const t = suggestCheck("All tests must pass", { testCommand: "npm test" });
    expect(t).toMatchObject({ needsApproval: true, spec: { kind: "command", run: "npm test" } });
    expect(suggestCheck("All tests must pass")).toBeUndefined(); // no known test command
    expect(suggestCheck("Keep the code simple")).toBeUndefined();
  });
});

describe("verify against a real git repo (#8)", () => {
  const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
  function repo() {
    const d = mkdtempSync(join(tmpdir(), "intentry-git-"));
    sh(d, "init", "-q", "-b", "main");
    writeFileSync(join(d, "package.json"), JSON.stringify({ name: "x", dependencies: { a: "1" } }));
    mkdirSync(join(d, "legacy"));
    writeFileSync(join(d, "legacy", "old.js"), "export const x = 1\n");
    sh(d, "add", "-A");
    sh(d, "commit", "-q", "-m", "init");
    return d;
  }
  const items = [
    { id: "k1", text: "No new dependencies", check: { kind: "no-new-deps" as const } },
    { id: "k2", text: "Never touch legacy/", check: { kind: "protected-paths" as const, paths: ["legacy/"] } },
  ];
  it("passes on a clean tree, fails on violations in the working tree and in staged changes", () => {
    const d = repo();
    expect(runChecks(items, gitRepoView(d)).map((r) => r.status)).toEqual(["pass", "pass"]);
    writeFileSync(join(d, "package.json"), JSON.stringify({ name: "x", dependencies: { a: "1", leftpad: "1" } }));
    writeFileSync(join(d, "legacy", "new.js"), "x"); // untracked file counts
    const wt = runChecks(items, gitRepoView(d));
    expect(wt.map((r) => r.status)).toEqual(["violation", "violation"]);
    expect(wt[0]!.details[0]).toContain("leftpad");
    // staged mode only sees what is staged
    sh(d, "add", "package.json");
    expect(runChecks(items, gitRepoView(d, { staged: true })).map((r) => r.status)).toEqual(["violation", "pass"]);
    rmSync(d, { recursive: true, force: true });
  });
  it("installs a pre-commit hook that never overwrites someone else's", () => {
    const d = repo();
    const r1 = installPreCommit(d, "intentry");
    expect(r1.status).toBe("installed");
    expect(readFileSync(r1.path, "utf8")).toContain("verify --staged");
    expect(installPreCommit(d, "intentry").status).toBe("unchanged");
    writeFileSync(r1.path, "#!/bin/sh\necho mine\n");
    expect(installPreCommit(d, "intentry").status).toBe("refused");
    expect(readFileSync(r1.path, "utf8")).toContain("echo mine");
  });
  it("checks file round-trips and excludes task-scoped and pending constraints", () => {
    const d = repo();
    const f = exportChecks([
      { id: "a", type: "constraint", text: "No new deps", createdAt: "", check: { kind: "no-new-deps" } },
      { id: "b", type: "constraint", text: "today only", createdAt: "", scope: "task", check: { kind: "no-new-deps" } },
      { id: "c", type: "constraint", text: "unconfirmed", createdAt: "", status: "pending", check: { kind: "no-new-deps" } },
      { id: "d", type: "constraint", text: "no check", createdAt: "" },
    ]);
    writeFileSync(join(d, CHECKS_FILE), JSON.stringify(f));
    expect(readChecksFile(join(d, CHECKS_FILE)).map((c) => c.id)).toEqual(["a"]);
    expect(detectTestCommand(d)).toBeUndefined(); // package.json without a test script
  });
});
