// Import of rules other reviewers learned (#6): CodeRabbit's learnings export, Bugbot learned rules copied
// to a file, or any CSV/JSON/Markdown list. Everything comes in as *pending*: a human accepts it, and a
// check attached to it goes through the measured rollout (backtest -> shadow -> promote) the vendors skip.
import { classifyFact, type FactKind } from "./patterns.js";
import { redact } from "./redact.js";
import type { Fact } from "./extract.js";

const TEXT_COL = /^(learnings?|text|content|rules?|description|instructions?|body|memory)$/i;
const PATH_COL = /^(path|paths|file|file_?path|files?|glob|scope_?path|applies_?to)$/i;
const MANAGED = /<!--\s*intentry:start\s*-->[\s\S]*?<!--\s*intentry:end\s*-->/g;

/** RFC 4180 CSV: quoted fields, doubled quotes, line breaks inside quotes. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

/** "File Path", "file-path" and "file_path" are the same column. */
const key = (h: string) => h.trim().replace(/[\s-]+/g, "_");

function clean(text: string, path?: string): string | undefined {
  let t = redact(text).text.replace(/\s+/g, " ").trim().replace(/^[-*•]\s+/, "");
  if (t.length < 8) return undefined;
  if (t.length > 500) t = t.slice(0, 497) + "...";
  const p = path?.trim();
  return p && !t.includes(p) ? `In ${p}: ${t}` : t;
}

const kind = (t: string): FactKind => classifyFact(t) ?? "constraint";

function fromRecords(records: { text?: unknown; path?: unknown }[]): Fact[] {
  const out: Fact[] = [];
  for (const r of records) {
    const t = typeof r.text === "string" ? clean(r.text, typeof r.path === "string" ? r.path : undefined) : undefined;
    if (t) out.push({ type: kind(t), text: t });
  }
  return out;
}

/** Candidate rules from a learnings file, by its extension. Throws with the headers it saw when a CSV has no text column. */
export function parseLearnings(fileName: string, text: string): Fact[] {
  const ext = fileName.toLowerCase().split(".").pop();
  if (ext === "csv") {
    const [head, ...rows] = parseCsvRows(text);
    if (!head) return [];
    const ti = head.findIndex((h) => TEXT_COL.test(key(h)));
    if (ti < 0) throw new Error(`no learning text column in ${fileName}; headers are: ${head.join(", ")} (expected one of learning, text, content, rule, description)`);
    const pi = head.findIndex((h) => PATH_COL.test(key(h)));
    return fromRecords(rows.map((r) => ({ text: r[ti], path: pi >= 0 ? r[pi] : undefined })));
  }
  if (ext === "json") {
    const j = JSON.parse(text);
    const list: unknown[] = Array.isArray(j) ? j : Array.isArray(j?.learnings) ? j.learnings : Array.isArray(j?.rules) ? j.rules : Array.isArray(j?.data) ? j.data : [];
    return fromRecords(list.map((x) => {
      if (typeof x === "string") return { text: x };
      const o = (x ?? {}) as Record<string, unknown>;
      const tk = Object.keys(o).find((k) => TEXT_COL.test(key(k))), pk = Object.keys(o).find((k) => PATH_COL.test(key(k)));
      const p = pk ? o[pk] : undefined;
      return { text: tk ? o[tk] : undefined, path: Array.isArray(p) ? p.join(", ") : p };
    }));
  }
  // Markdown or plain text (e.g. Bugbot learned rules pasted into a file): one rule per list item
  const items = text.replace(MANAGED, "").split("\n").filter((l) => /^\s*([-*•]|\d+[.)])\s+\S/.test(l)).map((l) => l.replace(/^\s*([-*•]|\d+[.)])\s+/, ""));
  return fromRecords(items.map((t) => ({ text: t })));
}
