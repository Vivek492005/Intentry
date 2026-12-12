import type { ContextItem } from "./types.js";
import { markSuperseded } from "./select.js";

export const BLOCK_START = "<!-- intentry:start -->";
export const BLOCK_END = "<!-- intentry:end -->";

export function renderManagedBlock(items: ContextItem[]): string {
  const active = markSuperseded(items).filter((i) => i.status !== "stale");
  const pick = (t: ContextItem["type"]) => active.filter((i) => i.type === t).map((i) => `- ${i.text.replace(/\n+/g, " ")}`);
  const constraints = pick("constraint"), decisions = pick("decision");
  return [
    BLOCK_START,
    "## Project context (managed by Intentry; edit via `intentry remember`, not by hand)",
    "",
    "### Hard constraints",
    constraints.length ? constraints.join("\n") : "- (none recorded)",
    "",
    "### Decisions already made",
    decisions.length ? decisions.join("\n") : "- (none recorded)",
    BLOCK_END,
  ].join("\n");
}

/** Inserts or replaces the managed block, leaving everything else byte-for-byte untouched. */
export function upsertManagedBlock(existing: string, block: string): string {
  const s = existing.indexOf(BLOCK_START);
  const e = existing.indexOf(BLOCK_END);
  if (s >= 0 && e > s) return existing.slice(0, s) + block + existing.slice(e + BLOCK_END.length);
  const sep = existing.length === 0 ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
  return existing + sep + block + "\n";
}
