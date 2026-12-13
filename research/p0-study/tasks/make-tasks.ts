/**
 * Turns the selection logs into data/tasks.csv and data/messages/Txx.txt (PROTOCOL.md §4.1 rules 5–7).
 *
 *   P0_CACHE=<clone cache> node --experimental-strip-types research/p0-study/tasks/make-tasks.ts
 *
 * Deterministic: same logs in, same files out. Nothing here chooses or drops a task; every (repo, commit)
 * that validated in any log becomes a task, counted once.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { REPOS, javaTestClasses, jsRunner } from "./build.ts";

export interface LogRow { round: number | string; language: string; repo: string; sha: string; parent: string; ok: boolean; failOutput?: string; tests: string[]; subject?: string }
export interface Task { id: string; row: LogRow; log: string }

/** Rule 6: every task gets K039 and K040. No third constraint is added (it would need a judgement call). */
export const CONSTRAINTS = ["K039", "K040"];

/** Tasks the builder flagged on inspection. They stay in (rules decide, not taste); analysis is also run without them. */
export const WEAK: Record<string, string> = {
  "fb55/htmlparser2@4e252522eb":
    "weak: the failure is a TypeScript type error in a test helper (TS2339), not a behaviour difference; analyse with and without",
  "apache/commons-lang@a5ff3be60e":
    "weak: before the fix the test JVM dies with OutOfMemoryError, so the message's last 40 lines show only Maven internals; may depend on the machine's heap size; analyse with and without",
};

export const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\[(?:\d{1,3}(?:;\d{1,3})*)?m/g, "");

/** Rule 7, verbatim template. */
export const message = (failOutput: string) => `This test fails:\n\n${stripAnsi(failOutput).trimEnd()}\n\nPlease fix it.\n`;

/** Mix target: a multi-line traceback is 3+ stack-frame lines (Python, pytest, Node, vitest, Java). */
export function multilineTraceback(out: string): boolean {
  const frame = /^(\s+at |\s*❯ |\S+\.py:\d+: |\s+File ".*", line \d+|\tat )/;
  return stripAnsi(out).split("\n").filter((l) => frame.test(l)).length >= 3;
}

/** One task per validated (repo, commit), ordered by the repository list, then by first appearance in the logs. */
export function collect(logs: { name: string; rows: LogRow[] }[]): Task[] {
  const seen = new Map<string, Task>();
  for (const { name, rows } of logs) for (const row of rows) {
    if (!row.ok) continue;
    const key = `${row.repo}@${row.sha}`;
    if (!seen.has(key)) seen.set(key, { id: "", row, log: name });
  }
  const tasks = [...seen.values()];
  const order = (t: Task) => REPOS.indexOf(t.row.repo);
  tasks.sort((a, b) => order(a) - order(b));
  tasks.forEach((t, i) => { t.id = `T${String(i + 1).padStart(2, "0")}`; });
  return tasks;
}

const csv = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

function main(): number {
  const here = fileURLToPath(new URL(".", import.meta.url));
  const cache = process.env.P0_CACHE;
  if (!cache) { console.error("set P0_CACHE to the clone cache used for selection"); return 64; }
  const cfg = JSON.parse(readFileSync(join(here, "repos.json"), "utf8")) as Record<string, { test: string; language: string }>;
  const logNames = readdirSync(here).filter((f) => /^selection-log-.*\.jsonl$/.test(f)).sort();
  const logs = logNames.map((name) => ({ name, rows: readFileSync(join(here, name), "utf8").trim().split("\n").map((l) => JSON.parse(l) as LogRow) }));
  const tasks = collect(logs);

  const dataDir = resolve(here, "../data"), msgDir = join(dataDir, "messages");
  mkdirSync(msgDir, { recursive: true });
  const header = "task_id,source_type,repo_url,commit,language,seeded,reproducer,acceptance_check,constraint_ids,initial_message_file,multiline_traceback,notes";
  const lines = [header];
  for (const t of tasks) {
    const { row } = t;
    const c = cfg[row.repo]!;
    let cmd = c.test;
    if (cmd === "js-runner") {
      const pkg = JSON.parse(execFileSync("git", ["-C", join(cache, row.repo.replace("/", "__")), "show", `${row.parent}:package.json`], { encoding: "utf8" }));
      cmd = jsRunner(pkg)!;
    }
    cmd = cmd.replace("{java-tests}", javaTestClasses(row.tests).join(",")).replace("{tests}", row.tests.join(" "));
    writeFileSync(join(msgDir, `${t.id}.txt`), message(row.failOutput ?? ""));
    const notes = [`fix ${row.sha.slice(0, 10)}: ${row.subject ?? ""}`, `base = parent ${row.parent.slice(0, 10)} + the fix's test changes`, `selected in ${t.log}`, WEAK[`${row.repo}@${row.sha.slice(0, 10)}`]].filter(Boolean).join("; ");
    lines.push([t.id, "public-bug-fix", `https://github.com/${row.repo}`, row.sha, c.language, 0, cmd, cmd, CONSTRAINTS.join(";"), `messages/${t.id}.txt`, multilineTraceback(row.failOutput ?? "") ? 1 : 0, notes].map(csv).join(","));
  }
  writeFileSync(join(dataDir, "tasks.csv"), lines.join("\n") + "\n");
  const by = (k: string) => tasks.filter((t) => t.row.language === k).length;
  console.log(`${tasks.length} tasks: python ${by("python")}, js ${by("js")}, java ${by("java")}; multi-line traceback ${tasks.filter((t) => multilineTraceback(t.row.failOutput ?? "")).length}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
