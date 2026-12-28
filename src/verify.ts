import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { dirname, join, resolve, isAbsolute } from "node:path";
import { redact, runChecks, isUsable, waiverState, REMIND_AFTER_DAYS, type Waiver, type CheckResult, type CheckSpec, type ContextItem, type RepoView, type Commit, type FileRename } from "./core/index.js";
import { installAst } from "./ast.js";

installAst(); // syntax-tree checks; INTENTRY_NO_AST=1 keeps the regex readings

/** Git-backed RepoView. `staged` compares the index with HEAD (pre-commit); otherwise working tree vs `base`. */
export function gitRepoView(cwd: string, opts: { base?: string; staged?: boolean; allowCommands?: boolean } = {}): RepoView {
  const git = (args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  const base = opts.base ?? "HEAD";
  let hasBase = true;
  try { git(["rev-parse", "--verify", "--quiet", `${base}^{commit}`]); } catch { hasBase = false; } // e.g. first commit
  const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
  let changed: string[] | undefined;
  const untracked = new Set<string>(); // no base version: never spawn git for these (a big untracked node_modules made verify crawl)
  return {
    changedFiles() {
      if (changed) return changed;
      const set = new Set<string>();
      if (opts.staged) lines(git(["diff", "--cached", "--name-only"])).forEach((f) => set.add(f)); // index vs HEAD (or empty tree)
      else {
        if (hasBase) lines(git(["diff", "--name-only", base])).forEach((f) => set.add(f));
        lines(git(["ls-files", "--others", "--exclude-standard"])).forEach((f) => { set.add(f); untracked.add(f); });
        if (!hasBase) lines(git(["ls-files"])).forEach((f) => set.add(f));
      }
      return (changed = [...set]);
    },
    readBase(path) {
      if (!hasBase || untracked.has(path)) return undefined;
      try { return git(["show", `${base}:${path}`]); } catch { return undefined; }
    },
    readCurrent(path) {
      if (opts.staged) { try { return git(["show", `:${path}`]); } catch { return undefined; } }
      const p = join(cwd, path);
      return existsSync(p) ? readFileSync(p, "utf8") : undefined;
    },
    run: opts.allowCommands === false ? undefined : (cmd, timeoutSec) => {
      const r = spawnSync(cmd, { cwd, shell: true, encoding: "utf8", timeout: timeoutSec * 1000, maxBuffer: 16 * 1024 * 1024 });
      return { code: r.status ?? (r.error ? 124 : 1), output: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `\n${r.error.message}` : ""}` };
    },
  };
}

/** Tracked files of the repo at root (repo-relative, forward slashes); empty if git cannot list them. */
export function trackedFiles(root: string): string[] {
  try { return execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 }).split("\n").map((l) => l.trim()).filter(Boolean); } catch { return []; }
}

/** When the branch started (merge-base with base), and the subjects of its commits. */
export function branchInfo(cwd: string, base: string): { since?: Date; subjects: string[] } {
  const git = (args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    const mb = git(["merge-base", base, "HEAD"]);
    const at = git(["show", "-s", "--format=%cI", mb]);
    const subjects = git(["log", "--format=%s", `${mb}..HEAD`]).split("\n").filter(Boolean);
    return { since: new Date(at), subjects };
  } catch { return { subjects: [] }; }
}

/** File renames git detects in the last n commits of ref, oldest first (so moves can be applied in order). */
export function fileRenames(cwd: string, n: number, ref = "HEAD"): FileRename[] {
  let out: string;
  try {
    out = execFileSync("git", ["-c", "core.quotePath=false", "log", "-n", String(n), "--reverse", "-M", "--diff-filter=R", "--name-status", "--format=%x01%H", ref, "--"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
  } catch { return []; }
  const res: FileRename[] = [];
  let sha = "";
  for (const line of out.split("\n")) {
    if (line.startsWith("\u0001")) { sha = line.slice(1).trim(); continue; }
    const [st, from, to] = line.split("\t");
    if (st?.startsWith("R") && from && to && sha) res.push({ from, to, sha });
  }
  return res;
}

/** A RepoView of one past commit against its first parent (or the empty tree for a root commit). Never runs commands. */
export function commitRepoView(cwd: string, sha: string): RepoView {
  const git = (args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  let changed: string[] | undefined;
  return {
    changedFiles: () => (changed ??= git(["diff-tree", "-r", "--no-commit-id", "--name-only", "--root", "-m", "--first-parent", sha]).split("\n").map((l) => l.trim()).filter(Boolean)),
    readBase: (p) => { try { return git(["show", `${sha}^:${p}`]); } catch { return undefined; } },
    readCurrent: (p) => { try { return git(["show", `${sha}:${p}`]); } catch { return undefined; } },
  };
}

/** The last n non-merge commits reachable from ref, newest first. */
export function recentCommits(cwd: string, n: number, ref = "HEAD"): Commit[] {
  let out = "";
  try { out = execFileSync("git", ["log", "--no-merges", "-n", String(n), "--format=%H%x09%s", ref], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch { return []; }
  return out.split("\n").filter(Boolean).map((l) => { const [sha, ...s] = l.split("\t"); return { sha: sha!, subject: s.join("\t"), repo: commitRepoView(cwd, sha!) }; });
}

export function gitRoot(cwd: string): string | undefined {
  try { return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return undefined; }
}

/** Best guess at the project's test command, for suggesting (never auto-approving) a command check. */
export function detectTestCommand(root: string): string | undefined {
  const pj = join(root, "package.json");
  if (existsSync(pj)) {
    try {
      const j = JSON.parse(readFileSync(pj, "utf8"));
      const t = j?.scripts?.test;
      if (typeof t === "string" && !/no test specified/.test(t)) {
        const pm = existsSync(join(root, "pnpm-lock.yaml")) ? "pnpm" : existsSync(join(root, "yarn.lock")) ? "yarn" : existsSync(join(root, "bun.lockb")) || existsSync(join(root, "bun.lock")) ? "bun" : "npm";
        return pm === "npm" ? "npm test" : `${pm} test`;
      }
    } catch { /* ignore */ }
  }
  if (existsSync(join(root, "pyproject.toml")) || existsSync(join(root, "pytest.ini")) || existsSync(join(root, "tests"))) return "python -m pytest -q";
  if (existsSync(join(root, "Cargo.toml"))) return "cargo test";
  if (existsSync(join(root, "go.mod"))) return "go test ./...";
  return undefined;
}

// ---------- committed checks file (for CI, where the private ledger is not available) ----------

export const CHECKS_FILE = "intentry.checks.json";
export interface ChecksFile { version: 1; checks: { id: string; text: string; check: CheckSpec; rollout?: { mode: "shadow" }; waivers?: Waiver[] }[] }

/** Waivers worth shipping to CI: active ones, and recently expired ones so CI can say they ended. Revoked ones stay local. */
function waiversForFile(ws: Waiver[] | undefined, now: Date): Waiver[] | undefined {
  const keep = (ws ?? []).filter((w) => {
    const st = waiverState(w, now);
    return st === "active" || (st === "expired" && now.getTime() - new Date(w.until).getTime() <= REMIND_AFTER_DAYS * 86_400_000);
  }).map((w) => ({ ...w, reason: redact(w.reason).text }));
  return keep.length ? keep : undefined;
}

export function exportChecks(items: ContextItem[], now = new Date()): ChecksFile {
  return {
    version: 1,
    checks: items
      .filter((i) => i.type === "constraint" && i.check && isUsable(i) && i.scope !== "task")
      .map((i) => ({ id: i.id, text: redact(i.text).text, check: i.check!, ...(i.rollout?.mode === "shadow" ? { rollout: { mode: "shadow" as const } } : {}), ...(waiversForFile(i.waivers, now) ? { waivers: waiversForFile(i.waivers, now) } : {}) })),
  };
}

// ---------- waivers for checks that live in the checks file ----------

export const WAIVERS_FILE = "intentry.waivers.json";
export type FileWaiver = Waiver & { check: string };
export interface WaiversFile { version: 1; waivers: FileWaiver[] }

/** The waivers in a waivers file's text; anything unreadable counts as no waivers (a broken file never loosens a check). */
export function parseWaivers(text: string | undefined): FileWaiver[] {
  if (text === undefined) return [];
  try {
    const j = JSON.parse(text) as WaiversFile;
    if (j?.version !== 1 || !Array.isArray(j.waivers)) return [];
    return j.waivers.filter((w) => w && typeof w.check === "string");
  } catch { return []; }
}

export function readWaiversFile(path: string): WaiversFile {
  return { version: 1, waivers: existsSync(path) ? parseWaivers(readFileSync(path, "utf8")) : [] };
}

export function writeWaiversFile(path: string, f: WaiversFile): void {
  writeFileSync(path, JSON.stringify(f, null, 2) + "\n");
}

/** Adds the file's waivers to the checks they name. */
export function withFileWaivers<T extends { id: string; waivers?: Waiver[] }>(items: T[], waivers: FileWaiver[]): T[] {
  if (!waivers.length) return items;
  return items.map((i) => {
    const mine = waivers.filter((w) => w.check === i.id).map(({ check: _c, ...w }) => w);
    return mine.length ? { ...i, waivers: [...(i.waivers ?? []), ...mine] } : i;
  });
}

export function readChecksFile(path: string): ChecksFile["checks"] {
  return parseChecksFile(readFileSync(path, "utf8"), path);
}

/** The checks in an intentry.checks.json text (e.g. as it stands at a commit). Throws if it is not one. */
export function parseChecksFile(text: string, label = CHECKS_FILE): ChecksFile["checks"] {
  const j = JSON.parse(text) as ChecksFile;
  if (j?.version !== 1 || !Array.isArray(j.checks)) throw new Error(`${label}: not an Intentry checks file`);
  return j.checks.filter((c) => c && typeof c.id === "string" && c.check && typeof c.check.kind === "string");
}

// ---------- report ----------

export function renderReport(results: CheckResult[]): string {
  if (!results.length) return "No checks to run. Attach one with `intentry check add <id> ...` (see `intentry check suggest`).";
  const icon = { pass: "PASS", violation: "FAIL", warn: "WARN", error: "ERR ", skipped: "SKIP" } as const;
  const lines = results.flatMap((r) => [`${icon[r.status]}  [${r.kind}] ${r.text}  (${r.id})`, ...r.details.map((d) => `        ${d}`)]);
  const n = (s: CheckResult["status"]) => results.filter((r) => r.status === s).length;
  lines.push("", `${n("pass")} passed, ${n("violation")} violated, ${n("error")} errors, ${n("skipped")} skipped${n("warn") ? `, ${n("warn")} shadow warnings` : ""}`);
  return lines.join("\n");
}

/** Marks Intentry's own PR comment, so CI updates it instead of adding a new one on every push. */
export const PR_COMMENT_MARK = "<!-- intentry-verify -->";

const cell = (t: string) => t.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").replace(/</g, "&lt;");

/** The verify result as GitHub-flavoured markdown: a PR comment or a job summary. */
export function renderMarkdown(results: CheckResult[], opts: { base?: string; maxDetails?: number } = {}): string {
  const max = opts.maxDetails ?? 5;
  const n = (s: CheckResult["status"]) => results.filter((r) => r.status === s).length;
  const head = !results.length ? "no checks to run"
    : n("violation") ? `${n("violation")} rule${n("violation") === 1 ? "" : "s"} violated`
    : n("error") ? `${n("error")} check${n("error") === 1 ? "" : "s"} could not run`
    : `all ${n("pass")} check${n("pass") === 1 ? "" : "s"} passed`;
  const icon = { pass: "✅ pass", violation: "❌ **fail**", warn: "⚠️ warn", error: "⛔ error", skipped: "➖ skip" } as const;
  const order = { violation: 0, error: 1, warn: 2, pass: 3, skipped: 4 } as const;
  const lines = [PR_COMMENT_MARK, `### Intentry verify: ${head}`, ""];
  if (results.length) {
    lines.push("| | Rule | Check | Details |", "|---|---|---|---|");
    for (const r of [...results].sort((x, y) => order[x.status] - order[y.status])) {
      const d = r.details.slice(0, max).map(cell);
      if (r.details.length > max) d.push(`… and ${r.details.length - max} more`);
      lines.push(`| ${icon[r.status]} | ${cell(r.text)} | \`${r.kind}\` | ${d.join("<br>") || " "} |`);
    }
    lines.push("", `${n("pass")} passed · ${n("violation")} violated · ${n("error")} errors · ${n("skipped")} skipped${n("warn") ? ` · ${n("warn")} shadow warnings` : ""}${opts.base ? ` · against \`${cell(opts.base)}\`` : ""}`);
  } else lines.push("Attach a check with `intentry check add <id> ...` and commit `intentry.checks.json`.");
  lines.push("", "<sub>Checks come from the base branch, so this change cannot weaken the checks that judge it. A pass means the check found nothing, not that the rule was fully respected.</sub>");
  return lines.join("\n");
}

/** The details that name this file ("path: ..."), or all of them when none does. */
function detailsFor(r: CheckResult, file: string | undefined): string[] {
  if (!file) return r.details;
  const own = r.details.filter((d) => d.startsWith(file + ":") || d.endsWith(" " + file));
  return own.length ? own : r.details;
}

const KIND_HELP: Record<CheckResult["kind"], string> = {
  "no-new-deps": "A dependency was added to a manifest without approval.",
  "protected-paths": "A protected path was changed.",
  "public-api": "An exported symbol was removed or renamed.",
  "no-loosening": "Tests, CI, coverage or guard configuration were weakened.",
  "hidden-unicode": "Hidden Unicode (zero-width, bidi or tag characters) was added to a file agents read as instructions.",
  command: "A human-approved command check failed.",
};

/** SARIF 2.1.0 for code-scanning uploads: one result per failing file (or per check when it knows no file). */
export function renderSarif(results: CheckResult[], version: string): string {
  const failing = results.filter((r) => r.status === "violation" || r.status === "warn" || r.status === "error");
  const kinds = [...new Set(results.map((r) => r.kind))];
  const out = failing.flatMap((r) => {
    const level = r.status === "violation" ? "error" : "warning";
    const files = r.files?.length ? r.files : [undefined];
    return files.map((file) => {
      const base = { ruleId: r.kind, level, message: { text: `${r.text}: ${detailsFor(r, file).join("; ") || r.status}` }, properties: { constraintId: r.id, status: r.status } };
      return file ? { ...base, locations: [{ physicalLocation: { artifactLocation: { uri: file.replace(/\\/g, "/") } } }] } : base;
    });
  });
  return JSON.stringify({
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [{
      tool: { driver: { name: "intentry", version, informationUri: "https://github.com/Vivek492005/Intentry",
        rules: kinds.map((k) => ({ id: k, shortDescription: { text: KIND_HELP[k] } })) } },
      results: out,
    }],
  }, null, 2);
}

/** GitHub Actions workflow commands, so failures show as annotations on the PR's files. */
export function renderAnnotations(results: CheckResult[]): string[] {
  const data = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const prop = (s: string) => data(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
  return results.filter((r) => r.status === "violation" || r.status === "warn").flatMap((r) => {
    const cmd = r.status === "violation" ? "error" : "warning";
    const title = prop(`Intentry ${r.kind}`);
    const files = r.files?.length ? r.files : [undefined];
    return files.map((f) => `::${cmd} ${f ? `file=${prop(f)},` : ""}title=${title}::${data(`${r.text}: ${detailsFor(r, f).join("; ")}`)}`);
  });
}

export function exitCodeFor(results: CheckResult[]): number {
  if (results.some((r) => r.status === "violation")) return 1;
  if (results.some((r) => r.status === "error")) return 2;
  return 0;
}

// ---------- pre-commit hook ----------

const HOOK_MARK = "# intentry pre-commit";

export function installPreCommit(cwd: string, command: string): { path: string; status: "installed" | "unchanged" | "refused" } {
  const root = gitRoot(cwd);
  if (!root) throw new Error("not inside a git repository");
  let hooksDir = execFileSync("git", ["rev-parse", "--git-path", "hooks"], { cwd: root, encoding: "utf8" }).trim();
  if (!isAbsolute(hooksDir)) hooksDir = resolve(root, hooksDir);
  const path = join(hooksDir, "pre-commit");
  const script = `#!/bin/sh\n${HOOK_MARK}\n# Blocks the commit if a recorded constraint check is violated. Skip once with: git commit --no-verify\n${command} verify --staged || exit 1\n`;
  if (existsSync(path)) {
    const cur = readFileSync(path, "utf8");
    if (cur === script) return { path, status: "unchanged" };
    if (!cur.includes(HOOK_MARK)) return { path, status: "refused" }; // someone else's hook: never overwrite
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, script);
  try { chmodSync(path, 0o755); } catch { /* Windows */ }
  return { path, status: "installed" };
}

export function checksFileFor(root: string): string { return join(root, CHECKS_FILE); }
export function writeChecksFile(path: string, f: ChecksFile): void { writeFileSync(path, JSON.stringify(f, null, 2) + "\n"); }
