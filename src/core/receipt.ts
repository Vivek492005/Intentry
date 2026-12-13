// Delivery-to-check receipt (#7): for the rules relevant to a change, was each one delivered to the agent,
// checked mechanically, and did it pass? Pure: the log, check results and changed files come in as data.
import type { CheckResult } from "./checks.js";
import type { ContextItem } from "./types.js";
import { isUsable } from "./types.js";
import { cosine, tfVector } from "./lexical.js";
import { anchorsOf } from "./renames.js";
import { pathMatcher } from "./checks.js";
import type { LogLike } from "./outcomes.js";

export interface ReceiptRow {
  id: string;
  text: string;
  why: string[];
  /** true / false, or undefined when there is no session log to say (e.g. in CI) */
  delivered?: boolean;
  check?: CheckResult["status"];
  checkDetails?: string[];
  gap: boolean;
}

export interface Receipt { since: string; sessions: number; logKnown: boolean; rows: ReceiptRow[] }

export function buildReceipt(o: {
  items: ContextItem[];
  results: CheckResult[];
  log: LogLike[];
  since: Date;
  changedFiles: string[];
  /** commit subjects and changed paths, to find rules that are about this change */
  query: string;
  now?: Date;
}): Receipt {
  const now = o.now ?? new Date();
  const injects = o.log.filter((e) => e.event === "inject" && Date.parse(e.at) >= o.since.getTime() && Date.parse(e.at) <= now.getTime());
  const delivered = new Set(injects.flatMap((e) => e.itemIds ?? []));
  const logKnown = o.log.length > 0;
  const live = o.items.filter((i) => (i.type === "constraint" || i.type === "decision") && isUsable(i, now));
  const byResult = new Map(o.results.map((r) => [r.id, r]));
  const why = new Map<string, string[]>();
  const add = (id: string, w: string) => why.set(id, [...(why.get(id) ?? []), w]);
  for (const i of live) {
    if (delivered.has(i.id)) add(i.id, "delivered");
    if (byResult.has(i.id)) add(i.id, "has a check");
    const anchors = anchorsOf(i).map((a) => a.value);
    if (anchors.length && o.changedFiles.some(pathMatcher(anchors))) add(i.id, "names a changed path");
  }
  if (o.query.trim()) {
    // plain similarity: selectContext lets every constraint through on importance, which is right for delivery, not here
    const q = tfVector(o.query);
    for (const i of live) if (cosine(q, tfVector(i.text)) >= 0.15) add(i.id, "matches the change");
  }
  const rows = live
    .filter((i) => why.has(i.id))
    .map((i) => {
      const r = byResult.get(i.id);
      const d = logKnown ? delivered.has(i.id) : undefined;
      return { id: i.id, text: i.text, why: why.get(i.id)!, delivered: d, ...(r ? { check: r.status, checkDetails: r.details } : {}), gap: d !== true && (!r || r.status === "skipped") };
    })
    .sort((a, b) => Number(b.gap) - Number(a.gap) || a.text.localeCompare(b.text));
  return { since: o.since.toISOString(), sessions: new Set(injects.map((e) => e.session ?? e.at)).size, logKnown, rows };
}

const mark = { pass: "pass", violation: "FAIL", warn: "warn (shadow)", error: "error", skipped: "skipped" } as const;

export function renderReceipt(r: Receipt): string {
  if (!r.rows.length) return "Intentry receipt: no stored rule looks relevant to this change.";
  const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const lines = [
    "### Intentry receipt",
    "",
    "| Rule | Delivered to the agent | Checked | Result |",
    "|---|---|---|---|",
    ...r.rows.map((x) => `| ${cell(x.text)}${x.gap ? " **(gap)**" : ""} | ${x.delivered === undefined ? "unknown" : x.delivered ? "yes" : "no"} | ${x.check && x.check !== "skipped" ? "yes" : "no"} | ${x.check ? mark[x.check] : "-"} |`),
    "",
  ];
  const n = (f: (x: ReceiptRow) => boolean) => r.rows.filter(f).length;
  lines.push(`${r.rows.length} relevant rule(s): ${n((x) => x.delivered === true)} delivered, ${n((x) => !!x.check && x.check !== "skipped")} checked, ${n((x) => x.check === "violation")} failed, ${n((x) => x.gap)} gap(s) (neither delivered nor checked).`);
  lines.push(r.logKnown ? `Delivery from ${r.sessions} agent session(s) since ${r.since.slice(0, 16).replace("T", " ")} UTC.` : "Delivery unknown: no Intentry session log here (run this where the agent worked, not in CI).");
  return lines.join("\n");
}
