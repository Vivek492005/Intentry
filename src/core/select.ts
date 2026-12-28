import type { ContextItem, ContextType } from "./types.js";
import { cosine, tfVector } from "./lexical.js";
import { estimateTokens } from "./tokens.js";

/** Half-life style decay constants (hours) per item type. */
export const TAU_HOURS: Record<ContextType, number> = {
  error: 6,
  message: 12,
  code: 48,
  artifact: 48,
  doc: 24 * 14,
  summary: 24 * 7,
  decision: 24 * 60,
  constraint: 24 * 365,
};

export const TYPE_IMPORTANCE: Record<ContextType, number> = {
  constraint: 1.0,
  decision: 0.9,
  error: 0.85,
  summary: 0.6,
  code: 0.55,
  artifact: 0.5,
  doc: 0.45,
  message: 0.3,
};

export interface SelectWeights { alpha: number; beta: number; gamma: number; delta: number; lambda: number; mu: number }
export const DEFAULT_WEIGHTS: SelectWeights = { alpha: 1.0, beta: 0.35, gamma: 0.35, delta: 0.25, lambda: 0.45, mu: 0.9 };

export interface SelectOptions {
  query: string;
  budgetTokens: number;
  now?: Date;
  weights?: Partial<SelectWeights>;
  /** items always included (if budget allows) e.g. current error, hard constraints */
  pinTypes?: ContextType[];
  /** non-pinned items below this lexical similarity are dropped unless high-importance (default 0.08) */
  minSimilarity?: number;
  /** items at/above this cosine similarity to an already-selected item are skipped as duplicates (default 0.9) */
  dedupeThreshold?: number;
  /** optional semantic similarity per item id (embed.ts); blended 50/50 with lexical similarity */
  semantic?: Map<string, number>;
  /** measured effect per item id from the A/B test (#10): +1 helps, -0.5 no benefit; added to the score with weight 0.3 */
  effect?: Map<string, number>;
}

export interface Selected { item: ContextItem; score: number; tokens: number; pinned: boolean }

function recency(item: ContextItem, now: Date): number {
  const ageH = Math.max(0, (now.getTime() - new Date(item.createdAt).getTime()) / 3_600_000);
  return Math.exp(-ageH / TAU_HOURS[item.type]);
}

/** Resolve supersede chains: an item superseded by a newer one is marked stale. */
export function markSuperseded(items: ContextItem[]): ContextItem[] {
  const superseded = new Set(items.map((i) => i.supersedes).filter((x): x is string => !!x));
  return items.map((i) => (superseded.has(i.id) ? { ...i, status: "stale" as const } : i));
}

export function selectContext(allItems: ContextItem[], opts: SelectOptions): Selected[] {
  const now = opts.now ?? new Date();
  const w = { ...DEFAULT_WEIGHTS, ...(opts.weights ?? {}) };
  const pinTypes = new Set(opts.pinTypes ?? ["constraint"]);
  // pending (unconfirmed) and expired items are never context; stale ones are kept but penalised
  const items = markSuperseded(allItems).filter((i) => i.text.trim().length > 0 && i.status !== "pending" && !(i.expiresAt && new Date(i.expiresAt).getTime() <= now.getTime()));
  const minSim = opts.minSimilarity ?? 0.08;
  const dedupe = opts.dedupeThreshold ?? 0.9;
  const qv = tfVector(opts.query);
  const vecs = new Map(items.map((i) => [i.id, tfVector(i.text)] as const));

  const simOf = (i: ContextItem): number => {
    const lex = cosine(qv, vecs.get(i.id)!);
    const sem = opts.semantic?.get(i.id);
    return sem === undefined ? lex : 0.5 * lex + 0.5 * sem;
  };
  const scoreBase = (i: ContextItem): number => {
    const sim = simOf(i);
    const imp = i.importance ?? TYPE_IMPORTANCE[i.type];
    const outcome = i.outcome === "solved" ? 1 : i.outcome === "not_solved" ? -0.5 : 0;
    const stale = i.status === "stale" ? 1 : i.status === "resolved" ? 0.6 : 0;
    return w.alpha * sim + w.beta * recency(i, now) + w.gamma * imp + w.delta * outcome - w.mu * stale + 0.3 * (opts.effect?.get(i.id) ?? 0);
  };

  const chosen: Selected[] = [];
  let used = 0;
  const take = (i: ContextItem, score: number, pinned: boolean) => {
    const tokens = estimateTokens(i.text);
    if (used + tokens > opts.budgetTokens) return false;
    chosen.push({ item: i, score, tokens, pinned });
    used += tokens;
    return true;
  };

  // 1) pinned (never stale ones)
  const pinned = items.filter((i) => pinTypes.has(i.type) && i.status !== "stale").sort((a, b) => scoreBase(b) - scoreBase(a));
  for (const i of pinned) take(i, scoreBase(i), true);

  // 2) greedy MMR-style by score density with redundancy penalty
  const pool = items.filter((i) => !chosen.some((c) => c.item.id === i.id));
  while (pool.length) {
    let bestIdx = -1, bestVal = -Infinity, bestScore = 0;
    for (let idx = 0; idx < pool.length; idx++) {
      const i = pool[idx]!;
      const imp = i.importance ?? TYPE_IMPORTANCE[i.type];
      // relevance gate: a recent-but-unrelated chatter message must not sneak in on recency alone
      if (imp < 0.85 && simOf(i) < minSim) continue;
      const base = scoreBase(i);
      let red = 0;
      for (const c of chosen) red = Math.max(red, cosine(vecs.get(i.id)!, vecs.get(c.item.id)!));
      if (red >= dedupe) continue; // near-duplicate of something already chosen
      const net = base - w.lambda * red;
      const tokens = Math.max(1, estimateTokens(i.text));
      const density = net / Math.sqrt(tokens); // sqrt: do not over-favor tiny items
      if (net > 0.05 && density > bestVal) { bestVal = density; bestIdx = idx; bestScore = net; }
    }
    if (bestIdx < 0) break;
    const [picked] = pool.splice(bestIdx, 1);
    take(picked!, bestScore, false); // if it doesn't fit, it's dropped and we continue
  }
  return chosen;
}

export interface SearchOptions {
  query: string;
  budgetTokens: number;
  now?: Date;
  /** items below this similarity to the query are left out, whatever their type (default 0.08) */
  minSimilarity?: number;
  /** optional semantic similarity per item id (embed.ts); blended 50/50 with lexical similarity */
  semantic?: Map<string, number>;
}

/**
 * Search stored context by relevance to the query. Unlike selectContext (which builds a brief and
 * always pins constraints first), search ranks every type the same way: similarity first, then a
 * small nudge for importance and recency. Pending, retired (stale) and expired items never appear.
 */
export function searchContext(allItems: ContextItem[], opts: SearchOptions): Selected[] {
  const now = opts.now ?? new Date();
  const minSim = opts.minSimilarity ?? 0.08;
  const qv = tfVector(opts.query);
  const items = markSuperseded(allItems).filter((i) =>
    i.text.trim().length > 0 && i.status !== "pending" && i.status !== "stale" && !(i.expiresAt && new Date(i.expiresAt).getTime() <= now.getTime()));
  const vecs = new Map(items.map((i) => [i.id, tfVector(i.text)] as const));
  const ranked = items
    .map((i) => {
      const lex = cosine(qv, vecs.get(i.id)!);
      const sem = opts.semantic?.get(i.id);
      const sim = sem === undefined ? lex : 0.5 * lex + 0.5 * sem;
      const imp = i.importance ?? TYPE_IMPORTANCE[i.type];
      return { i, sim, score: sim + 0.05 * imp + 0.02 * recency(i, now) };
    })
    .filter((r) => r.sim >= minSim)
    .sort((a, b) => b.score - a.score);

  const out: Selected[] = [];
  let used = 0;
  for (const { i, score } of ranked) {
    if (out.some((o) => cosine(vecs.get(i.id)!, vecs.get(o.item.id)!) >= 0.9)) continue; // near-duplicate
    const tokens = estimateTokens(i.text);
    if (used + tokens > opts.budgetTokens) continue;
    out.push({ item: i, score, tokens, pinned: false });
    used += tokens;
  }
  return out;
}
