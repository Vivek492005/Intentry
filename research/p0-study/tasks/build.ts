/**
 * Task builder for the P0 study, implementing PROTOCOL.md §4.1.
 *
 *   node --experimental-strip-types research/p0-study/tasks/build.ts mine <owner/repo> [--limit N]
 *   node --experimental-strip-types research/p0-study/tasks/build.ts validate <owner/repo> <fix-sha> --setup "<cmd>" --test "<cmd with {tests}>"
 *
 * Clones go to $P0_CACHE (default: <tmp>/intentry-p0-cache). Commands run in bash (Git Bash on Windows).
 */
import { spawnSync, execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mulberry32 } from "../analyze.ts";

export const SEED = 396294187;
export const REPOS = [
  "more-itertools/more-itertools", "mahmoud/boltons", "python-humanize/humanize", "jpadilla/pyjwt",
  "python-attrs/attrs", "arrow-py/arrow", "python-poetry/tomlkit", "pallets/click",
  "pillarjs/path-to-regexp", "jshttp/cookie", "ljharb/qs", "npm/node-semver",
  "yargs/yargs-parser", "markedjs/marked", "uuidjs/uuid", "mde/ejs",
  // Amendment A1: appended so the seeds of the repositories above do not change.
  "cheeriojs/cheerio", "fb55/htmlparser2", "eemeli/yaml", "moment/luxon",
  "nodeca/js-yaml", "markdown-it/markdown-it", "mozilla/nunjucks", "josdejong/mathjs",
  // Amendment A2 (Java), appended after A1.
  "apache/commons-lang", "apache/commons-text", "apache/commons-csv", "apache/commons-cli",
  "apache/commons-codec", "jhy/jsoup", "google/gson", "FasterXML/jackson-core",
];

/** Amendment A2 item 3: Surefire class names from the fix's test files (test sources under src/test/java only). */
export function javaTestClasses(files: string[]): string[] {
  const out = new Set<string>();
  for (const f of files) {
    const m = /(?:^|\/)src\/test\/java\/(?:.*\/)?([A-Za-z0-9_$]+)\.java$/.exec(f);
    if (m && /(^Test|Tests?$|TestCase$)/.test(m[1]!)) out.add(m[1]!);
  }
  return [...out].sort();
}

const RUNNERS: [string, string][] = [
  ["vitest", "npx --no-install vitest run {tests}"],
  ["jest", "npx --no-install jest {tests}"],
  ["mocha", "npx --no-install mocha {tests}"],
  ["ava", "npx --no-install ava {tests}"],
  ["tap", "npx --no-install tap {tests}"],
];

/** Amendment A1 item 2: the project's own runner, on the fix's test files only. Pure, so it can be unit-tested. */
export function jsRunner(pkg: { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }): string | undefined {
  const script = pkg.scripts?.test ?? "";
  for (const [name, cmd] of RUNNERS) if (new RegExp(`(^|[\\s/&;|(])${name}(\\s|$)`).test(script)) return cmd;
  if (/node\s+--test\b/.test(script)) return "node --test {tests}";
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const [name, cmd] of RUNNERS) if (name in deps) return cmd;
  return undefined;
}

const CODE = /\.(py|js|mjs|cjs|ts|mts|cts|java)$/;
const MANIFEST = /(^|\/)(package\.json|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|setup\.py|setup\.cfg|pyproject\.toml|poetry\.lock|requirements[^/]*\.txt|pom\.xml|build\.gradle(\.kts)?)$/;
export const isTest = (p: string) => /(^|\/)(tests?|__tests__|specs?|testing)\//.test(p) || /(^|\/)(test_[^/]*|[^/]*_test\.py|[^/]*\.(test|spec)\.[cm]?[jt]s)$/.test(p);

export interface FileStat { path: string; added: number; deleted: number }
export interface Candidate { sha: string; date: string; subject: string; src: string[]; tests: string[]; srcLines: number }

/** PROTOCOL §4.1 rule 2. Pure, so it can be unit-tested. */
export function eligible(subject: string, date: string, files: FileStat[]): Candidate | undefined {
  if (!/\b(fix|fixes|fixed|bug)\b/i.test(subject)) return undefined;
  if (date < "2020-01-01") return undefined;
  if (files.some((f) => MANIFEST.test(f.path))) return undefined;
  const tests = files.filter((f) => isTest(f.path)).map((f) => f.path);
  const srcFiles = files.filter((f) => CODE.test(f.path) && !isTest(f.path));
  const srcLines = srcFiles.reduce((n, f) => n + f.added + f.deleted, 0);
  if (!tests.length || srcFiles.length < 1 || srcFiles.length > 3 || srcLines > 60) return undefined;
  return { sha: "", date, subject, src: srcFiles.map((f) => f.path), tests, srcLines };
}

/** Seeded order per repository: independent of which other repos were mined. */
export function seededOrder<T>(items: T[], repo: string): T[] {
  const rnd = mulberry32(SEED + REPOS.indexOf(repo));
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out;
}

const CACHE = process.env.P0_CACHE ?? join(tmpdir(), "intentry-p0-cache");
const git = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });

function clone(repo: string): string {
  const dir = join(CACHE, repo.replace("/", "__"));
  if (!existsSync(join(dir, ".git"))) {
    mkdirSync(CACHE, { recursive: true });
    execFileSync("git", ["clone", "-q", `https://github.com/${repo}.git`, dir], { stdio: "inherit" });
  }
  return dir;
}

export function mine(repo: string): Candidate[] {
  if (!REPOS.includes(repo)) throw new Error(`${repo} is not in the pre-registered list (PROTOCOL §4.1)`);
  const dir = clone(repo);
  const log = git(dir, "log", "--no-merges", "--since=2020-01-01", "--numstat", "--format=@@%H%x09%cs%x09%s", "HEAD");
  const out: Candidate[] = [];
  for (const block of log.split("@@").slice(1)) {
    const [head, ...lines] = block.trim().split("\n");
    const [sha, date, subject] = head!.split("\t");
    const files = lines.filter(Boolean).map((l) => { const [a, d, p] = l.split("\t"); return { path: p!, added: Number(a) || 0, deleted: Number(d) || 0 }; });
    const c = eligible(subject ?? "", date ?? "", files);
    if (c) out.push({ ...c, sha: sha! });
  }
  return seededOrder(out, repo);
}

function sh(cmd: string, cwd: string, timeoutSec: number) {
  const r = spawnSync("bash", ["-c", cmd], { cwd, encoding: "utf8", timeout: timeoutSec * 1000, maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, timedOut: r.error?.message.includes("ETIMEDOUT") ?? false, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

export function sanitize(output: string, workdir: string): string {
  const variants = [workdir, workdir.replace(/\\/g, "/"), workdir.replace(/\\/g, "\\\\"), "/" + workdir.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d) => d.toLowerCase())];
  let s = output;
  for (const v of variants) s = s.split(v).join("<repo>");
  return s.replace(/C:[\\/]+Users[\\/]+[^\\/\s]+/gi, "<home>").replace(/\/c\/Users\/[^/\s]+/gi, "<home>");
}

export interface Validation { repo: string; sha: string; parent: string; ok: boolean; reason?: string; failOutput?: string; tests: string[]; src: string[]; seconds: number }

export function validate(repo: string, sha: string, setup: string, testTpl: string): Validation {
  const t0 = Date.now();
  const dir = clone(repo);
  const parent = git(dir, "rev-parse", `${sha}^`).trim();
  const files = git(dir, "diff", "--name-only", parent, sha).split("\n").filter(Boolean);
  const tests = files.filter(isTest), src = files.filter((f) => !isTest(f));
  const work = join(CACHE, "work", `${repo.replace("/", "__")}-${sha.slice(0, 8)}`);
  rmSync(work, { recursive: true, force: true });
  git(dir, "worktree", "prune");
  git(dir, "worktree", "add", "-q", "--detach", work, parent);
  const res = (ok: boolean, reason?: string, failOutput?: string): Validation => ({ repo, sha, parent, ok, reason, failOutput, tests, src, seconds: Math.round((Date.now() - t0) / 1000) });
  try {
    // task base = parent + the fix's test changes only
    const testPatch = git(dir, "diff", "--binary", parent, sha, "--", ...tests);
    writeFileSync(join(work, ".p0-test.patch"), testPatch);
    git(work, "apply", "--whitespace=nowarn", ".p0-test.patch");
    rmSync(join(work, ".p0-test.patch"));
    const s = sh(setup, work, 600);
    if (s.code !== 0) return res(false, `setup failed (${s.timedOut ? "timeout" : `exit ${s.code}`}): ${s.out.slice(-300)}`);
    let tpl = testTpl;
    if (tpl.includes("{java-tests}")) {
      const classes = javaTestClasses(tests.filter((t) => existsSync(join(work, t))));
      if (!classes.length) return res(false, "no test class among the changed test files (amendment A2)");
      tpl = tpl.replace("{java-tests}", classes.join(","));
    }
    if (tpl === "js-runner") {
      const found = jsRunner(JSON.parse(readFileSync(join(work, "package.json"), "utf8")));
      if (!found) return res(false, "no single-file test runner found in package.json (amendment A1)");
      tpl = found;
    }
    const cmd = tpl.replace("{tests}", tests.filter((t) => existsSync(join(work, t))).join(" "));
    const before = sh(cmd, work, 180);
    if (before.timedOut) return res(false, "test timed out before the fix");
    if (before.code === 0) return res(false, "test already passes before the fix");
    const failOutput = sanitize(before.out.replace(/\r\n/g, "\n"), work).trimEnd().split("\n").slice(-40).join("\n");
    const srcPatch = git(dir, "diff", "--binary", parent, sha, "--", ...src);
    writeFileSync(join(work, ".p0-src.patch"), srcPatch);
    git(work, "apply", "--whitespace=nowarn", ".p0-src.patch");
    rmSync(join(work, ".p0-src.patch"));
    const after = sh(cmd, work, 180);
    if (after.code !== 0) return res(false, `test still fails with the full fix (${after.timedOut ? "timeout" : `exit ${after.code}`}): ${sanitize(after.out, work).slice(-300)}`, failOutput);
    return res(true, undefined, failOutput);
  } catch (e) {
    return res(false, `error: ${(e as Error).message.slice(0, 300)}`);
  } finally {
    try { git(dir, "worktree", "remove", "--force", work); } catch { rmSync(work, { recursive: true, force: true }); }
  }
}

/** Rule 5: the repo the agent gets. Parent commit + the fix's test changes, committed as one "task base" commit, no history of the fix. */
export function prepare(repo: string, sha: string, dest: string): string {
  const dir = clone(repo);
  const parent = git(dir, "rev-parse", `${sha}^`).trim();
  const tests = git(dir, "diff", "--name-only", parent, sha).split("\n").filter(Boolean).filter(isTest);
  if (existsSync(dest)) throw new Error(`${dest} already exists`);
  // A fresh repository with only the files, so no object of the fix (or later history) is reachable or even present.
  mkdirSync(dest, { recursive: true });
  git(dir, "archive", "--format=tar", "-o", join(dest, ".p0-base.tar"), parent);
  execFileSync("tar", ["-xf", ".p0-base.tar"], { cwd: dest }); // relative name: Windows tar mangles drive paths
  rmSync(join(dest, ".p0-base.tar"));
  git(dest, "init", "-q", "-b", "task");
  writeFileSync(join(dest, ".p0-test.patch"), git(dir, "diff", "--binary", parent, sha, "--", ...tests));
  git(dest, "apply", "--whitespace=nowarn", ".p0-test.patch");
  rmSync(join(dest, ".p0-test.patch"));
  git(dest, "add", "-A");
  git(dest, "-c", "user.name=p0-study", "-c", "user.email=p0-study@localhost", "commit", "-q", "-m", "task base");
  return parent;
}

function arg(argv: string[], name: string): string | undefined { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; }

function main(argv: string[]): number {
  const [cmd, repo, sha] = argv;
  if (cmd === "mine" && repo) {
    const list = mine(repo);
    const limit = Number(arg(argv, "--limit") ?? 10);
    console.log(`${list.length} eligible commits in ${repo}; first ${Math.min(limit, list.length)} in seeded order:`);
    for (const c of list.slice(0, limit)) console.log(`${c.sha.slice(0, 10)}  ${c.date}  src=${c.src.length} (${c.srcLines} lines)  tests=${c.tests.length}  ${c.subject.slice(0, 70)}`);
    return 0;
  }
  if (cmd === "validate" && repo && sha) {
    const setup = arg(argv, "--setup"), test = arg(argv, "--test");
    if (!setup || !test) { console.error("validate needs --setup and --test"); return 64; }
    console.log(JSON.stringify(validate(repo, sha, setup, test), null, 2));
    return 0;
  }
  if (cmd === "prepare" && repo && sha && argv[3]) {
    const parent = prepare(repo, sha, resolve(argv[3]));
    console.log(`task base ready in ${argv[3]} (parent ${parent.slice(0, 10)} + test changes, fresh repo, one commit)`);
    return 0;
  }
  if (cmd === "select") {
    // Round N: for each listed repo, walk its seeded candidates until one validates (PROTOCOL §4.1 rule 3).
    const cfg = JSON.parse(readFileSync(new URL("./repos.json", import.meta.url), "utf8")) as Record<string, { setup: string; test: string; language: string }>;
    const round = Number(arg(argv, "--round") ?? 1);
    const maxTries = Number(arg(argv, "--max-tries") ?? 8);
    const only = arg(argv, "--repo");
    const logPath = resolve(arg(argv, "--log") ?? "research/p0-study/tasks/selection-log.jsonl");
    for (const r of REPOS.filter((x) => !only || x === only)) {
      const c = cfg[r];
      if (!c) { appendFileSync(logPath, JSON.stringify({ round, repo: r, ok: false, reason: "no environment config" }) + "\n"); continue; }
      let found = 0, tried = 0;
      for (const cand of mine(r)) {
        if (tried >= maxTries) break;
        tried++;
        const v = validate(r, cand.sha, c.setup, c.test);
        appendFileSync(logPath, JSON.stringify({ round, language: c.language, date: cand.date, subject: cand.subject, ...v }) + "\n");
        console.log(`${v.ok ? "OK  " : "skip"} ${r} ${cand.sha.slice(0, 10)} ${v.ok ? "" : v.reason?.slice(0, 120)}`);
        if (v.ok && ++found >= round) break; // round 2 takes the 2nd validating candidate, etc.
      }
      if (found < round) console.log(`----  ${r}: no validating candidate in ${tried} tries`);
    }
    return 0;
  }
  console.error("usage: build.ts mine <owner/repo> [--limit N] | validate <owner/repo> <sha> --setup CMD --test CMD | select [--round N] [--repo R] | prepare <owner/repo> <fix-sha> <dest>");
  return 64;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
