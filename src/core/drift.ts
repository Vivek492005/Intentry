import { posix } from "node:path";
import { extractFacts } from "./extract.js";
import { findConflicts } from "./conflicts.js";
import { similarity } from "./lexical.js";
import type { ContextItem } from "./types.js";

/**
 * Drift between rules files (B6): AGENTS.md, CLAUDE.md, GEMINI.md, Cursor rules, Copilot and Windsurf files are
 * read by different agents, and people edit them by hand. This reports rules that contradict each other across
 * files, rules changed in one file but not the other, and rules some files lack. A report only; pure.
 */

export interface DriftLoc { file: string; text: string }
export interface DriftReport {
  /** files grouped by who reads them (all Cursor rules files are one group) */
  groups: { key: string; label: string; files: string[] }[];
  identical: { file: string; sameAs: string }[];
  /** `@file.md` imports between the files (Claude Code and Gemini CLI syntax) */
  includes: { file: string; includes: string }[];
  conflicts: { a: DriftLoc; b: DriftLoc; reason: string }[];
  /** the same rule with a different path, number or negation in another file */
  diverged: { a: DriftLoc; b: DriftLoc }[];
  /** rules present in some groups and absent from others */
  partial: { text: string; in: DriftLoc[]; missingFrom: string[] }[];
  /** files whose Intentry managed blocks no longer match each other */
  managedBlocksDiffer?: string[];
}

interface Fact { id: string; file: string; group: string; text: string; type: ContextItem["type"] }

const BLOCK = /<!--\s*intentry:start\s*-->([\s\S]*?)<!--\s*intentry:end\s*-->/;
const IMPORT = /(?:^|\s)@((?:\.{1,2}\/)?[\w./-]+\.(?:md|mdc))\b/gm;
const NEGATIONS = new Set(["not", "never", "no", "don't", "dont", "nahi", "mat", "without"]);

const groupOf = (p: string) => (/(^|\/)\.cursorrules$|(^|\/)\.cursor\/rules\//.test(p) ? "cursor" : p);
const tokens = (s: string) => new Set(s.toLowerCase().replace(/[\u2018\u2019]/g, "'").split(/\s+/)
  .map((t) => t.replace(/^[("'`]+|[)"'`.,;:!?]+$/g, "")).filter(Boolean));
const concrete = (t: string) => /[\/\\]/.test(t) || /\d/.test(t) || /\w\.\w/.test(t) || NEGATIONS.has(t);

/** Do two wordings differ in something that changes the rule (a path, a number, a negation)? */
function concreteDiff(a: string, b: string): boolean {
  const A = tokens(a), B = tokens(b);
  for (const t of A) if (!B.has(t) && concrete(t)) return true;
  for (const t of B) if (!A.has(t) && concrete(t)) return true;
  return false;
}

const asItem = (f: Fact): ContextItem => ({ id: f.id, type: f.type, text: f.text, createdAt: "1970-01-01T00:00:00.000Z", status: "active" });
const normBlock = (s: string) => s.split(/\r?\n/).map((l) => l.trim().replace(/\s+/g, " ")).filter(Boolean).join("\n");

export function detectDrift(input: { path: string; text: string }[]): DriftReport {
  // exact copies (or symlinks) are one file
  const identical: DriftReport["identical"] = [];
  const files: { path: string; text: string }[] = [];
  const byText = new Map<string, string>();
  for (const f of input) {
    const key = f.text.replace(/\r\n/g, "\n").trim();
    const same = byText.get(key);
    if (same !== undefined) identical.push({ file: f.path, sameAs: same });
    else { byText.set(key, f.path); files.push(f); }
  }
  const canonical = (p: string) => identical.find((x) => x.file === p)?.sameAs ?? p;

  const groups: DriftReport["groups"] = [];
  for (const f of files) {
    const key = groupOf(f.path);
    const g = groups.find((x) => x.key === key);
    if (g) g.files.push(f.path); else groups.push({ key, label: key === "cursor" ? "Cursor rules" : key, files: [f.path] });
  }

  const facts: Fact[] = files.flatMap((f) => extractFacts(f.text)
    .filter((x) => x.type === "constraint" || x.type === "decision")
    .map((x, i) => ({ id: `${f.path}#${i}`, file: f.path, group: groupOf(f.path), text: x.text, type: x.type })));

  // imports: CLAUDE.md with "@AGENTS.md" has AGENTS.md's rules
  const paths = new Set(input.map((f) => f.path));
  const includes: DriftReport["includes"] = [];
  for (const f of files) {
    for (const m of f.text.matchAll(IMPORT)) {
      const target = posix.normalize(posix.join(posix.dirname(f.path), m[1]!));
      if (paths.has(target) && canonical(target) !== f.path && !includes.some((x) => x.file === f.path && x.includes === canonical(target))) {
        includes.push({ file: f.path, includes: canonical(target) });
      }
    }
  }
  const reach = (file: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(file)) return seen;
    seen.add(file);
    for (const x of includes) if (x.file === file) reach(x.includes, seen);
    return seen;
  };
  const groupFacts = new Map(groups.map((g) => {
    const fs = new Set(g.files.flatMap((f) => [...reach(f)]));
    return [g.key, facts.filter((x) => fs.has(x.file))];
  }));

  // contradictions across files
  const conflicts: DriftReport["conflicts"] = [];
  const pairKey = (a: Fact, b: Fact) => (a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`);
  const conflicting = new Set<string>(), flagged = new Set<string>();
  for (let i = 0; i < facts.length; i++) {
    for (let j = i + 1; j < facts.length; j++) {
      const a = facts[i]!, b = facts[j]!;
      if (a.file === b.file) continue;
      const c = findConflicts([asItem(b)], a.text, a.type);
      if (!c.length) continue;
      conflicts.push({ a: { file: a.file, text: a.text }, b: { file: b.file, text: b.text }, reason: c[0]!.reason });
      conflicting.add(pairKey(a, b));
      flagged.add(a.id).add(b.id);
    }
  }
  const same = (a: Fact, b: Fact) => !conflicting.has(pairKey(a, b))
    && (a.text.toLowerCase() === b.text.toLowerCase() || (!concreteDiff(a.text, b.text) && similarity(a.text, b.text) >= 0.6));

  // the same rule, changed in one file: a near match that differs in a path, number or negation
  const diverged: DriftReport["diverged"] = [];
  for (let i = 0; i < facts.length; i++) {
    for (let j = i + 1; j < facts.length; j++) {
      const a = facts[i]!, b = facts[j]!;
      if (a.group === b.group || conflicting.has(pairKey(a, b)) || flagged.has(a.id) || flagged.has(b.id)) continue;
      if (!concreteDiff(a.text, b.text) || similarity(a.text, b.text) < 0.6) continue;
      // not a divergence if each side also has the other's exact rule
      if (groupFacts.get(b.group)!.some((x) => same(a, x)) || groupFacts.get(a.group)!.some((x) => same(b, x))) continue;
      diverged.push({ a: { file: a.file, text: a.text }, b: { file: b.file, text: b.text } });
      flagged.add(a.id).add(b.id);
    }
  }

  // rules some groups lack
  const clusters: Fact[][] = [];
  for (const f of facts) {
    if (flagged.has(f.id)) continue;
    const c = clusters.find((cl) => same(cl[0]!, f));
    if (c) c.push(f); else clusters.push([f]);
  }
  const partial: DriftReport["partial"] = [];
  if (groups.length > 1) {
    for (const cl of clusters) {
      const present = groups.filter((g) => cl.some((f) => f.group === g.key) || groupFacts.get(g.key)!.some((x) => cl.some((f) => same(f, x))));
      if (present.length === groups.length) continue;
      const locs: DriftLoc[] = [];
      for (const f of cl) if (!locs.some((l) => l.file === f.file)) locs.push({ file: f.file, text: f.text });
      partial.push({ text: cl[0]!.text, in: locs, missingFrom: groups.filter((g) => !present.includes(g)).map((g) => g.label) });
    }
  }

  // Intentry's own managed blocks should be identical wherever it wrote them
  const blocks = files.map((f) => ({ file: f.path, body: BLOCK.exec(f.text)?.[1] })).filter((b): b is { file: string; body: string } => b.body !== undefined);
  const distinct = new Set(blocks.map((b) => normBlock(b.body)));

  return { groups, identical, includes, conflicts, diverged, partial, ...(distinct.size > 1 ? { managedBlocksDiffer: blocks.map((b) => b.file) } : {}) };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function renderDrift(r: DriftReport, opts: { all?: boolean; max?: number } = {}): string {
  const out: string[] = [];
  for (const x of r.identical) out.push(`${x.file} is an exact copy of ${x.sameAs}.`);
  if (r.groups.length < 2) {
    out.push(`Only one rules file${r.groups[0] ? ` (${r.groups[0].files.join(", ")})` : ""}; nothing to compare.`);
    return out.join("\n");
  }
  out.push(`Compared ${r.groups.map((g) => (g.key === "cursor" ? `${g.label} (${g.files.join(", ")})` : g.label)).join(", ")}.`);
  for (const x of r.includes) out.push(`${x.file} imports ${x.includes}, so it has its rules.`);
  if (!r.conflicts.length && !r.diverged.length && !r.partial.length && !r.managedBlocksDiffer) {
    out.push("No drift: every rule appears in every file, and none contradict each other.");
    return out.join("\n");
  }
  out.push(`${plural(r.conflicts.length, "contradiction", "contradictions")}, ${plural(r.diverged.length, "rule that differs", "rules that differ")}, ${plural(r.partial.length, "rule found in only some files", "rules found in only some files")}.`);
  if (r.conflicts.length) {
    out.push("", "Contradictions (agents that read different files get opposite instructions):");
    for (const c of r.conflicts) out.push(`  ${c.a.file}: "${c.a.text}"`, `  ${c.b.file}: "${c.b.text}"`, `      -> ${c.reason}`);
  }
  if (r.diverged.length) {
    out.push("", "Differs between files (changed in one place but not the other?):");
    for (const d of r.diverged) out.push(`  ${d.a.file}: "${d.a.text}"`, `  ${d.b.file}: "${d.b.text}"`);
  }
  if (r.partial.length) {
    const max = opts.all ? r.partial.length : opts.max ?? 10;
    out.push("", "In only some files (fine when a rule is meant for one agent):");
    for (const p of r.partial.slice(0, max)) {
      const files = p.in.map((l) => l.file);
      out.push(`  "${p.text}"  ${files.length === 1 ? "only in" : "in"} ${files.join(", ")}; not in ${p.missingFrom.join(", ")}`);
    }
    if (r.partial.length > max) out.push(`  ... and ${r.partial.length - max} more (--all lists them)`);
  }
  if (r.managedBlocksDiffer) {
    out.push("", `Intentry's managed blocks differ in ${r.managedBlocksDiffer.join(", ")}: one was edited by hand or is out of date. Rewrite them from the stored rules with intentry export.`);
  }
  return out.join("\n");
}
