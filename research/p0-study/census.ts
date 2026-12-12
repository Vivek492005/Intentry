/**
 * Census helper: merge the two raters' independent labels into constraints.csv.
 *   node --experimental-strip-types research/p0-study/census.ts merge <data-dir>
 * Reads <data-dir>/census/rater_a.csv and rater_b.csv (columns: constraint_id,text,label,note).
 * Agreements become label_final; disagreements are listed for discussion and left blank.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv, toRows } from "./analyze.ts";

export const LABELS = ["auto", "semi", "no"] as const;

const q = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

function labelsOf(text: string, who: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of toRows(text)) {
    const id = r.constraint_id ?? "";
    const label = (r.label ?? "").toLowerCase();
    if (!id || !label) continue;
    if (!(LABELS as readonly string[]).includes(label)) throw new Error(`rater ${who}, ${id}: label must be auto|semi|no, got "${r.label}"`);
    out.set(id, label);
  }
  return out;
}

export function mergeLabels(constraintsCsv: string, raterA: string, raterB: string): { csv: string; agreed: number; disagreements: string[]; missing: string[] } {
  const [header, ...body] = parseCsv(constraintsCsv);
  if (!header) throw new Error("constraints.csv is empty");
  const col = (name: string) => { const i = header.indexOf(name); if (i < 0) throw new Error(`constraints.csv has no ${name} column`); return i; };
  const [iId, iA, iB, iF] = [col("constraint_id"), col("label_a"), col("label_b"), col("label_final")];
  const a = labelsOf(raterA, "A"), b = labelsOf(raterB, "B");
  let agreed = 0;
  const disagreements: string[] = [], missing: string[] = [];
  for (const row of body) {
    const id = row[iId] ?? "";
    if (!id || id.startsWith("EXAMPLE")) continue;
    const la = a.get(id), lb = b.get(id);
    if (la) row[iA] = la;
    if (lb) row[iB] = lb;
    if (!la || !lb) { missing.push(id); continue; }
    if (la === lb) { if (!row[iF]) row[iF] = la; agreed++; }
    else disagreements.push(`${id}: A=${la} B=${lb}`);
  }
  const csv = [header, ...body].map((r) => header.map((_, i) => q(r[i] ?? "")).join(",")).join("\n") + "\n";
  return { csv, agreed, disagreements, missing };
}

function main(argv: string[]): number {
  const [cmd, dirArg] = argv;
  if (cmd !== "merge" || !dirArg) { console.error("usage: census.ts merge <data-dir>"); return 64; }
  const dir = resolve(dirArg);
  const path = join(dir, "constraints.csv");
  const r = mergeLabels(readFileSync(path, "utf8"), readFileSync(join(dir, "census", "rater_a.csv"), "utf8"), readFileSync(join(dir, "census", "rater_b.csv"), "utf8"));
  writeFileSync(path, r.csv);
  console.log(`agreed: ${r.agreed} (label_final set)`);
  if (r.missing.length) console.log(`not labelled by both raters yet: ${r.missing.length}`);
  if (r.disagreements.length) console.log(`discuss and fill label_final by hand:\n  ${r.disagreements.join("\n  ")}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
