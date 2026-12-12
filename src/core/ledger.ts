import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { ContextItem } from "./types.js";

/**
 * Append-only event log: the source of truth for project memory.
 * One JSON object per line. Never rewritten, only appended, so every fact keeps its full history
 * (who added it, from where, every change), and old states can be replayed for evaluation.
 *
 * Why JSON lines rather than SQLite: zero native dependencies (installs cleanly on Windows),
 * node:sqlite is still experimental on Node 22, and the expected size (thousands of events) is tiny.
 */

export interface FeedbackRecord {
  suggestionId?: string;
  action: "accepted" | "edited" | "rejected" | "ignored";
  outcome?: "solved" | "not_solved" | "unknown";
  strategy?: "direct" | "diagnose" | "verify" | "plan";
  mode?: string;
  at: string;
}

export type LedgerEvent =
  | { v: 1; at: string; actor: string; op: "add" | "update"; item: ContextItem }
  | { v: 1; at: string; actor: string; op: "evict"; id: string }
  | { v: 1; at: string; actor: string; op: "feedback"; feedback: FeedbackRecord };

export interface LedgerState { items: ContextItem[]; feedback: FeedbackRecord[] }

/** `.intentry/store.json` → `.intentry/store.ledger.jsonl` */
export function ledgerPathFor(storePath: string): string {
  return join(dirname(storePath), basename(storePath).replace(/\.json$/i, "") + ".ledger.jsonl");
}

export function readLedger(path: string): { events: LedgerEvent[]; badLines: number } {
  if (!existsSync(path)) return { events: [], badLines: 0 };
  const events: LedgerEvent[] = [];
  let badLines = 0;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as LedgerEvent;
      if (e && e.v === 1 && typeof e.op === "string") events.push(e); else badLines++;
    } catch {
      badLines++; // a torn or hand-edited line must never brick the tool
    }
  }
  return { events, badLines };
}

export function replay(events: LedgerEvent[]): LedgerState {
  const items = new Map<string, ContextItem>();
  const feedback: FeedbackRecord[] = [];
  for (const e of events) {
    if (e.op === "add" || e.op === "update") { if (e.item?.id) items.set(e.item.id, e.item); }
    else if (e.op === "evict") items.delete(e.id);
    else if (e.op === "feedback") feedback.push(e.feedback);
  }
  return { items: [...items.values()], feedback };
}

export function appendEvents(path: string, events: LedgerEvent[]): void {
  if (!events.length) return;
  mkdirSync(dirname(path), { recursive: true });
  // One write call per batch; lines are small, and appends never rewrite earlier history.
  appendFileSync(path, events.map((e) => JSON.stringify(e)).join("\n") + "\n", { mode: 0o600 });
}

/** All events that touched one item, oldest first (provenance view). */
export type ItemEvent = Exclude<LedgerEvent, { op: "feedback" }>;
export function historyOf(events: LedgerEvent[], id: string): ItemEvent[] {
  return events.filter((e): e is ItemEvent => ((e.op === "add" || e.op === "update") && e.item.id === id) || (e.op === "evict" && e.id === id));
}
