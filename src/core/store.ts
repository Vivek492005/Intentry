import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { CheckSpec, ContextItem, ContextType } from "./types.js";
import { isUsable } from "./types.js";
import { redact } from "./redact.js";
import { findHidden, HiddenTextError } from "./integrity.js";
import { similarity } from "./lexical.js";
import { findConflicts, isNegated, type Conflict } from "./conflicts.js";
import { appendEvents, ledgerPathFor, readLedger, replay, type FeedbackRecord, type LedgerEvent } from "./ledger.js";

export type { FeedbackRecord } from "./ledger.js";
export interface StoreData { version: 1; items: ContextItem[]; feedback: FeedbackRecord[] }

const MAX_ITEMS = 2000;
const SUPERSEDE_SIM = 0.85;

/**
 * What this process last saw on disk, per StoreData object. Used by saveStore to tell
 * "I removed this item" (evict) apart from "another agent added this item meanwhile" (keep).
 */
const baselines = new WeakMap<StoreData, { ids: Set<string>; feedbackLen: number }>();

export function defaultStorePath(cwd: string = process.cwd()): string {
  return process.env.INTENTRY_STORE ?? join(cwd, ".intentry", "store.json");
}

/**
 * The nearest project store at or above `cwd`, like git finding `.git`. Hooks are given the agent's current
 * directory, which moves whenever the agent runs `cd`; looking only in that folder made the rules stop
 * arriving in any subfolder. The search stops at the repository root (the folder holding `.git`), so a
 * project never picks up the store of a folder it happens to sit in. Undefined when there is none.
 */
export function findStoreUp(cwd: string): string | undefined {
  let dir = resolve(cwd);
  for (;;) {
    const p = join(dir, ".intentry", "store.json");
    if (existsSync(p) || existsSync(ledgerPathFor(p))) return p;
    if (existsSync(join(dir, ".git"))) return undefined;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

export function defaultActor(env: NodeJS.ProcessEnv = process.env): string {
  return env.INTENTRY_AGENT?.trim() || "human";
}

function loadLegacy(path: string): StoreData {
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

/**
 * Load project memory. The ledger is the source of truth; `store.json` is a readable snapshot.
 * Projects created before the ledger existed are read from store.json and migrated on first save.
 */
export function loadStore(path: string): StoreData {
  const lp = ledgerPathFor(path);
  const data: StoreData = existsSync(lp) ? { version: 1, ...replay(readLedger(lp).events) } : loadLegacy(path);
  baselines.set(data, { ids: new Set(data.items.map((i) => i.id)), feedbackLen: data.feedback.length });
  return data;
}

/** Append the changes since load to the ledger, then rewrite the snapshot atomically (0600). */
export function saveStore(path: string, data: StoreData, opts: { actor?: string } = {}): void {
  const lp = ledgerPathFor(path);
  const actor = opts.actor ?? defaultActor();
  const at = new Date().toISOString();
  const disk = replay(readLedger(lp).events);
  const diskById = new Map(disk.items.map((i) => [i.id, i]));
  const base = baselines.get(data);
  const events: LedgerEvent[] = [];

  const mine = new Set<string>();
  for (const item of data.items) {
    mine.add(item.id);
    const prev = diskById.get(item.id);
    if (!prev) events.push({ v: 1, at, actor: item.actor ?? actor, op: "add", item });
    else if (JSON.stringify(prev) !== JSON.stringify(item)) events.push({ v: 1, at, actor, op: "update", item });
  }
  for (const id of diskById.keys()) {
    // Only evict what *we* loaded and then dropped; never items another writer added meanwhile.
    if (!mine.has(id) && base?.ids.has(id)) events.push({ v: 1, at, actor, op: "evict", id });
  }
  const fbStart = base ? base.feedbackLen : disk.feedback.length;
  for (const f of data.feedback.slice(fbStart)) events.push({ v: 1, at, actor, op: "feedback", feedback: f });

  appendEvents(lp, events);
  const state = replay(readLedger(lp).events);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, JSON.stringify({ version: 1, ...state, note: "Snapshot of the ledger; do not edit. Source of truth: " + lp }, null, 2), { mode: 0o600 });
  renameSync(tmp, path);
  baselines.set(data, { ids: new Set(state.items.map((i) => i.id)), feedbackLen: state.feedback.length });
}

export interface AddInput {
  type: ContextType;
  text: string;
  source?: string;
  actor?: string;
  now?: Date;
  importance?: number;
  status?: "active" | "pending";
  scope?: "project" | "task";
  expiresAt?: string;
  check?: CheckSpec;
}

export function addItem(data: StoreData, input: AddInput): ContextItem & { conflicts?: Conflict[] } {
  // refuse rather than clean: whoever adds this should learn that their source carries hidden text (A4)
  const raw = input.text.replace(/^\ufeff/, ""); // a byte-order mark at the start is file encoding, not text
  const hidden = findHidden(raw);
  if (hidden.length) throw new HiddenTextError(hidden);
  const text = redact(raw.trim()).text;
  if (!text) throw new Error("empty text");
  const now = input.now ?? new Date();
  const item: ContextItem = {
    id: `ci_${randomUUID().slice(0, 12)}`, type: input.type, text, createdAt: now.toISOString(),
    source: input.source, actor: input.actor, importance: input.importance, status: input.status ?? "active",
    ...(input.scope ? { scope: input.scope } : {}), ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}), ...(input.check ? { check: input.check } : {}),
  };
  let conflicts: Conflict[] = [];
  if ((input.type === "decision" || input.type === "constraint") && item.status === "active") {
    // supersede a near-duplicate active decision/constraint of the same type
    // Opposite polarity ("use X" vs "don't use X") is a reversal: flag it as a conflict, never auto-supersede.
    const prior = data.items.find((i) => i.type === input.type && isUsable(i, now) && similarity(i.text, text) >= SUPERSEDE_SIM && isNegated(i.text) === isNegated(text));
    if (prior) item.supersedes = prior.id;
    conflicts = findConflicts(data.items.filter((i) => i.id !== prior?.id), text, input.type, now);
    if (conflicts.length) item.conflictsWith = [...new Set(conflicts.map((c) => c.id))];
  }
  data.items.push(item);
  if (item.supersedes) data.items = data.items.map((i) => (i.id === item.supersedes ? { ...i, status: "stale" as const } : i));
  if (data.items.length > MAX_ITEMS) {
    const rank = (i: ContextItem) => (i.type === "constraint" || i.type === "decision" ? 2 : i.status === "stale" ? 0 : 1);
    data.items = [...data.items].sort((a, b) => rank(b) - rank(a) || b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_ITEMS);
  }
  return conflicts.length ? { ...item, conflicts } : item;
}

/** Apply a change to one item by id (status, check, outcome, ...). Returns the updated item. */
export function updateItem(data: StoreData, id: string, patch: Partial<ContextItem>): ContextItem {
  const idx = data.items.findIndex((i) => i.id === id || i.id.startsWith(id));
  if (idx < 0) throw new Error(`no item with id ${id}`);
  const matches = data.items.filter((i) => i.id.startsWith(id));
  if (matches.length > 1 && data.items[idx]!.id !== id) throw new Error(`id prefix ${id} is ambiguous`);
  const next = { ...data.items[idx]!, ...patch };
  data.items[idx] = next;
  return next;
}

export function addFeedback(data: StoreData, f: Omit<FeedbackRecord, "at"> & { at?: string }): void {
  data.feedback.push({ ...f, at: f.at ?? new Date().toISOString() });
  if (data.feedback.length > 5000) data.feedback = data.feedback.slice(-5000);
}
