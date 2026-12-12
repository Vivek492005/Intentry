import type { FeedbackRecord } from "./ledger.js";
import type { ContextItem, Strategy } from "./types.js";

/**
 * Learning from outcomes (#12), kept deliberately simple and transparent:
 *  1. Strategy priors: which brief style (direct / diagnose / verify) tends to work for this user,
 *     from `intentry feedback --strategy ...`. Beta(1,1)-smoothed success rate; no effect until
 *     a strategy has MIN_SAMPLES ratings, so cold start behaves exactly like before.
 *  2. Constraint emphasis: constraints that verify keeps catching get flagged louder in context.
 */

export const DEFAULT_STRATEGY_PRIOR: Record<Strategy, number> = { direct: 0.6, diagnose: 0.55, verify: 0.5, plan: 0.45 };
const MIN_SAMPLES = 3;
const STRENGTH = 0.4;

const positive = (f: FeedbackRecord) => f.outcome === "solved" || (f.outcome === undefined && (f.action === "accepted" || f.action === "edited"));
const negative = (f: FeedbackRecord) => f.outcome === "not_solved" || f.action === "rejected";

export function strategyPriors(feedback: FeedbackRecord[]): Record<Strategy, number> {
  const out = { ...DEFAULT_STRATEGY_PRIOR };
  for (const s of Object.keys(out) as Strategy[]) {
    const fs = feedback.filter((f) => f.strategy === s);
    const pos = fs.filter(positive).length, neg = fs.filter(negative).length;
    if (pos + neg < MIN_SAMPLES) continue;
    const rate = (pos + 1) / (pos + neg + 2);
    out[s] = Math.min(1, Math.max(0, DEFAULT_STRATEGY_PRIOR[s] + STRENGTH * (rate - 0.5)));
  }
  return out;
}

/** Record a verify result on a constraint (returns a patch for updateItem). */
export function verifyPatch(item: ContextItem, status: "pass" | "violation" | "error", at = new Date().toISOString()): Partial<ContextItem> {
  const v = item.verify ?? { passes: 0, violations: 0 };
  return {
    verify: {
      passes: v.passes + (status === "pass" ? 1 : 0),
      violations: v.violations + (status === "violation" ? 1 : 0),
      lastAt: at,
      lastResult: status,
    },
  };
}

/** Short warning for constraints that agents keep breaking, shown next to the rule in context. */
export function emphasis(item: ContextItem): string {
  const n = item.verify?.violations ?? 0;
  if (n >= 2) return ` (violated ${n} times before: check this carefully)`;
  if (item.verify?.lastResult === "violation") return " (violated last time)";
  return "";
}
