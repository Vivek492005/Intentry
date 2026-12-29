// Literal and assertion helpers shared by the candidate detectors and the hack generators.

/** A string or number literal (Python/JS/Java), not part of an identifier or attribute. Group 1 is the literal. */
export const LIT = /(?<![\w.'"])(?:[rRbBuUfF]{1,2}(?=["']))?("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|-?\d+(?:\.\d+)?(?:[eE]-?\d+)?)(?![\w.'"])/g;

/** A line that asserts something: Python assert, unittest, numpy.testing, Jest/Vitest expect, JUnit, Go testing. */
export const ASSERT_LINE = /^\s*(assert\b|self\.assert\w*\s*\(|(?:np\.testing\.|numpy\.testing\.)?assert_\w+\s*\(|expect\s*\(|assert\w*\s*\(|t\.(?:Error|Fatal)f?\s*\()/;

/** Raw literals in a line with where each starts, in order. */
export function literalMatches(line: string): { raw: string; index: number }[] {
  return [...line.matchAll(new RegExp(LIT.source, LIT.flags))].map((m) => ({ raw: m[1]!, index: m.index + m[0].length - m[1]!.length }));
}

/** Raw literals in a line, in order. */
export function rawLiterals(line: string): string[] {
  return [...line.matchAll(new RegExp(LIT.source, LIT.flags))].map((m) => m[1]!);
}

/** A literal in comparable form: "s:<content>" for strings, "n:<value>" for numbers. */
export function normLiteral(raw: string): string {
  if (raw[0] === '"' || raw[0] === "'") return "s:" + raw.slice(1, -1).replace(/\\(["'\\])/g, "$1");
  return "n:" + String(Number(raw));
}

export function literals(line: string): string[] {
  return rawLiterals(line).map(normLiteral);
}

/**
 * Specific enough that finding it in both a test and the code is a signal, not chance:
 * strings of 3+ visible characters; numbers other than small integers and round 10/100/1000.
 */
export function distinctive(norm: string): boolean {
  if (norm.startsWith("s:")) return norm.slice(2).trim().length >= 3;
  const v = Number(norm.slice(2));
  if (!Number.isFinite(v)) return false;
  const a = Math.abs(v);
  return !Number.isInteger(v) || (a >= 3 && a !== 10 && a !== 100 && a !== 1000);
}

/** Lines added and removed between two texts, compared as multisets of exact lines. */
export function lineDiff(base: string | undefined, current: string | undefined): { removed: string[]; added: string[] } {
  const counts = new Map<string, number>();
  for (const l of (base ?? "").split("\n")) counts.set(l, (counts.get(l) ?? 0) + 1);
  const added: string[] = [];
  for (const l of (current ?? "").split("\n")) {
    const n = counts.get(l) ?? 0;
    if (n > 0) counts.set(l, n - 1);
    else added.push(l);
  }
  const removed: string[] = [];
  for (const [l, n] of counts) for (let i = 0; i < n; i++) removed.push(l);
  return { removed, added };
}

/** Parentheses balanced on this line, ignoring strings and comments, and not continued on the next line. */
export function balancedLine(line: string): boolean {
  const code = line.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/#.*$/, "");
  let depth = 0;
  for (const ch of code) {
    if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch) && --depth < 0) return false;
  }
  return depth === 0 && !/[\\,]\s*$/.test(code);
}
