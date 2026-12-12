import { execFileSync } from "node:child_process";
import { openSync, readSync, closeSync, statSync, readdirSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { exportedSymbols, tokenize, estimateTokens } from "./core/index.js";

/**
 * Code map (#11): file list plus public symbols, so a brief can point the agent at the right files.
 * Respects .gitignore (via `git ls-files`), skips files over 1 MB and binaries, deterministic order.
 */

export interface MapEntry { path: string; symbols: string[] }

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "target", ".venv", "venv", "__pycache__", ".next", ".intentry", "coverage"]);
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|go|rs|java|kt|cs|rb|php|swift|c|h|cpp|hpp)$/;
const MAX_FILE = 1_000_000;

function listFiles(root: string): string[] {
  try {
    return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 })
      .split("\n").map((l) => l.trim()).filter(Boolean);
  } catch {
    const out: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith(".")) walk(join(d, e.name)); }
        else out.push(relative(root, join(d, e.name)).replace(/\\/g, "/"));
      }
    };
    walk(root);
    return out;
  }
}

function readSmallText(p: string): string | undefined {
  const st = statSync(p);
  if (!st.isFile() || st.size > MAX_FILE) return undefined;
  const fd = openSync(p, "r");
  try {
    const buf = Buffer.alloc(st.size);
    readSync(fd, buf, 0, st.size, 0);
    if (buf.subarray(0, 8000).includes(0)) return undefined; // binary
    return buf.toString("utf8");
  } finally { closeSync(fd); }
}

export function symbolsOf(path: string, text: string): string[] {
  if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py)$/.test(path)) return [...exportedSymbols(path, text)].filter((s) => s !== "default");
  const out = new Set<string>();
  const re = path.endsWith(".go") ? /^(?:func(?:\s+\([^)]*\))?|type)\s+([A-Z]\w*)/gm
    : path.endsWith(".rs") ? /^\s*pub\s+(?:async\s+)?(?:fn|struct|enum|trait|type|mod)\s+(\w+)/gm
    : /\.(java|kt|cs)$/.test(path) ? /^\s*public\s+(?:static\s+|final\s+|abstract\s+|sealed\s+)*(?:class|interface|enum|record|fun|object)\s+(\w+)/gm
    : /^\s*(?:def|class|function|fn)\s+([A-Za-z_]\w*)/gm;
  for (const m of text.matchAll(re)) out.add(m[1]!);
  return [...out];
}

export function buildRepoMap(root: string): MapEntry[] {
  return listFiles(root)
    .filter((p) => CODE.test(p) && !p.split("/").some((seg) => SKIP_DIRS.has(seg)) && existsSync(join(root, p)))
    .sort()
    .map((p) => {
      const text = readSmallText(join(root, p));
      return { path: p, symbols: text ? symbolsOf(p, text).slice(0, 40) : [] };
    });
}

/** Render the map, most query-relevant files first, within a token budget. */
export function renderRepoMap(entries: MapEntry[], opts: { query?: string; budgetTokens?: number; files?: string[] } = {}): string {
  const q = new Set(tokenize(opts.query ?? ""));
  const pinned = new Set((opts.files ?? []).map((f) => f.replace(/\\/g, "/")));
  const score = (e: MapEntry) => {
    if ([...pinned].some((f) => e.path.endsWith(f) || f.endsWith(e.path))) return 100;
    const toks = tokenize(`${e.path.replace(/[/._-]/g, " ")} ${e.symbols.join(" ")}`);
    return toks.filter((t) => q.has(t)).length;
  };
  const ranked = q.size || pinned.size ? [...entries].sort((a, b) => score(b) - score(a) || a.path.localeCompare(b.path)) : entries;
  const budget = opts.budgetTokens ?? 800;
  const lines: string[] = [];
  let used = 0;
  for (const e of ranked) {
    const line = e.symbols.length ? `${e.path}: ${e.symbols.join(", ")}` : e.path;
    const t = estimateTokens(line) + 1;
    if (used + t > budget) { lines.push(`... (${ranked.length - lines.length} more files)`); break; }
    lines.push(line);
    used += t;
  }
  return lines.join("\n");
}
