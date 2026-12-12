/**
 * P0 study: run-order generator and pre-registered analysis (see PROTOCOL.md §8–9).
 *
 *   node --experimental-strip-types research/p0-study/analyze.ts order   <data-dir> <seed>
 *   node --experimental-strip-types research/p0-study/analyze.ts analyze <data-dir>
 *
 * Uses only erasable TypeScript syntax and node: built-ins, so Node can run it directly.
 * Rows whose first column starts with "EXAMPLE" are ignored.
 */
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type Row = Record<string, string>;
export type Arm = "A" | "B" | "C";
export const ARMS: Arm[] = ["A", "B", "C"];

/** Minimal RFC 4180 CSV parser: quoted fields, escaped quotes, CRLF, newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

export function toRows(text: string): Row[] {
  const [header, ...body] = parseCsv(text);
  if (!header) return [];
  return body
    .filter((r) => !(r[0] ?? "").startsWith("EXAMPLE"))
    .map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

function readTable(dir: string, name: string): Row[] {
  const p = join(dir, name);
  return existsSync(p) ? toRows(readFileSync(p, "utf8")) : [];
}

/** Deterministic PRNG so bootstrap intervals and run orders are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Percentile bootstrap interval for the mean, resampling values (= tasks). */
export function bootstrapMeanCI(values: number[], level = 0.9, iters = 10_000, seed = 12345): [number, number] {
  if (values.length === 0) return [NaN, NaN];
  const rnd = mulberry32(seed);
  const n = values.length;
  const means = new Float64Array(iters);
  for (let b = 0; b < iters; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += values[Math.floor(rnd() * n)]!;
    means[b] = s / n;
  }
  means.sort();
  const lo = means[Math.floor(((1 - level) / 2) * iters)]!;
  const hi = means[Math.min(iters - 1, Math.ceil((1 - (1 - level) / 2) * iters) - 1)]!;
  return [lo, hi];
}

/** Wilson score interval for a proportion k/n. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [NaN, NaN];
  const p = k / n;
  const den = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** Cohen's kappa for two raters over the same items. */
export function cohensKappa(a: string[], b: string[]): number {
  if (a.length !== b.length || a.length === 0) return NaN;
  const n = a.length;
  const cats = [...new Set([...a, ...b])];
  const po = a.filter((x, i) => x === b[i]).length / n;
  const pe = cats.reduce((s, c) => s + (a.filter((x) => x === c).length / n) * (b.filter((x) => x === c).length / n), 0);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}

/** Per-task paired differences x − y for a numeric metric; tasks missing either arm are skipped. */
export function pairedDiffs(runs: Row[], metric: string, x: Arm, y: Arm): number[] {
  const byTask = new Map<string, Partial<Record<Arm, number>>>();
  for (const r of runs) {
    const arm = r.arm as Arm;
    const v = Number(r[metric]);
    if (!ARMS.includes(arm) || r[metric] === "" || r[metric] === undefined || Number.isNaN(v)) continue;
    const t = byTask.get(r.task_id!) ?? {};
    t[arm] = v;
    byTask.set(r.task_id!, t);
  }
  const out: number[] = [];
  for (const t of byTask.values()) if (t[x] !== undefined && t[y] !== undefined) out.push(t[x]! - t[y]!);
  return out;
}

export type Gate = "GO" | "EXPAND" | "STOP-PRODUCT" | "STOP-VERIFIER" | "INVALID" | "PENDING";

/**
 * Gate G1 (PROTOCOL.md §9). Checked in this order; the first match wins:
 * PENDING → INVALID → STOP-VERIFIER → GO → EXPAND → STOP-PRODUCT.
 */
export function decideGate(i: { dCB: number; ciCB: [number, number]; dBA: number; checkableShare: number; nPairs: number; nConstraints: number }): Gate {
  if (i.nPairs === 0 || i.nConstraints === 0 || [i.dCB, i.dBA, i.checkableShare].some(Number.isNaN)) return "PENDING";
  if (i.dBA >= 0) return "INVALID";
  if (i.checkableShare < 0.3) return "STOP-VERIFIER";
  if (i.ciCB[1] < 0) return "GO";
  if (i.dCB <= -0.15) return "EXPAND";
  return "STOP-PRODUCT";
}

/** Seeded random arm order for each task (Fisher–Yates). */
export function runOrder(taskIds: string[], seed: number): { task_id: string; order: Arm[] }[] {
  const rnd = mulberry32(seed);
  return taskIds.map((task_id) => {
    const order = [...ARMS];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    return { task_id, order };
  });
}

const fmt = (x: number, d = 2) => (Number.isNaN(x) ? "n/a" : x.toFixed(d));
const pct = (x: number) => (Number.isNaN(x) ? "n/a" : `${(x * 100).toFixed(0)}%`);

export function analyze(dir: string): string {
  const runs = readTable(dir, "runs.csv");
  const cons = readTable(dir, "constraints.csv");
  const out: string[] = ["# P0 study results", "", `Data: \`${dir}\` · ${runs.length} sessions · ${cons.length} census constraints`, ""];

  out.push("## Arm summaries", "", "| Arm | Sessions | Any-violation rate | Solved rate | Mean turns-to-fix |", "|---|---|---|---|---|");
  for (const arm of ARMS) {
    const rs = runs.filter((r) => r.arm === arm);
    const col = (m: string) => rs.map((r) => Number(r[m])).filter((v) => !Number.isNaN(v) && v !== undefined);
    out.push(`| ${arm} | ${rs.length} | ${pct(rs.length ? mean(col("any_violation")) : NaN)} | ${pct(rs.length ? mean(col("solved")) : NaN)} | ${fmt(rs.length ? mean(col("turns_to_fix")) : NaN)} |`);
  }

  out.push("", "## Paired differences (per task; 90% bootstrap interval, 10,000 resamples, seed 12345)", "", "| Comparison | Metric | Tasks | Mean diff | 90% interval |", "|---|---|---|---|---|");
  const results: Record<string, { d: number; ci: [number, number]; n: number }> = {};
  for (const [x, y] of [["C", "B"], ["B", "A"], ["C", "A"]] as [Arm, Arm][]) {
    for (const m of ["any_violation", "violations", "turns_to_fix", "solved"]) {
      const diffs = pairedDiffs(runs, m, x, y);
      const d = diffs.length ? mean(diffs) : NaN;
      const ci = bootstrapMeanCI(diffs);
      results[`${x}-${y}:${m}`] = { d, ci, n: diffs.length };
      out.push(`| ${x} − ${y} | ${m} | ${diffs.length} | ${fmt(d)} | [${fmt(ci[0])}, ${fmt(ci[1])}] |`);
    }
  }
  out.push("", "Negative differences in `any_violation`, `violations` and `turns_to_fix` favour the first arm; positive differences in `solved` favour it.");

  const labelled = cons.filter((c) => c.label_final);
  const checkable = labelled.filter((c) => c.label_final === "auto" || c.label_final === "semi").length;
  const share = labelled.length ? checkable / labelled.length : NaN;
  const [wl, wh] = wilson(checkable, labelled.length);
  const auto = labelled.filter((c) => c.label_final === "auto").length;
  const dual = cons.filter((c) => c.label_a && c.label_b);
  const kappa = cohensKappa(dual.map((c) => c.label_a!), dual.map((c) => c.label_b!));
  out.push("", "## Constraint census", "",
    `- Labelled constraints: ${labelled.length} (auto ${auto}, semi ${checkable - auto}, no ${labelled.length - checkable})`,
    `- Checkable share (auto + semi): ${pct(share)} (95% Wilson interval ${pct(wl)} to ${pct(wh)})`,
    `- Inter-rater agreement (Cohen's kappa, ${dual.length} items): ${fmt(kappa)}`);

  const cb = results["C-B:any_violation"]!;
  const gate = decideGate({ dCB: cb.d, ciCB: cb.ci, dBA: results["B-A:any_violation"]!.d, checkableShare: share, nPairs: cb.n, nConstraints: labelled.length });
  out.push("", `## Gate G1: **${gate}**`, "");
  const why: Record<Gate, string> = {
    PENDING: "Not enough data yet (need paired C/B/A sessions and a labelled census).",
    INVALID: "Arm B was not better than arm A, so the tasks or constraints do not discriminate. Fix the task set before drawing conclusions.",
    "STOP-VERIFIER": "Less than 30% of real constraints are checkable; rethink the verifier before building it.",
    GO: "Intentry reduced violations versus a rules file, and enough constraints are checkable. Build the v3 first version.",
    EXPAND: "Promising (C − B ≤ −0.15) but unresolved. Add tasks (to about 50) and re-run C vs B.",
    "STOP-PRODUCT": "No clear advantage over a rules file. Write up the result; continue only as research or portfolio.",
  };
  out.push(why[gate]);
  if (cb.n > 0 && cb.n < 20) out.push("", `Note: only ${cb.n} paired tasks; intervals are wide. The protocol targets 24.`);
  return out.join("\n");
}

function main(argv: string[]): number {
  const [cmd, dirArg, seedArg] = argv;
  if (!dirArg || (cmd !== "analyze" && cmd !== "order")) {
    console.error("usage: analyze.ts analyze <data-dir> | analyze.ts order <data-dir> <seed>");
    return 64;
  }
  const dir = resolve(dirArg);
  if (cmd === "order") {
    const seed = Number(seedArg);
    if (!Number.isInteger(seed)) { console.error("order needs an integer seed (record it in PROTOCOL.md §5.2)"); return 64; }
    const tasks = readTable(dir, "tasks.csv").map((t) => t.task_id!).filter(Boolean);
    if (!tasks.length) { console.error(`no tasks found in ${join(dir, "tasks.csv")}`); return 1; }
    console.log("task_id,first,second,third");
    for (const { task_id, order } of runOrder(tasks, seed)) console.log([task_id, ...order].join(","));
    return 0;
  }
  console.log(analyze(dir));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
