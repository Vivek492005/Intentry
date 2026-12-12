import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import type { ContextItem, ContextType } from "./types.js";
import { redact } from "./redact.js";
import { similarity } from "./lexical.js";

export interface FeedbackRecord {
  suggestionId?: string;
  action: "accepted" | "edited" | "rejected" | "ignored";
  outcome?: "solved" | "not_solved" | "unknown";
  at: string;
}
export interface StoreData { version: 1; items: ContextItem[]; feedback: FeedbackRecord[] }

const MAX_ITEMS = 2000;
const SUPERSEDE_SIM = 0.85;

export function defaultStorePath(cwd: string = process.cwd()): string {
  return process.env.INTENTRY_STORE ?? join(cwd, ".intentry", "store.json");
}

export function loadStore(path: string): StoreData {
  if (!existsSync(path)) return { version: 1, items: [], feedback: [] };
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as StoreData;
    if (parsed?.version !== 1 || !Array.isArray(parsed.items)) throw new Error("bad shape");
    return { version: 1, items: parsed.items, feedback: Array.isArray(parsed.feedback) ? parsed.feedback : [] };
  } catch {
    // Corrupt store must never brick the tool: keep a backup and start fresh.
    try { renameSync(path, `${path}.corrupt-${Date.now()}`); } catch { /* ignore */ }
    return { version: 1, items: [], feedback: [] };
  }
}

/** Atomic write (tmp + rename) so a crash mid-write cannot corrupt the store. */
export function saveStore(path: string, data: StoreData): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(tmp, path);
}

export function addItem(data: StoreData, input: { type: ContextType; text: string; source?: string; now?: Date; importance?: number }): ContextItem {
  const text = redact(input.text.trim()).text;
  if (!text) throw new Error("empty text");
  const now = input.now ?? new Date();
  const item: ContextItem = { id: `ci_${randomUUID().slice(0, 12)}`, type: input.type, text, createdAt: now.toISOString(), source: input.source, importance: input.importance, status: "active" };
  // supersede a near-duplicate active decision/constraint of the same type
  if (input.type === "decision" || input.type === "constraint") {
    const prior = data.items.find((i) => i.type === input.type && i.status !== "stale" && similarity(i.text, text) >= SUPERSEDE_SIM);
    if (prior) item.supersedes = prior.id;
  }
  data.items.push(item);
  if (item.supersedes) data.items = data.items.map((i) => (i.id === item.supersedes ? { ...i, status: "stale" as const } : i));
  if (data.items.length > MAX_ITEMS) {
    const rank = (i: ContextItem) => (i.type === "constraint" || i.type === "decision" ? 2 : i.status === "stale" ? 0 : 1);
    data.items = [...data.items].sort((a, b) => rank(b) - rank(a) || b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_ITEMS);
  }
  return item;
}

export function addFeedback(data: StoreData, f: Omit<FeedbackRecord, "at"> & { at?: string }): void {
  data.feedback.push({ ...f, at: f.at ?? new Date().toISOString() });
  if (data.feedback.length > 5000) data.feedback = data.feedback.slice(-5000);
}
