import { createHash } from "node:crypto";
import { extractFacts } from "./extract.js";
import { suggestCheck, type CheckSuggestion } from "./checks.js";
import { similarity } from "./lexical.js";
import type { CheckSpec } from "./types.js";

/**
 * Rules audit (A5): which statements in the user's own rules files (AGENTS.md, CLAUDE.md, .cursor/rules, ...)
 * a deterministic check can verify, and which stay advisory text. Pure: callers read the files.
 *
 * Nothing here changes what agents receive. Proposals are check entries in shadow mode (warn, never block);
 * command checks are never proposed for writing, because only a human may approve a command (AGENTS.md).
 */

export type AuditStatus = "checkable" | "needs-approval" | "already-checked" | "advisory";

export interface AuditRule {
  file: string;
  text: string;
  status: AuditStatus;
  /** the check that fits, when one does */
  check?: CheckSuggestion["spec"];
  reason?: string;
  /** id of the proposed checks-file entry (checkable rules) */
  proposedId?: string;
  /** id of the existing check that already covers it */
  coveredBy?: string;
  /** other files that repeat the same rule */
  alsoIn?: string[];
}

export interface AuditProposal { id: string; text: string; check: CheckSpec; rollout: { mode: "shadow" } }

export interface AuditReport {
  files: string[];
  rules: AuditRule[];
  proposals: AuditProposal[];
  counts: { total: number } & Record<AuditStatus, number>;
}

export interface ExistingCheck { id: string; text?: string; check: CheckSpec }

/** Does an existing check already verify what the suggestion would? Partial coverage does not count. */
function covers(have: CheckSpec, want: CheckSuggestion["spec"]): boolean {
  if (have.kind !== want.kind) return false;
  switch (want.kind) {
    case "protected-paths": {
      const paths = new Set((have as { paths: string[] }).paths);
      return want.paths.every((p) => paths.has(p));
    }
    case "public-api":
    case "hidden-unicode":
      // a check limited to some paths covers only part of what an unscoped rule asks for
      return !(have as { paths?: string[] }).paths?.length || !!(want as { paths?: string[] }).paths?.length;
    case "command":
      return (have as { run: string }).run === want.run;
    case "no-loosening":
      // a check that leaves suppressions out covers only part of the rule
      return !(have as { ignore?: string[] }).ignore?.length;
    default:
      return true;
  }
}

/** A stable id per distinct check, so writing twice changes nothing and two rules asking for one check share it. */
function proposalId(spec: CheckSpec): string {
  if (spec.kind === "protected-paths") {
    const key = [...spec.paths].sort().join("\n");
    return `audit-protected-paths-${createHash("sha256").update(key).digest("hex").slice(0, 8)}`;
  }
  return `audit-${spec.kind}`;
}

export function auditRules(files: { path: string; text: string }[], opts: { existing?: ExistingCheck[]; testCommand?: string } = {}): AuditReport {
  const existing = opts.existing ?? [];
  const rules: AuditRule[] = [];
  const proposals = new Map<string, AuditProposal>();

  for (const f of files) {
    for (const fact of extractFacts(f.text)) {
      if (fact.type !== "constraint") continue;
      // the same rule in CLAUDE.md and AGENTS.md is one rule
      const dup = rules.find((r) => r.text.toLowerCase() === fact.text.toLowerCase() || similarity(r.text, fact.text) >= 0.9);
      if (dup) {
        if (dup.file !== f.path && !dup.alsoIn?.includes(f.path)) (dup.alsoIn ??= []).push(f.path);
        continue;
      }
      const rule: AuditRule = { file: f.path, text: fact.text, status: "advisory" };
      rules.push(rule);
      const sug = suggestCheck(fact.text, { testCommand: opts.testCommand });
      if (!sug) continue;
      rule.check = sug.spec;
      rule.reason = sug.reason;
      const by = existing.find((e) => covers(e.check, sug.spec));
      if (by) { rule.status = "already-checked"; rule.coveredBy = by.id; continue; }
      if (sug.needsApproval || sug.spec.kind === "command") { rule.status = "needs-approval"; continue; }
      const spec = sug.spec as CheckSpec;
      const id = proposalId(spec);
      rule.status = "checkable";
      rule.proposedId = id;
      if (!proposals.has(id)) proposals.set(id, { id, text: fact.text, check: spec, rollout: { mode: "shadow" } });
    }
  }

  const n = (s: AuditStatus) => rules.filter((r) => r.status === s).length;
  return {
    files: files.map((f) => f.path),
    rules,
    proposals: [...proposals.values()],
    counts: { total: rules.length, checkable: n("checkable"), "needs-approval": n("needs-approval"), "already-checked": n("already-checked"), advisory: n("advisory") },
  };
}

// the reason already names paths and commands, so the label is the kind alone
const checkLabel = (c: CheckSuggestion["spec"]) => c.kind;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The audit as text for the terminal. `all` lists every advisory rule instead of the first few. */
export function renderAudit(r: AuditReport, opts: { all?: boolean; maxAdvisory?: number; /** show the --write hint (default true) */ hint?: boolean } = {}): string {
  const c = r.counts;
  if (!c.total) return r.files.length ? `No rules found in ${r.files.join(", ")} (looked for must/never statements and rules lists).` : "No rules found.";
  const can = c.checkable + c["needs-approval"] + c["already-checked"];
  const parts = [
    c.checkable && `${c.checkable} new`,
    c["already-checked"] && `${c["already-checked"]} already checked`,
    c["needs-approval"] && `${c["needs-approval"]} ${c["needs-approval"] === 1 ? "needs" : "need"} your approval because ${c["needs-approval"] === 1 ? "it runs" : "they run"} a command`,
  ].filter(Boolean);
  const out = [
    `${plural(c.total, "rule")} found in ${r.files.join(", ")}. ${can} can be checked by Intentry${parts.length ? ` (${parts.join(", ")})` : ""}.`,
    c.advisory ? `${c.advisory} ${c.advisory === 1 ? "is" : "are"} advisory: agents read ${c.advisory === 1 ? "it" : "them"}, but nothing verifies ${c.advisory === 1 ? "it" : "them"}.` : "Every rule found can be checked.",
  ];
  const where = (x: AuditRule) => `${x.file}${x.alsoIn?.length ? `, also in ${x.alsoIn.join(", ")}` : ""}`;
  const section = (title: string, rows: AuditRule[], line: (x: AuditRule) => string) => {
    if (!rows.length) return;
    out.push("", title);
    for (const x of rows) out.push(`  "${x.text}"  (${where(x)})`, `      ${line(x)}`);
  };
  const of = (s: AuditStatus) => r.rules.filter((x) => x.status === s);
  section("Can be checked:", of("checkable"), (x) => `-> ${checkLabel(x.check!)}: ${x.reason}`);
  section("Already checked:", of("already-checked"), (x) => `-> covered by ${x.coveredBy} (${checkLabel(x.check!)})`);
  section("Needs your approval (runs a command):", of("needs-approval"), (x) =>
    `-> after \`intentry import\`, a human can add it: intentry check add <id> --kind command --run "${(x.check as { run: string }).run}"`);
  const adv = of("advisory");
  if (adv.length) {
    const max = opts.all ? adv.length : opts.maxAdvisory ?? 6;
    out.push("", "Advisory (text only):");
    for (const x of adv.slice(0, max)) out.push(`  "${x.text}"  (${where(x)})`);
    if (adv.length > max) out.push(`  ... and ${adv.length - max} more (--all lists them)`);
  }
  if (r.proposals.length && opts.hint !== false) {
    out.push("", `Next: add ${plural(r.proposals.length, "check")} to intentry.checks.json in shadow mode (they warn, never block): intentry audit-rules --write`);
  }
  return out.join("\n");
}
