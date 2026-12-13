// Expiring, scoped waivers: a human says "this check does not apply to these paths until this date, because ...".
// Pure: no fs, no process, no clock except the `now` passed in.
import type { ContextItem, Waiver } from "./types.js";
import { pathMatcher, type RepoView } from "./checks.js";

/** No waiver may last longer than this; a longer exception is a different rule, so change the rule instead. */
export const MAX_WAIVER_DAYS = 90;
/** Verify mentions a waiver this many days before it ends, and for this many days after. */
export const WARN_BEFORE_DAYS = 7;
export const REMIND_AFTER_DAYS = 30;

const DAY = 86_400_000;

/** "2027-01-31" means the end of that day (UTC); a full ISO time is taken as is. */
export function parseUntil(s: string, now = new Date()): string {
  const t = s.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(`${t}T23:59:59.999Z`) : new Date(t);
  if (Number.isNaN(d.getTime())) throw new Error(`--until must be a date like 2027-01-31 (got "${s}")`);
  if (d.getTime() <= now.getTime()) throw new Error("--until must be in the future");
  if (d.getTime() - now.getTime() > MAX_WAIVER_DAYS * DAY) throw new Error(`a waiver can last at most ${MAX_WAIVER_DAYS} days; for a longer exception, change the rule itself`);
  return d.toISOString();
}

function hashId(s: string): string {
  let h = 0x811c9dc5;
  for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return `w${h.toString(16).padStart(8, "0").slice(0, 6)}`;
}

export function makeWaiver(
  item: Pick<ContextItem, "check" | "waivers">,
  o: { paths?: string[]; allFiles?: boolean; reason: string; until: string; by: string },
  now = new Date(),
): Waiver {
  if (!item.check) throw new Error("this rule has no check to waive");
  const reason = o.reason?.trim() ?? "";
  if (reason.length < 5) throw new Error("--reason is required: say why the exception exists (it is kept in the ledger)");
  const paths = (o.paths ?? []).map((p) => p.trim()).filter(Boolean);
  if (paths.length && o.allFiles) throw new Error("give either --paths or --all-files, not both");
  if (!paths.length && !o.allFiles) throw new Error("say what the waiver covers: --paths tools/,scripts/ or, for the whole check, --all-files");
  if (paths.length && item.check.kind === "command") throw new Error("a command check runs on the whole repo, so it can only be waived with --all-files");
  const createdAt = now.toISOString();
  const until = parseUntil(o.until, now);
  const taken = new Set((item.waivers ?? []).map((w) => w.id));
  let id = hashId(`${createdAt}|${reason}|${paths.join(",")}`);
  for (let i = 1; taken.has(id); i++) id = hashId(`${createdAt}|${reason}|${i}`);
  return { id, ...(paths.length ? { paths } : {}), reason, until, by: o.by, createdAt };
}

/** Why a waiver (e.g. hand-edited in the checks file) must be ignored, or undefined if it is well-formed. */
export function waiverProblem(w: unknown): string | undefined {
  const x = w as Partial<Waiver> | null;
  if (!x || typeof x !== "object" || typeof x.id !== "string") return "not a waiver";
  if (typeof x.reason !== "string" || !x.reason.trim()) return "no reason";
  const until = Date.parse(String(x.until)), created = Date.parse(String(x.createdAt));
  if (Number.isNaN(until) || Number.isNaN(created)) return "bad dates";
  if (until - created > MAX_WAIVER_DAYS * DAY + DAY) return `longer than ${MAX_WAIVER_DAYS} days`;
  if (x.paths !== undefined && (!Array.isArray(x.paths) || !x.paths.length || x.paths.some((p) => typeof p !== "string" || !p.trim()))) return "bad paths";
  return undefined;
}

export type WaiverState = "active" | "expired" | "revoked";

export function waiverState(w: Waiver, now = new Date()): WaiverState {
  if (w.revokedAt) return "revoked";
  return new Date(w.until).getTime() > now.getTime() ? "active" : "expired";
}

/** Revoke a waiver (it stays on record). Revoking makes a check stricter, so anyone may do it. */
export function revokeWaiver(waivers: Waiver[], id: string, now = new Date()): Waiver[] {
  const q = id.trim();
  const matches = waivers.filter((w) => w.id === q || (q.length >= 3 && w.id.startsWith(q)));
  if (!matches.length) throw new Error(`no waiver ${id}`);
  if (matches.length > 1) throw new Error(`waiver id ${id} is ambiguous`);
  if (matches[0]!.revokedAt) throw new Error(`waiver ${matches[0]!.id} is already revoked`);
  return waivers.map((w) => (w === matches[0] ? { ...w, revokedAt: now.toISOString() } : w));
}

const day = (iso: string) => iso.slice(0, 10);
const scope = (w: Waiver) => (w.paths ? w.paths.join(", ") : "the whole check");

export interface WaiverApplication {
  /** The repo with waived files hidden from the check. */
  repo: RepoView;
  /** Set when a whole-check waiver holds: the check is not run at all. */
  whole?: Waiver;
  /** Lines to add to the check's report. */
  notes: string[];
}

export function applyWaivers(item: Pick<ContextItem, "waivers">, repo: RepoView, now = new Date()): WaiverApplication {
  const notes: string[] = [];
  const all: Waiver[] = [];
  for (const w of item.waivers ?? []) {
    const p = waiverProblem(w);
    if (p) notes.push(`ignored waiver ${(w as Waiver)?.id ?? "?"}: ${p}`);
    else all.push(w);
  }
  for (const w of all) {
    const st = waiverState(w, now);
    const left = (new Date(w.until).getTime() - now.getTime()) / DAY;
    if (st === "active" && left <= WARN_BEFORE_DAYS) notes.push(`waiver ${w.id} (${scope(w)}) ends in ${Math.max(1, Math.ceil(left))} day(s), on ${day(w.until)}`);
    if (st === "expired" && -left <= REMIND_AFTER_DAYS) notes.push(`waiver ${w.id} (${scope(w)}) expired on ${day(w.until)}; the check applies there again ("${w.reason}")`);
  }
  const active = all.filter((w) => waiverState(w, now) === "active");
  const whole = active.find((w) => !w.paths);
  if (whole) return { repo, whole, notes };
  const pathWaivers = active.filter((w) => w.paths);
  if (!pathWaivers.length) return { repo, notes };
  const matchers = pathWaivers.map((w) => ({ w, covers: pathMatcher(w.paths!) }));
  const changed = repo.changedFiles();
  const hidden = new Map<Waiver, string[]>();
  const kept = changed.filter((f) => {
    const m = matchers.find((x) => x.covers(f));
    if (m) hidden.set(m.w, [...(hidden.get(m.w) ?? []), f]);
    return !m;
  });
  for (const [w, files] of hidden) notes.push(`not checked: ${files.length} file(s) under waiver ${w.id} until ${day(w.until)} ("${w.reason}")`);
  return { repo: { ...repo, changedFiles: () => kept }, notes };
}

export function renderWaivers(items: Pick<ContextItem, "id" | "text" | "check" | "waivers">[], opts: { all?: boolean; now?: Date } = {}): string {
  const now = opts.now ?? new Date();
  const lines: string[] = [];
  for (const i of items) {
    const ws = (i.waivers ?? []).filter((w) => opts.all || waiverState(w, now) === "active");
    if (!ws.length) continue;
    lines.push(`${i.id.slice(0, 8)}  [${i.check?.kind ?? "no check"}] ${i.text}`);
    for (const w of ws) lines.push(`    ${w.id}  ${waiverState(w, now).padEnd(7)}  until ${day(w.until)}  ${scope(w)}  by ${w.by}  "${w.reason}"`);
  }
  return lines.length ? lines.join("\n") : opts.all ? "No waivers on record." : "No active waivers. Grant one with `intentry check waive <id> --until YYYY-MM-DD --reason \"...\" --paths ...`.";
}
