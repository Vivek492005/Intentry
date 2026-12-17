// Team rules (#12): a committed intentry.rules.jsonl carries shared, accepted rules between local ledgers.
// Design and limits: docs/TEAM-RULES.md. Pure logic; the CLI reads and writes the files.
import { isUsable, type CheckSpec, type ContextItem } from "./types.js";
import { redact } from "./redact.js";
import { describeHidden, findHidden, suspiciousPhrases } from "./integrity.js";
import { similarity } from "./lexical.js";

export const TEAM_FILE = "intentry.rules.jsonl";
/** Git keeps both sides' new lines in this file instead of a conflict; JSON Lines stays valid after such a merge. */
export const TEAM_GITATTRIBUTES = `${TEAM_FILE} merge=union`;
const HEADER = JSON.stringify({ intentry: "team-rules", version: 1 });
const SIMILAR = 0.85; // same bar the ledger uses to supersede a near-duplicate

export interface TeamRule { key: string; type: "constraint" | "decision"; text: string; check?: CheckSpec; addedAt: string; updatedAt?: string; retired?: string }

const isRule = (r: unknown): r is TeamRule => {
  const x = r as Partial<TeamRule> | null;
  return !!x && typeof x.key === "string" && !!x.key && (x.type === "constraint" || x.type === "decision") && typeof x.text === "string" && !!x.text.trim() && typeof x.addedAt === "string";
};

const stamp = (r: TeamRule) => r.updatedAt ?? r.addedAt;

/**
 * The rules in a team file's text (JSON Lines: a header line, then one rule per line). Throws on a file that is
 * not a team file; skips malformed lines. After a union merge one key can appear twice: the newer version wins,
 * and on a tie the one that keeps a check.
 */
export function parseTeamRules(text: string): TeamRule[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const parsed = lines.map((l) => { try { return JSON.parse(l) as unknown; } catch { return undefined; } });
  if (!parsed.some((p) => (p as { intentry?: string } | undefined)?.intentry === "team-rules")) throw new Error(`not an Intentry team rules file (${TEAM_FILE})`);
  const byKey = new Map<string, TeamRule>();
  for (const r of parsed.filter(isRule)) {
    const had = byKey.get(r.key);
    if (!had || stamp(r) > stamp(had) || (stamp(r) === stamp(had) && !!r.check && !had.check)) byKey.set(r.key, r);
  }
  return [...byKey.values()];
}

/** A header line, then one rule per line sorted by key; no commas, so a union merge keeps the file valid. */
export function renderTeamFile(rules: TeamRule[]): string {
  const sorted = [...rules].sort((a, b) => a.key.localeCompare(b.key));
  const line = (r: TeamRule) => JSON.stringify({ key: r.key, type: r.type, text: r.text, ...(r.check ? { check: r.check } : {}), addedAt: r.addedAt, ...(r.updatedAt ? { updatedAt: r.updatedAt } : {}), ...(r.retired ? { retired: r.retired } : {}) });
  return [HEADER, ...sorted.map(line)].join("\n") + "\n";
}

/** The team key an item is linked to: its source for synced items, else its own id. */
export const teamKeyOf = (i: Pick<ContextItem, "id" | "source">): string => (i.source?.startsWith("team:") ? i.source.slice(5) : i.id);

/** Command checks run a shell command, so they never travel with approval. */
export function shareableCheck(c: CheckSpec | undefined): CheckSpec | undefined {
  if (!c) return undefined;
  if (c.kind === "command") { const { approvedBy: _a, ...rest } = c as CheckSpec & { approvedBy?: string }; return rest as CheckSpec; }
  return c;
}

const shareable = (i: ContextItem, now: Date) => (i.type === "constraint" || i.type === "decision") && i.scope !== "task" && isUsable(i, now);
const sameCheck = (a: CheckSpec | undefined, b: CheckSpec | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export interface ExportResult { rules: TeamRule[]; added: string[]; updated: string[]; retired: string[]; skipped: { id: string; why: string }[] }

/**
 * Merge local rules into the team file. `pick` are the ids the person chose to share (or all shareable
 * rules); rules already in the file are always kept current, including retirement.
 */
export function exportTeam(items: ContextItem[], existing: TeamRule[], pick: { ids?: string[]; all?: boolean }, now = new Date()): ExportResult {
  const byKey = new Map(existing.map((r) => [r.key, r]));
  const out: ExportResult = { rules: [], added: [], updated: [], retired: [], skipped: [] };
  const chosen = new Set(pick.ids ?? []);
  for (const i of items) {
    if (i.type !== "constraint" && i.type !== "decision") continue;
    const key = teamKeyOf(i);
    const prior = byKey.get(key);
    const wanted = !!prior || !!pick.all || chosen.has(i.id);
    if (!wanted) continue;
    if (prior && !shareable(i, now)) {
      // linked but no longer usable here: retired locally, so retire it for the team (a tombstone, not a deletion)
      if (i.status === "stale" && !prior.retired) { byKey.set(key, { ...prior, retired: now.toISOString(), updatedAt: now.toISOString() }); out.retired.push(key); }
      continue;
    }
    if (!shareable(i, now)) { if (chosen.has(i.id)) out.skipped.push({ id: i.id, why: i.scope === "task" ? "task-scoped" : i.status === "pending" ? "pending, accept it first" : "not active" }); continue; }
    if (prior?.retired) { out.skipped.push({ id: i.id, why: "retired in the team file; run `intentry team sync` first" }); continue; }
    const rule: TeamRule = { key, type: i.type, text: redact(i.text).text, ...(shareableCheck(i.check) ? { check: shareableCheck(i.check) } : {}), addedAt: prior?.addedAt ?? i.createdAt };
    if (!prior) out.added.push(key);
    else if (prior.text !== rule.text || !sameCheck(prior.check, rule.check)) { out.updated.push(key); rule.updatedAt = now.toISOString(); }
    else { byKey.set(key, prior); continue; } // unchanged: keep it byte for byte, so nothing moves in git
    byKey.set(key, rule);
  }
  for (const id of chosen) if (!items.some((i) => i.id === id)) out.skipped.push({ id, why: "no such rule" });
  out.rules = [...byKey.values()];
  return out;
}

export type SyncAction =
  | { op: "add"; rule: TeamRule; /** why it arrives pending instead of active */ hold?: string }
  | { op: "update"; rule: TeamRule; id: string; loosens: boolean }
  | { op: "retire"; rule: TeamRule; id: string; loosens: boolean }
  | { op: "skip"; rule: TeamRule; why: string };

/** What `team sync` would do to this ledger. Loosening actions (a check switched off, removed or changed) are marked. */
export function planSync(items: ContextItem[], rules: TeamRule[], now = new Date()): SyncAction[] {
  const out: SyncAction[] = [];
  for (const rule of rules) {
    const local = items.find((i) => teamKeyOf(i) === rule.key);
    if (rule.retired) {
      if (local && local.status !== "stale") out.push({ op: "retire", rule, id: local.id, loosens: !!local.check });
      continue;
    }
    // A4: a teammate's file can carry hidden Unicode or a planted instruction like anyone else's
    const hidden = findHidden(rule.text);
    if (hidden.length) { out.push({ op: "skip", rule, why: `text has ${describeHidden(hidden, 2)}; inspect it with \`intentry scan ${TEAM_FILE}\`` }); continue; }
    const odd = suspiciousPhrases(rule.text);
    if (!local) {
      const twin = items.find((i) => i.type === rule.type && isUsable(i, now) && similarity(i.text, rule.text) >= SIMILAR);
      out.push(twin ? { op: "skip", rule, why: `similar to your rule ${twin.id}; kept yours` } : { op: "add", rule, ...(odd.length ? { hold: odd.map((o) => o.what).join("; ") } : {}) });
      continue;
    }
    if (local.status === "stale") { out.push({ op: "skip", rule, why: `you retired ${local.id}; export to retire it for the team` }); continue; }
    const check = shareableCheck(rule.check);
    const localCheck = shareableCheck(local.check);
    if (local.text !== rule.text && odd.length) { out.push({ op: "skip", rule, why: `the new text ${odd.map((o) => o.what).join("; ")}; change it by hand if it is right` }); continue; }
    if (local.text !== rule.text || !sameCheck(localCheck, check)) {
      out.push({ op: "update", rule, id: local.id, loosens: !!local.check && !sameCheck(localCheck, check) });
    }
  }
  return out;
}

export interface TeamChange { key: string; what: string }

/** Changes to a team file that weaken a guard: a rule with a check retired or deleted, or its check removed or changed. */
export function teamLoosening(baseText: string | undefined, curText: string | undefined): TeamChange[] {
  if (baseText === undefined) return [];
  let base: TeamRule[];
  try { base = parseTeamRules(baseText); } catch { return []; }
  let cur: TeamRule[] = [];
  if (curText !== undefined) { try { cur = parseTeamRules(curText); } catch { return [{ key: "", what: `${TEAM_FILE} is no longer a valid team rules file` }]; } }
  const now = new Map(cur.map((r) => [r.key, r]));
  const out: TeamChange[] = [];
  for (const b of base) {
    if (!b.check || b.retired) continue;
    const c = now.get(b.key);
    if (!c) out.push({ key: b.key, what: `removes team rule ${b.key} and its ${b.check.kind} check` });
    else if (c.retired) out.push({ key: b.key, what: `retires team rule ${b.key} and its ${b.check.kind} check` });
    else if (!c.check) out.push({ key: b.key, what: `removes the ${b.check.kind} check from team rule ${b.key}` });
    else if (!sameCheck(b.check, c.check)) out.push({ key: b.key, what: `changes the ${b.check.kind} check of team rule ${b.key} (review that it is not weaker)` });
  }
  return out;
}
