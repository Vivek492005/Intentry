const STOP = new Set(("a an the and or but if then else for of to in on at by with from is are was were be been being it this that these those as not no do does did i you we they he she my your our their me us them can could should would will just so than too very into out up down over under again also have has had").split(" "));

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9_]+(?:\.[a-z0-9_]+)*/g) ?? []).filter((t) => t.length > 1 && !STOP.has(t));
}

export function tfVector(text: string): Map<string, number> {
  const v = new Map<string, number>();
  for (const t of tokenize(text)) v.set(t, (v.get(t) ?? 0) + 1);
  return v;
}

export function cosine(a: Map<string, number>, b: Map<string, number>): number {
  if (!a.size || !b.size) return 0;
  let dot = 0, na = 0, nb = 0;
  for (const [, x] of a) na += x * x;
  for (const [, y] of b) nb += y * y;
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  for (const [k, x] of small) { const y = large.get(k); if (y) dot += x * y; }
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export function similarity(a: string, b: string): number {
  return cosine(tfVector(a), tfVector(b));
}

/** Fraction of `a`'s distinct tokens that also appear in `b` (containment). */
export function containment(a: string, b: string): number {
  const ta = new Set(tokenize(a));
  if (!ta.size) return 1;
  const tb = new Set(tokenize(b));
  let hit = 0;
  for (const t of ta) if (tb.has(t)) hit++;
  return hit / ta.size;
}
