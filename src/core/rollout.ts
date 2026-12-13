import type { ContextItem, Rollout, RolloutHit } from "./types.js";
import { runCheck, type RepoView } from "./checks.js";

/**
 * Staged rollout of a check: backtest, then shadow, then enforce.
 *
 *  1. shadow   `check shadow <id>` (or `check add --shadow`) fixes a precision bar *before* any evidence comes in.
 *              In shadow mode verify reports the check's violations as warnings (exit code unaffected) and records
 *              each one as a hit.
 *  2. backtest `checks backtest` replays the check over past commits; every commit it would have flagged is a hit.
 *  3. label    a human marks each hit "real" (the rule really was broken) or "false" (a false alarm).
 *  4. promote  allowed only when every hit is labelled and precision = real / (real + false) >= the bar.
 *
 * Fixing the bar first is the point: choosing it after seeing the numbers would let anyone pass any check.
 * Precision only covers what the check flagged; a check that flags nothing has no measured precision, and recall
 * (violations it misses) is what `checks selftest` probes. Pure: git access goes through RepoView.
 */

export const DEFAULT_MIN_PRECISION = 0.9;

export function startShadow(item: Pick<ContextItem, "rollout">, minPrecision?: number, now = new Date()): Rollout {
  // with no bar given, a returning check keeps its earlier bar
  const bar = minPrecision ?? item.rollout?.minPrecision ?? DEFAULT_MIN_PRECISION;
  if (!(bar > 0 && bar <= 1)) throw new Error("--min-precision must be in (0, 1]");
  // once hits exist the evidence is visible, so the bar may only rise: no choosing a bar the old hits already clear
  if (item.rollout?.hits.length && bar < item.rollout.minPrecision)
    throw new Error(`the bar can only be raised once evidence exists (was ${item.rollout.minPrecision}, asked ${bar})`);
  if (item.rollout?.mode === "shadow") throw new Error(`already in shadow mode since ${item.rollout.startedAt} (bar ${item.rollout.minPrecision}); the bar cannot be changed once evidence may exist`);
  // a check returning to shadow keeps its earlier evidence, but needs a fresh promotion
  return { mode: "shadow", minPrecision: bar, startedAt: now.toISOString(), hits: item.rollout?.hits ?? [] };
}

/** Add hits, ignoring keys already recorded (a re-run backtest or a repeated verify adds nothing new). */
export function addHits(r: Rollout, hits: RolloutHit[]): { rollout: Rollout; added: number } {
  const seen = new Set(r.hits.map((h) => h.key));
  const fresh = hits.filter((h) => !seen.has(h.key) && (seen.add(h.key), true));
  return { rollout: { ...r, hits: [...r.hits, ...fresh] }, added: fresh.length };
}

/** Find one hit by its key, or by a unique prefix of it or of its commit sha. */
export function findHit(r: Rollout, keyOrPrefix: string): RolloutHit {
  const q = keyOrPrefix.trim();
  if (!q) throw new Error("give a hit key (see `intentry checks rollout`)");
  const exact = r.hits.find((h) => h.key === q);
  if (exact) return exact;
  const m = r.hits.filter((h) => h.key.startsWith(q) || h.key.slice(3).startsWith(q) || (h.ref ?? "").startsWith(q));
  if (m.length === 1) return m[0]!;
  throw new Error(m.length ? `"${q}" matches ${m.length} hits; give more of the key` : `no hit "${q}" on this check`);
}

export function labelHit(r: Rollout, keyOrPrefix: string, label: "real" | "false", now = new Date()): Rollout {
  if (label !== "real" && label !== "false") throw new Error("label must be real or false");
  const hit = findHit(r, keyOrPrefix);
  return { ...r, hits: r.hits.map((h) => (h.key === hit.key ? { ...h, label, labelledAt: now.toISOString() } : h)) };
}

export interface RolloutSummary { hits: number; real: number; falseAlarms: number; unlabelled: number; precision?: number; bySource: { backtest: number; shadow: number } }

export function rolloutSummary(r: Rollout): RolloutSummary {
  const real = r.hits.filter((h) => h.label === "real").length;
  const falseAlarms = r.hits.filter((h) => h.label === "false").length;
  return {
    hits: r.hits.length, real, falseAlarms,
    unlabelled: r.hits.filter((h) => !h.label).length,
    ...(real + falseAlarms ? { precision: real / (real + falseAlarms) } : {}),
    bySource: { backtest: r.hits.filter((h) => h.source === "backtest").length, shadow: r.hits.filter((h) => h.source === "shadow").length },
  };
}

export function promotionDecision(r: Rollout | undefined, opts: { force?: boolean } = {}): { ok: boolean; forced: boolean; reason: string } {
  if (!r || r.mode !== "shadow") return { ok: false, forced: false, reason: "this check is not in shadow mode; it already blocks" };
  const s = rolloutSummary(r);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  if (s.unlabelled) return { ok: false, forced: false, reason: `${s.unlabelled} hit(s) are not labelled yet: label each one real or false first (intentry checks rollout)` };
  if (s.precision === undefined) {
    return opts.force
      ? { ok: true, forced: true, reason: "no hits yet, so precision is unknown; promoted with --force" }
      : { ok: false, forced: false, reason: "no hits yet, so precision is unknown. Run `intentry checks backtest`, keep it in shadow longer, or promote with --force (recorded)" };
  }
  if (s.precision < r.minPrecision) {
    return { ok: false, forced: false, reason: `precision ${pct(s.precision)} (${s.real} real, ${s.falseAlarms} false) is below the bar of ${pct(r.minPrecision)} set on ${r.startedAt.slice(0, 10)}. Fix the check's settings, or keep it in shadow` };
  }
  return { ok: true, forced: false, reason: `precision ${pct(s.precision)} (${s.real} real, ${s.falseAlarms} false) clears the bar of ${pct(r.minPrecision)}` };
}

export function promote(r: Rollout, forced: boolean, now = new Date()): Rollout {
  return { ...r, mode: "enforce", promotedAt: now.toISOString(), ...(forced ? { forced: true } : {}) };
}

/** Stable key for a shadow hit: the same violation seen by several verify runs is one hit. */
export function shadowHitKey(details: string[]): string {
  let h = 0x811c9dc5; // FNV-1a, 32-bit: no crypto needed, only stability
  for (const ch of [...details].sort().join("\n")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return `sh:${h.toString(16).padStart(8, "0")}`;
}

export interface Commit { sha: string; subject: string; repo: RepoView }
export interface BacktestHit { id: string; ref: string; subject: string; details: string[] }

/**
 * Replay checks over past commits (each against its first parent). The check runs as if enforcing, whatever its
 * mode. Command checks are never run here (the RepoView has no run()), so they come back skipped.
 */
export function backtest(items: Pick<ContextItem, "id" | "text" | "check">[], commits: Commit[]): { hits: BacktestHit[]; skipped: string[]; errors: { id: string; ref: string; message: string }[] } {
  const hits: BacktestHit[] = [], errors: { id: string; ref: string; message: string }[] = [];
  const skipped = new Set<string>();
  for (const c of commits) {
    for (const it of items.filter((i) => i.check)) {
      const r = runCheck({ id: it.id, text: it.text, check: it.check }, c.repo);
      if (r.status === "violation") hits.push({ id: it.id, ref: c.sha, subject: c.subject, details: r.details });
      else if (r.status === "skipped") skipped.add(it.id);
      else if (r.status === "error") errors.push({ id: it.id, ref: c.sha, message: r.details.join("; ") });
    }
  }
  return { hits, skipped: [...skipped], errors };
}

export function backtestHitsToRollout(hits: BacktestHit[], now = new Date()): RolloutHit[] {
  return hits.map((h) => ({ key: `bt:${h.ref}`, source: "backtest", ref: h.ref, subject: h.subject, at: now.toISOString(), details: h.details }));
}

export function renderRollout(items: Pick<ContextItem, "id" | "text" | "check" | "rollout">[]): string {
  const inShadow = items.filter((i) => i.check && i.rollout?.mode === "shadow");
  if (!inShadow.length) return "No checks in shadow mode. Start one with `intentry check shadow <id>` or `intentry check add <id> ... --shadow`.";
  const lines: string[] = [];
  for (const i of inShadow) {
    const r = i.rollout!, s = rolloutSummary(r), d = promotionDecision(r);
    const prec = s.precision === undefined ? "precision unknown" : `precision ${Math.round(s.precision * 100)}%`;
    lines.push(`SHADOW  [${i.check!.kind}] ${i.text}  (${i.id})`,
      `        ${s.hits} hit(s): ${s.bySource.backtest} from backtest, ${s.bySource.shadow} from verify · ${s.real} real, ${s.falseAlarms} false, ${s.unlabelled} unlabelled · ${prec}, bar ${Math.round(r.minPrecision * 100)}%`,
      `        ${d.ok ? "ready: intentry check promote " + i.id : d.reason}`);
    for (const h of r.hits.filter((x) => !x.label)) {
      lines.push(`          ${h.key.slice(0, 13)}  ${h.subject ? `"${h.subject.slice(0, 60)}"  ` : ""}${h.details.slice(0, 2).join("; ")}`);
    }
  }
  if (inShadow.some((i) => i.rollout!.hits.some((h) => !h.label))) lines.push("", "Label each hit: intentry check label <id> <hit> real|false");
  return lines.join("\n");
}
