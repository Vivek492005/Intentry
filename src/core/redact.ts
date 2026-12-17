import type { RedactionReport } from "./types.js";
import { findHidden, stripHidden } from "./integrity.js";

interface Pattern { type: string; re: RegExp; replace?: (m: string, ...g: string[]) => string }

const PATTERNS: Pattern[] = [
  { type: "private-key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { type: "aws-access-key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { type: "github-token", re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
  { type: "github-pat", re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g },
  { type: "slack-token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { type: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { type: "anthropic-key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { type: "openai-key", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { type: "jwt", re: /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g },
  { type: "bearer", re: /\b(Bearer)\s+[A-Za-z0-9._~+/-]{16,}=*/g, replace: (_m, b) => `${b} [REDACTED:bearer]` },
  {
    type: "url-credentials",
    re: /\b([a-z][a-z0-9+.-]*:\/\/)([^\s/:@]+):([^\s/@]+)@/gi,
    replace: (_m, scheme) => `${scheme}[REDACTED:credentials]@`,
  },
  {
    type: "env-assignment",
    re: /\b([A-Za-z0-9_.-]*(?:api[_-]?key|secret|token|passwd|password|private[_-]?key|access[_-]?key)[A-Za-z0-9_.-]*)(\s*[:=]\s*)(["']?)([^\s"']{6,})\3/gi,
    replace: (_m, k, sep, q) => `${k}${sep}${q}[REDACTED:secret]${q}`,
  },
];

function shannonEntropy(s: string): number {
  const freq = new Map<string, number>();
  for (const ch of s) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

const HEX_HASH = /^[0-9a-f]{32}$|^[0-9a-f]{40}$|^[0-9a-f]{64}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function looksLikeHighEntropySecret(tok: string): boolean {
  if (tok.length < 24 || tok.length > 200) return false;
  if (HEX_HASH.test(tok) || UUID.test(tok)) return false; // hashes/uuids are not secrets by default
  if (tok.includes("/") && /\.[a-z]{1,5}$/i.test(tok)) return false; // file paths
  if (!/[A-Za-z]/.test(tok) || !/[0-9]/.test(tok)) return false; // need letters AND digits
  return shannonEntropy(tok) >= 4.0;
}

/**
 * Redacts known secret formats + high-entropy tokens, and removes hidden Unicode (integrity.ts) so text
 * passed on to an agent is the text a person sees. Defense-in-depth, NOT a guarantee.
 */
export function redact(input: string): { text: string; report: RedactionReport } {
  let text = input;
  const counts = new Map<string, number>();
  const bump = (t: string, n = 1) => counts.set(t, (counts.get(t) ?? 0) + n);
  const hidden = findHidden(text).length;
  if (hidden) { text = stripHidden(text); bump("hidden-unicode", hidden); }

  for (const p of PATTERNS) {
    text = text.replace(p.re, (...args) => {
      const m = args[0] as string;
      const groups = args.slice(1, -2) as string[];
      bump(p.type);
      return p.replace ? p.replace(m, ...groups) : `[REDACTED:${p.type}]`;
    });
  }

  text = text.replace(/[A-Za-z0-9+/_=-]{24,200}/g, (tok) => {
    if (tok.startsWith("[REDACTED")) return tok;
    if (looksLikeHighEntropySecret(tok)) {
      bump("high-entropy");
      return "[REDACTED:high-entropy]";
    }
    return tok;
  });

  const findings = [...counts.entries()].map(([type, count]) => ({ type, count }));
  return { text, report: { total: findings.reduce((a, f) => a + f.count, 0), findings } };
}

export function mergeReports(...rs: RedactionReport[]): RedactionReport {
  const m = new Map<string, number>();
  for (const r of rs) for (const f of r.findings) m.set(f.type, (m.get(f.type) ?? 0) + f.count);
  const findings = [...m.entries()].map(([type, count]) => ({ type, count }));
  return { total: findings.reduce((a, f) => a + f.count, 0), findings };
}
