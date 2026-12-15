// Rule validity over time (#9): which rules applied at a moment, and which have gone quiet or lost their anchor.
// Pure: the ledger events, session-log injects and tracked files are passed in.
import type { ContextItem } from "./types.js";
import { isUsable } from "./types.js";
import { replay, type LedgerEvent } from "./ledger.js";
import { anchorsOf, anchorExists } from "./renames.js";

/** The ledger replayed up to `at` (ISO): the rules exactly as they stood then, with that moment's expiry. */
export function itemsAt(events: LedgerEvent[], at: Date): ContextItem[] {
  const t = at.getTime();
  return replay(events.filter((e) => new Date(e.at).getTime() <= t)).items.filter((i) => isUsable(i, at));
}

export interface StaleItem {
  id: string; text: string; type: ContextItem["type"];
  /** last time the hook or MCP delivered it, if ever */
  lastDelivered?: string;
  ageDays: number;
  reasons: string[];
}

/**
 * Rules worth a human look: not delivered for `days` (and older than that), or anchored to a path that no
 * tracked file matches any more. It only reports; retiring stays a human decision (`intentry retire`).
 */
export function staleItems(opts: {
  items: ContextItem[];
  injects: { at: string; itemIds?: string[] }[];
  files?: string[];
  now?: Date;
  days?: number;
}): StaleItem[] {
  const now = opts.now ?? new Date(), days = opts.days ?? 90;
  const cutoff = now.getTime() - days * 86_400_000;
  const last = new Map<string, string>();
  for (const e of opts.injects) for (const id of e.itemIds ?? []) if (!last.has(id) || last.get(id)! < e.at) last.set(id, e.at);
  const out: StaleItem[] = [];
  for (const i of opts.items) {
    if (!isUsable(i, now) || i.scope === "task" || (i.type !== "constraint" && i.type !== "decision")) continue;
    const created = new Date(i.createdAt).getTime();
    const reasons: string[] = [];
    const seen = last.get(i.id);
    if (created < cutoff && (!seen || new Date(seen).getTime() < cutoff))
      reasons.push(seen ? `not delivered in ${days} days (last ${seen.slice(0, 10)})` : `never delivered, recorded ${days}+ days ago`);
    if (opts.files) for (const a of anchorsOf(i)) if (!anchorExists(a.value, opts.files)) reasons.push(`its ${a.where} anchor ${a.value} matches no tracked file`);
    if (reasons.length) out.push({ id: i.id, text: i.text, type: i.type, lastDelivered: seen, ageDays: Math.floor((now.getTime() - created) / 86_400_000), reasons });
  }
  return out;
}
