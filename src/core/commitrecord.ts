import { createHash } from "node:crypto";
import type { CheckItem, CheckResult, CheckStatus } from "./checks.js";
import { waiverState } from "./waivers.js";
import { redact } from "./redact.js";

/**
 * Commit record (B2): which rules a commit was held to and the verdict, as a durable record that travels
 * with the code (a git note under refs/notes/intentry). It keys on the commit SHA, so other provenance
 * records can point to it. Pure: git and files are handled by the caller.
 */

export const RECORD_SCHEMA = "intentry.commit-record/v1";

/** How the results were obtained: the pre-commit hook saw exactly this tree; a later replay; or no check ran. */
export type RecordGate = "pre-commit" | "replay" | "none";
export type RecordVerdict = "pass" | "violation" | "error" | "no-checks" | "unverified";

export interface RecordCheck { id: string; text: string; kind: string; status: CheckStatus; shadow?: boolean; details?: string[] }
export interface RecordWaiver { check: string; id: string; by: string; reason: string; until: string; paths?: string[] }

export interface CommitRecord {
  schema: typeof RECORD_SCHEMA;
  /** full SHA; empty while the commit does not exist yet (the pre-commit hook writes it with the tree) */
  commit: string;
  /** the tree the checks saw */
  tree?: string;
  gate: RecordGate;
  verdict: RecordVerdict;
  /** when the checks ran */
  at: string;
  tool: { name: "intentry"; version: string };
  /** the checks the commit was held to: a hash of their ids, texts and settings (waivers listed separately) */
  ruleset: { hash: string; checks: number; source: "store" | "checks-file" | "none" };
  counts: Record<CheckStatus, number>;
  checks: RecordCheck[];
  /** waivers in force when the checks ran */
  waivers: RecordWaiver[];
  note?: string;
}

const MAX_DETAILS = 5;
const canonical = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonical).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().filter((k) => (v as any)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((v as any)[k])}`).join(",")}}`
  : JSON.stringify(v);

/** A stable hash of a rule set: the same checks in any order give the same hash. */
export function rulesetHash(items: CheckItem[]): string {
  const rows = items.map((i) => ({ id: i.id, text: i.text, check: i.check, rollout: i.rollout?.mode === "shadow" ? "shadow" : undefined }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return `sha256:${createHash("sha256").update(canonical(rows)).digest("hex").slice(0, 16)}`;
}

const clean = (s: string) => redact(s).text;

export function buildRecord(o: {
  commit?: string;
  tree?: string;
  gate: Exclude<RecordGate, "none">;
  at: Date;
  version: string;
  source: CommitRecord["ruleset"]["source"];
  items: CheckItem[];
  results: CheckResult[];
  note?: string;
  /** when to judge which waivers were in force (a replay: the commit's time); default `at` */
  asOf?: Date;
}): CommitRecord {
  const byId = new Map(o.items.map((i) => [i.id, i]));
  const counts: Record<CheckStatus, number> = { pass: 0, violation: 0, warn: 0, error: 0, skipped: 0 };
  for (const r of o.results) counts[r.status]++;
  const verdict: RecordVerdict = !o.results.length ? "no-checks" : counts.violation ? "violation" : counts.error ? "error" : "pass";
  const checks = o.results.map((r): RecordCheck => {
    const it = byId.get(r.id);
    const details = r.details.filter((d) => !d.startsWith("(shadow mode"));
    const kept = details.slice(0, MAX_DETAILS).map(clean);
    if (details.length > MAX_DETAILS) kept.push(`... and ${details.length - MAX_DETAILS} more`);
    return {
      id: r.id, text: clean(it?.text ?? r.text), kind: it?.check?.kind ?? r.kind, status: r.status,
      ...(it?.rollout?.mode === "shadow" ? { shadow: true } : {}),
      ...(kept.length ? { details: kept } : {}),
    };
  });
  const waivers: RecordWaiver[] = o.items.flatMap((i) => (i.waivers ?? [])
    .filter((w) => waiverState(w, o.asOf ?? o.at) === "active")
    .map((w) => ({ check: i.id, id: w.id, by: w.by, reason: clean(w.reason), until: w.until, ...(w.paths?.length ? { paths: w.paths } : {}) })));
  return {
    schema: RECORD_SCHEMA, commit: o.commit ?? "", ...(o.tree ? { tree: o.tree } : {}), gate: o.gate, verdict, at: o.at.toISOString(),
    tool: { name: "intentry", version: o.version },
    ruleset: { hash: rulesetHash(o.items), checks: o.items.length, source: o.source },
    counts, checks, waivers, ...(o.note ? { note: o.note } : {}),
  };
}

/** A commit no Intentry check looked at: said plainly rather than left blank. */
export function unverifiedRecord(o: { commit: string; tree?: string; at: Date; version: string; note: string }): CommitRecord {
  return {
    schema: RECORD_SCHEMA, commit: o.commit, ...(o.tree ? { tree: o.tree } : {}), gate: "none", verdict: "unverified", at: o.at.toISOString(),
    tool: { name: "intentry", version: o.version }, ruleset: { hash: "", checks: 0, source: "none" },
    counts: { pass: 0, violation: 0, warn: 0, error: 0, skipped: 0 }, checks: [], waivers: [], note: o.note,
  };
}

/** A record from a note's text, or undefined when it is not one of ours. */
export function parseRecord(text: string): CommitRecord | undefined {
  try {
    const j = JSON.parse(text);
    return j?.schema === RECORD_SCHEMA && typeof j.commit === "string" && Array.isArray(j.checks) && j.counts && j.ruleset ? j as CommitRecord : undefined;
  } catch { return undefined; }
}

const GATE_TEXT: Record<RecordGate, string> = {
  "pre-commit": "checked by the pre-commit hook",
  replay: "checks replayed later, with the rules as they stood at the commit",
  none: "no Intentry check ran",
};

/** One line: "violation  1 of 3 failed" style summary for lists. */
export function recordSummary(r: CommitRecord): string {
  const n = r.checks.length;
  switch (r.verdict) {
    case "violation": return `${r.counts.violation} of ${n} failed`;
    case "error": return `${r.counts.error} of ${n} could not run`;
    case "pass": return `${r.counts.pass} passed${r.counts.warn ? `, ${r.counts.warn} warned` : ""}`;
    case "no-checks": return "no checks";
    default: return "not checked";
  }
}

export function renderRecord(r: CommitRecord): string {
  const n = r.checks.length;
  const head = r.verdict === "violation" ? `violation: ${r.counts.violation} of ${n} checks failed`
    : r.verdict === "error" ? `error: ${r.counts.error} of ${n} checks could not run`
    : r.verdict === "pass" ? `pass: all ${n} checks passed${r.counts.warn ? ` (${r.counts.warn} shadow warnings)` : ""}`
    : r.verdict === "no-checks" ? "no checks were set up"
    : "unverified";
  const icon: Record<CheckStatus, string> = { pass: "PASS", violation: "FAIL", warn: "WARN", error: "ERR ", skipped: "SKIP" };
  const lines = [
    `Intentry record for ${r.commit.slice(0, 11) || "(uncommitted)"}`,
    `${head} (${GATE_TEXT[r.gate]})`,
    `at ${r.at} by intentry ${r.tool.version}${r.ruleset.hash ? `; rule set ${r.ruleset.hash} (${r.ruleset.checks} checks from the ${r.ruleset.source === "store" ? "rules store" : "checks file"})` : ""}`,
  ];
  if (r.note) lines.push(r.note);
  for (const c of r.checks) {
    lines.push(`${icon[c.status]}  ${c.text}  [${c.kind}${c.shadow ? ", shadow" : ""}]`);
    for (const d of c.details ?? []) lines.push(`        ${d}`);
  }
  for (const w of r.waivers) lines.push(`waiver ${w.id} on ${w.check}${w.paths ? ` (${w.paths.join(", ")})` : " (all files)"} until ${w.until.slice(0, 10)}, granted by ${w.by}: ${w.reason}`);
  return lines.join("\n");
}
