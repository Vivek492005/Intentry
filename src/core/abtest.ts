// Per-rule A/B test in real use (#9, opt-in) and the effect-aware rule budget (#10).
// A consenting team lets the hook withhold each eligible rule in a small random share of agent sessions, then compares
// violation rates. The analysis is fixed here, before any data: one outcome per (session, rule), worst result wins;
// two-sided Fisher exact test per rule; Holm correction across rules; no estimate until both arms reach minPerArm.
// Pure: config, log and items come in as data.
import type { ContextItem } from "./types.js";
import { isUsable } from "./types.js";
import type { LogLike } from "./outcomes.js";

export interface AbConfig {
  version: 1;
  enabled: boolean;
  /** share of sessions in which each eligible rule is withheld, in (0, 0.5] */
  share: number;
  minPerArm: number;
  startedAt: string;
  consentBy: string;
  consentAt: string;
  stoppedAt?: string;
}

export const AB_DEFAULT_SHARE = 0.1;
export const AB_MAX_SHARE = 0.5;
export const AB_MIN_PER_ARM = 20;
export const AB_ALPHA = 0.05;

export function abConfig(o: { share?: number; minPerArm?: number; by: string }, now = new Date()): AbConfig {
  const share = o.share ?? AB_DEFAULT_SHARE;
  if (!(share > 0 && share <= AB_MAX_SHARE)) throw new Error(`--share must be in (0, ${AB_MAX_SHARE}]`);
  const minPerArm = o.minPerArm ?? AB_MIN_PER_ARM;
  if (!(Number.isInteger(minPerArm) && minPerArm >= 5)) throw new Error("--min-per-arm must be an integer >= 5");
  const at = now.toISOString();
  return { version: 1, enabled: true, share, minPerArm, startedAt: at, consentBy: o.by, consentAt: at };
}

/** A rule may be withheld only if it is in force, has a check (so there is an outcome to compare) and is not critical. */
export function abEligible(i: Pick<ContextItem, "type" | "status" | "expiresAt" | "check" | "critical">, now = new Date()): boolean {
  return i.type === "constraint" && isUsable(i as ContextItem, now) && !!i.check && !i.critical;
}

/** Stable pseudo-random draw in [0, 1) per (session, rule): the same session always gets the same decision. */
export function abDraw(session: string, itemId: string): number {
  let h = 0x811c9dc5;
  for (const ch of `${session}|${itemId}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  // finalizer to spread nearby inputs; `>>> 0` after each xor, since `^` yields a signed int (negative draws would always withhold)
  h = (h ^ (h >>> 16)) >>> 0; h = Math.imul(h, 0x85ebca6b) >>> 0; h = (h ^ (h >>> 13)) >>> 0;
  return h / 2 ** 32;
}

export function abWithhold(cfg: AbConfig | undefined, session: string, item: Pick<ContextItem, "id" | "type" | "status" | "expiresAt" | "check" | "critical">, now = new Date()): boolean {
  return !!cfg?.enabled && abEligible(item, now) && abDraw(session, item.id) < cfg.share;
}

// ---------- analysis ----------

const lf = (() => { const t = [0]; for (let i = 1; i <= 20000; i++) t[i] = t[i - 1]! + Math.log(i); return (n: number) => t[n]!; })();

/** Two-sided Fisher exact test for [[a, b], [c, d]]: sum of tables at least as unlikely as the observed one. */
export function fisherExact(a: number, b: number, c: number, d: number): number {
  const r1 = a + b, r2 = c + d, c1 = a + c, n = r1 + r2;
  const p = (x: number) => Math.exp(lf(r1) + lf(r2) + lf(c1) + lf(n - c1) - lf(n) - lf(x) - lf(r1 - x) - lf(c1 - x) - lf(r2 - c1 + x));
  const obs = p(a);
  let sum = 0;
  for (let x = Math.max(0, c1 - r2); x <= Math.min(r1, c1); x++) { const px = p(x); if (px <= obs * (1 + 1e-7)) sum += px; }
  return Math.min(1, sum);
}

/** Holm step-down adjustment; returns adjusted p-values in the input order. */
export function holm(ps: number[]): number[] {
  const order = ps.map((p, i) => ({ p, i })).sort((x, y) => x.p - y.p);
  const adj = new Array<number>(ps.length);
  let run = 0;
  order.forEach(({ p, i }, k) => { run = Math.max(run, Math.min(1, (ps.length - k) * p)); adj[i] = run; });
  return adj;
}

export type AbVerdict = "insufficient data" | "helps" | "hurts" | "no detectable effect";

export interface AbRow {
  id: string;
  text: string;
  delivered: { n: number; violations: number };
  withheld: { n: number; violations: number };
  /** withheld violation rate minus delivered violation rate: positive means delivering the rule helps */
  effect?: number;
  p?: number;
  pHolm?: number;
  verdict: AbVerdict;
}

export function abResults(log: LogLike[], items: Pick<ContextItem, "id" | "text">[], cfg: Pick<AbConfig, "startedAt" | "minPerArm" | "stoppedAt">): AbRow[] {
  const from = Date.parse(cfg.startedAt), to = cfg.stoppedAt ? Date.parse(cfg.stoppedAt) : Infinity;
  // one unit per (session, rule): repeated verify runs in one session are not independent
  const unit = new Map<string, { item: string; arm: "delivered" | "withheld"; violation: boolean }>();
  for (const e of log) {
    if (e.event !== "outcome" || !e.item || !e.session) continue;
    const t = Date.parse(e.at);
    if (t < from || t > to) continue;
    const arm = e.withheldThisSession ? "withheld" : e.delivered ? "delivered" : undefined;
    if (!arm) continue; // the rule was not in play in that session
    const key = `${e.session}\u0000${e.item}`;
    const u = unit.get(key) ?? { item: e.item, arm, violation: false };
    u.violation ||= e.status === "violation";
    unit.set(key, u);
  }
  const text = new Map(items.map((i) => [i.id, i.text]));
  const rows = new Map<string, AbRow>();
  for (const u of unit.values()) {
    const r = rows.get(u.item) ?? { id: u.item, text: text.get(u.item) ?? "(removed rule)", delivered: { n: 0, violations: 0 }, withheld: { n: 0, violations: 0 }, verdict: "insufficient data" as AbVerdict };
    r[u.arm].n++;
    if (u.violation) r[u.arm].violations++;
    rows.set(u.item, r);
  }
  const all = [...rows.values()];
  const ready = all.filter((r) => r.delivered.n >= cfg.minPerArm && r.withheld.n >= cfg.minPerArm);
  for (const r of ready) {
    r.effect = r.withheld.violations / r.withheld.n - r.delivered.violations / r.delivered.n;
    r.p = fisherExact(r.delivered.violations, r.delivered.n - r.delivered.violations, r.withheld.violations, r.withheld.n - r.withheld.violations);
  }
  const adj = holm(ready.map((r) => r.p!));
  ready.forEach((r, i) => {
    r.pHolm = adj[i];
    r.verdict = r.pHolm! < AB_ALPHA ? (r.effect! > 0 ? "helps" : "hurts") : "no detectable effect";
  });
  return all.sort((a, b) => a.text.localeCompare(b.text));
}

/**
 * #10: a score adjustment for rule selection from measured effects. Rules shown to help come first; rules with enough
 * data and no detectable effect (or a harmful one) drop back and are flagged for review. No data, no adjustment.
 */
export function effectScores(rows: AbRow[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (r.verdict === "helps") m.set(r.id, 1);
    else if (r.verdict === "no detectable effect" || r.verdict === "hurts") m.set(r.id, -0.5);
  }
  return m;
}

export function renderAbReport(rows: AbRow[], cfg?: AbConfig): string {
  const lines: string[] = [];
  if (!cfg) lines.push("A/B test: never enabled. `intentry ab enable --share 0.1 --yes-withhold-rules` (human-only).");
  else lines.push(`A/B test: ${cfg.enabled ? "running" : `stopped ${cfg.stoppedAt?.slice(0, 10) ?? ""}`} since ${cfg.startedAt.slice(0, 10)}; each eligible rule withheld in ${Math.round(cfg.share * 100)}% of agent sessions (consent: ${cfg.consentBy}, ${cfg.consentAt.slice(0, 10)}).`);
  lines.push("Analysis fixed in advance: one outcome per session and rule (worst wins); two-sided Fisher exact test; Holm correction across rules;", `alpha ${AB_ALPHA}; no estimate until both arms have ${cfg?.minPerArm ?? AB_MIN_PER_ARM} sessions. Only hook delivery is randomized (MCP and briefs are not).`, "");
  if (!rows.length) lines.push("No outcomes yet from sessions where an eligible rule was delivered or withheld.");
  const pct = (x: { n: number; violations: number }) => (x.n ? `${Math.round((x.violations / x.n) * 100)}% of ${x.n}` : "-");
  for (const r of rows) {
    lines.push(`${r.id.slice(0, 8)}  ${r.text}`);
    lines.push(`    violated when delivered ${pct(r.delivered)}, when withheld ${pct(r.withheld)}  ->  ${r.verdict}${r.pHolm !== undefined ? ` (effect ${(r.effect! * 100).toFixed(0)} points, Holm p = ${r.pHolm.toFixed(3)})` : ""}`);
  }
  const review = rows.filter((r) => r.verdict === "no detectable effect" || r.verdict === "hurts");
  if (review.length) lines.push("", `Review: ${review.length} rule(s) with no measured benefit now rank lower in delivery (#10). Rewrite, enforce with a check, or retire them.`);
  return lines.join("\n");
}
