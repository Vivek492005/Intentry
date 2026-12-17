// `intentry scan` (A4) and `intentry lint` (B7): what the CLI and doctor show about rule text.
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  findHidden, stripHidden, hiddenRuns, suspiciousPhrases, lintWording, WORDING_SOURCES, INSTRUCTION_PATHS, TEAM_FILE,
  pathMatcher, isVendored, type ContextItem, type HiddenChar, type PhraseHit, type WordingNote, type WordingSource,
} from "./core/index.js";
import { trackedFiles } from "./verify.js";
import { findRulesFiles, rel } from "./sources.js";

export interface ScanTarget {
  kind: "file" | "rule";
  /** a repo-relative path, or a rule id */
  where: string;
  hidden: HiddenChar[];
  phrases: (PhraseHit & { line: number })[];
}

/** Files agents read as instructions in this project: tracked ones in scope, plus the usual rules files even if untracked. */
export function instructionFiles(root: string): string[] {
  const inScope = pathMatcher(INSTRUCTION_PATHS);
  const tracked = trackedFiles(root).filter((p) => inScope(p) && !isVendored(p)).map((p) => join(root, p));
  const all = new Set([...tracked, ...findRulesFiles(root), join(root, TEAM_FILE)]);
  return [...all].filter((p) => { try { return statSync(p).isFile(); } catch { return false; } });
}

const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;

function readable(path: string): string | undefined {
  try {
    if (statSync(path).size > 2_000_000) return undefined;
    const t = readFileSync(path, "utf8");
    return t.includes("\0") ? undefined : t;
  } catch { return undefined; }
}

/** Findings for files (absolute paths) and stored rules; only targets with something to report. */
export function scanTargets(root: string, files: string[], items: ContextItem[]): ScanTarget[] {
  const out: ScanTarget[] = [];
  for (const f of files) {
    const text = readable(f);
    if (text === undefined) continue;
    const hidden = findHidden(text, { bomOk: true });
    const phrases = suspiciousPhrases(text).map((p) => ({ ...p, line: lineAt(text, p.index) }));
    if (hidden.length || phrases.length) out.push({ kind: "file", where: rel(root, f), hidden, phrases });
  }
  for (const i of items) {
    const hidden = findHidden(i.text);
    const phrases = suspiciousPhrases(i.text).map((p) => ({ ...p, line: 1 }));
    if (hidden.length || phrases.length) out.push({ kind: "rule", where: i.id, hidden, phrases });
  }
  return out;
}

/** Remove hidden characters from a file, keeping a leading byte-order mark. Returns how many were removed. */
export function fixFile(path: string): number {
  const text = readFileSync(path, "utf8");
  const n = findHidden(text, { bomOk: true }).length;
  if (n) writeFileSync(path, stripHidden(text, { bomOk: true }));
  return n;
}

export function renderScan(targets: ScanTarget[], ctx: { files: number; rules: number; reveal?: boolean; fixed?: boolean }): string {
  if (!targets.length) return `No hidden Unicode and no injection-style phrases in ${ctx.files} instruction file(s) and ${ctx.rules} stored rule(s).`;
  const lines: string[] = [];
  let hiddenTotal = 0, tagsHidden = false;
  for (const t of targets) {
    lines.push(t.kind === "file" ? t.where : `stored rule ${t.where}`);
    for (const r of hiddenRuns(t.hidden)) {
      const pos = t.kind === "file" ? `${r.line}:${r.col}` : `col ${r.col}`;
      const shown = ctx.reveal && r.decoded && r.decoded.trim().length >= 3 ? ` (hidden text: ${JSON.stringify(r.decoded.length > 120 ? r.decoded.slice(0, 117) + "..." : r.decoded)})` : "";
      if (r.decoded && !ctx.reveal && !ctx.fixed) tagsHidden = true;
      lines.push(`  ${ctx.fixed ? "removed" : "hidden "} ${pos.padEnd(8)} ${r.label}${shown}`);
    }
    hiddenTotal += t.hidden.length;
    for (const p of t.phrases) lines.push(`  phrase  ${(t.kind === "file" ? `line ${p.line}` : "").padEnd(8)} ${p.what}: ${JSON.stringify(p.match.length > 80 ? p.match.slice(0, 77) + "..." : p.match)}`);
  }
  const phraseTotal = targets.reduce((n, t) => n + t.phrases.length, 0);
  lines.push("");
  if (hiddenTotal) lines.push(ctx.fixed
    ? `Removed ${hiddenTotal} hidden character(s). Review the change (git diff) before committing it.`
    : `${hiddenTotal} hidden character(s). Remove them with: intentry scan --fix (rewrites the files; stored rules get an update in the ledger).`);
  if (tagsHidden) lines.push("Text hidden in tag characters is not shown. Add --reveal to decode it in your own terminal (decoded, it is a readable instruction).");
  if (phraseTotal) lines.push(`${phraseTotal} phrase warning(s): a heuristic, so read the text and decide. Nothing is changed for them.`);
  return lines.join("\n");
}

// ---------- lint (B7) ----------

export interface LintRow { item: Pick<ContextItem, "id" | "text" | "type" | "status">; notes: WordingNote[] }

export function lintItems(items: ContextItem[]): LintRow[] {
  return items.map((item) => ({ item, notes: lintWording(item.text) })).filter((r) => r.notes.length);
}

export function renderLint(rows: LintRow[], total: number): string {
  if (!rows.length) return `No wording advice for ${total} rule(s).`;
  const order = Object.keys(WORDING_SOURCES) as WordingSource[];
  const used = order.filter((s) => rows.some((r) => r.notes.some((n) => n.source === s)));
  const ref = (s: WordingSource) => `[${used.indexOf(s) + 1}]`;
  const lines = [`${rows.length} of ${total} rule(s) have wording advice. Advice only: nothing was changed.`, ""];
  for (const r of rows) {
    lines.push(`${r.item.id}  ${r.item.text.length > 100 ? r.item.text.slice(0, 97) + "..." : r.item.text}${r.item.status === "pending" ? "  (pending)" : ""}`);
    for (const n of r.notes) lines.push(`  - ${n.code}: ${n.what}. ${n.tip} ${ref(n.source)}`);
    lines.push("");
  }
  for (const s of used) lines.push(`${ref(s)} ${WORDING_SOURCES[s].cite}. ${WORDING_SOURCES[s].url}`);
  return lines.join("\n");
}

/** One line per note, for `intentry remember`. */
export const wordingHints = (text: string) => lintWording(text).map((n) => `wording: ${n.what}. More: intentry lint`);

