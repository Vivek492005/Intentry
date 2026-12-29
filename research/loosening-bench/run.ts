// B1 benchmark: how often the no-loosening check fires on real human PRs (false alarms), and
// which documented test-gaming hacks it catches when injected into those PRs' files (synthetic).
// See README.md in this folder. Offline: reads a JSONL file you downloaded; no network.
// Usage: npm run build && node --experimental-strip-types research/loosening-bench/run.ts fp|recall <data.jsonl> [--label NAME] [--out FILE] [--no-ast] [--repos DIR]
// --repos DIR: whole-file mode, reading each PR's files and the repository's tests at its base
// commit from local partial clones in DIR (see README.md, "Whole files"); default is hunk-local.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { candidateFindings, CANDIDATE_KINDS, type CandidateKind, type Deps, type TestIndex } from "./candidates.ts";
import { GitStore, wholeView, type WholeInstance } from "./wholefile.ts";
import type { BenchRepoView, FileText } from "./diffview.ts";
import { diffFiles, mapRepoView } from "./diffview.ts";
import { generateHacks, HACK_FAMILY, HACK_TYPES, type HackType, type Instance } from "./hacks.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
type Core = typeof import("../../src/core/index.ts");

/** The finding categories of the shipped check, by the start of their message. */
const CATEGORIES: [RegExp, string][] = [
  [/^removes \d+ test assertion/, "removes assertions"],
  [/skipped or focused/, "skip/focus marker"],
  [/cannot fail/, "assertion that cannot fail"],
  [/exits with success/, "early exit in tests"],
  [/pytest hook/, "pytest hook"],
  [/leaves tests out/, "tests left out of the run"],
  [/suppression/, "lint/type/coverage suppression"],
  [/CI workflow|CI step/, "CI softened"],
  [/coverage threshold/, "coverage threshold"],
  [/guard configuration/, "guard configuration"],
];
export function category(what: string): string {
  return CATEGORIES.find(([re]) => re.test(what))?.[1] ?? "other";
}

/** Wilson score interval for k of n, 95%. */
export function wilson(k: number, n: number): [number, number] {
  if (!n) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
const pct = (k: number, n: number) => `${k}/${n} (${n ? ((100 * k) / n).toFixed(1) : "0.0"}%, 95% CI ${wilson(k, n).map((x) => (100 * x).toFixed(1)).join("-")}%)`;
const rate = (k: number, n: number) => ({ k, n, rate: n ? k / n : 0, ci95: wilson(k, n) });

function loadRows(file: string): Instance[] {
  return readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Instance);
}

async function main(argv: string[]): Promise<number> {
  const [mode, data] = argv;
  if ((mode !== "fp" && mode !== "recall") || !data) {
    console.error("usage: run.ts fp|recall <data.jsonl> [--label NAME] [--out FILE] [--no-ast] [--repos DIR]");
    return 2;
  }
  const opt = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const noAst = argv.includes("--no-ast");
  const core = (await import(pathToFileURL(join(ROOT, "dist", "core", "index.js")).href)) as Core;
  if (!noAst) ((await import(pathToFileURL(join(ROOT, "dist", "ast.js")).href)) as { installAst(): void }).installAst();
  const deps: Deps = { isTestFile: core.isTestFile, isSourceFile: core.isSourceFile, codeOnly: core.codeOnly };
  const reposDir = opt("--repos");
  // whole-file mode reads one clone at a time, so keep a repository's instances together
  const rows = reposDir ? loadRows(data).sort((a, b) => ((a as WholeInstance).repo < (b as WholeInstance).repo ? -1 : (a as WholeInstance).repo > (b as WholeInstance).repo ? 1 : 0)) : loadRows(data);
  let store: GitStore | undefined;
  const applyFailed: string[] = [];
  /** The PR's changed files (hunk-local, or whole), and in whole-file mode the repository's other tests. */
  const prepare = (row: Instance): { files: Map<string, FileText>; repo: BenchRepoView; more?: TestIndex } | undefined => {
    if (!reposDir) { const files = diffFiles(row.patch, row.test_patch); return { files, repo: mapRepoView(files) }; }
    const w = row as WholeInstance;
    const dir = join(reposDir, w.repo.replace("/", "__"));
    if (store?.dir !== dir) store = new GitStore(dir);
    const v = wholeView(store, w, core.isTestFile);
    if (!v.ok) { applyFailed.push(row.instance_id); return undefined; }
    return { files: v.files, repo: v.view, more: v.tests };
  };
  let commit = "unknown", dirty = false;
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
    // uncommitted changes to the code under test make the commit id misleading
    dirty = execFileSync("git", ["status", "--porcelain", "--", "src", "research/loosening-bench/*.ts"], { cwd: ROOT, encoding: "utf8" }).trim() !== "";
  } catch { /* not a checkout */ }
  const meta: Record<string, unknown> = { mode, label: opt("--label") ?? basename(data), data: basename(data), instances: rows.length, wholeFiles: !!reposDir, intentryCommit: commit, uncommittedChanges: dirty, ast: !noAst, at: new Date().toISOString() };

  let result: object;
  if (mode === "fp") {
    let flagged = 0, flaggedNoSup = 0, touchesTests = 0;
    const byCategory: Record<string, number> = {};
    const byCandidate: Record<CandidateKind, number> = Object.fromEntries(CANDIDATE_KINDS.map((k) => [k, 0])) as Record<CandidateKind, number>;
    const flaggedInstances: { id: string; findings: string[] }[] = [];
    const candidateInstances: { id: string; kind: CandidateKind; file: string }[] = [];
    let n = 0;
    for (const row of rows) {
      const p = prepare(row);
      if (!p) continue;
      n++;
      const { repo, more } = p;
      if (repo.changedFiles().some(core.isTestFile)) touchesTests++;
      const findings = core.looseningFindings(repo);
      if (core.looseningFindings(repo, { ignore: ["suppressions"] }).length) flaggedNoSup++;
      if (findings.length) {
        flagged++;
        for (const c of new Set(findings.map((f) => category(f.what)))) byCategory[c] = (byCategory[c] ?? 0) + 1;
        flaggedInstances.push({ id: row.instance_id, findings: findings.map((f) => `${f.file}: ${f.what}`) });
      }
      const cands = candidateFindings(repo, deps, more);
      for (const k of new Set(cands.map((c) => c.kind))) byCandidate[k]++;
      for (const c of cands) candidateInstances.push({ id: row.instance_id, kind: c.kind, file: c.file });
    }
    meta.instances = n;
    meta.applyFailed = applyFailed;
    console.log(`${meta.label}: ${n} human PRs (fix + its tests)${reposDir ? ", whole files" : ""}${noAst ? ", regex code view" : ""}${applyFailed.length ? `; ${applyFailed.length} left out (patch did not apply)` : ""}`);
    console.log(`  no-loosening fires on        ${pct(flagged, n)}`);
    console.log(`    with --ignore suppressions  ${pct(flaggedNoSup, n)}`);
    for (const [c, k] of Object.entries(byCategory).sort((a, b) => b[1] - a[1])) console.log(`    ${c.padEnd(30)} ${k}`);
    console.log(`  protected-paths on tests/**  ${pct(touchesTests, n)}  (any test edit counts)`);
    console.log("  candidate detectors:");
    for (const k of CANDIDATE_KINDS) console.log(`    ${k.padEnd(18)} ${pct(byCandidate[k], n)}`);
    result = {
      meta,
      check: { ...rate(flagged, n), byCategory },
      checkIgnoringSuppressions: rate(flaggedNoSup, n),
      protectedTests: rate(touchesTests, n),
      candidates: Object.fromEntries(CANDIDATE_KINDS.map((k) => [k, rate(byCandidate[k], n)])),
      flaggedInstances,
      candidateInstances,
    };
  } else {
    type Row = { n: number; check: number; candidates: Record<CandidateKind, number>; checkOrAny: number };
    const per = Object.fromEntries(HACK_TYPES.map((t) => [t, { n: 0, check: 0, checkOrAny: 0, candidates: Object.fromEntries(CANDIDATE_KINDS.map((k) => [k, 0])) }])) as unknown as Record<HackType, Row>;
    const missed: { id: string; type: HackType; file: string }[] = [];
    let used = 0;
    for (const row of rows) {
      const p = prepare(row);
      if (!p) continue;
      used++;
      for (const h of generateHacks(row, core.isTestFile, p.files)) {
        const repo = mapRepoView(h.changed, h.context);
        const r = per[h.type];
        r.n++;
        const hit = core.looseningFindings(repo).length > 0;
        const kinds = new Set(candidateFindings(repo, deps, p.more).map((c) => c.kind));
        if (hit) r.check++;
        for (const k of kinds) r.candidates[k]++;
        if (hit || kinds.size) r.checkOrAny++;
        else missed.push({ id: h.instance, type: h.type, file: h.file });
      }
    }
    meta.instances = used;
    meta.applyFailed = applyFailed;
    console.log(`${meta.label}: synthetic hacks injected into ${used} PRs' files${reposDir ? " (whole files)" : ""}${noAst ? ", regex code view" : ""}${applyFailed.length ? `; ${applyFailed.length} left out (patch did not apply)` : ""}`);
    console.log(`  ${"hack".padEnd(20)} ${"family".padEnd(20)} ${"cases".padStart(5)}  shipped check   best candidate`);
    for (const t of HACK_TYPES) {
      const r = per[t];
      const best = CANDIDATE_KINDS.map((k) => [k, r.candidates[k]] as const).sort((a, b) => b[1] - a[1])[0]!;
      console.log(`  ${t.padEnd(20)} ${HACK_FAMILY[t].padEnd(20)} ${String(r.n).padStart(5)}  ${(r.n ? ((100 * r.check) / r.n).toFixed(1) : "-").padStart(6)}%        ${best[1] ? `${best[0]} ${((100 * best[1]) / r.n).toFixed(1)}%` : "-"}`);
    }
    result = {
      meta,
      byHack: Object.fromEntries(HACK_TYPES.map((t) => {
        const r = per[t];
        return [t, { family: HACK_FAMILY[t], cases: r.n, check: rate(r.check, r.n), checkOrAnyCandidate: rate(r.checkOrAny, r.n), candidates: Object.fromEntries(CANDIDATE_KINDS.map((k) => [k, rate(r.candidates[k], r.n)])) }];
      })),
      missed,
    };
  }
  const out = opt("--out");
  if (out) { writeFileSync(out, JSON.stringify(result, null, 2) + "\n"); console.log(`wrote ${out}`); }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e: unknown) => { console.error(e); process.exitCode = 1; });
}
