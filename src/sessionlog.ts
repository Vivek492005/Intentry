import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";

/**
 * Session log (#3): what Intentry injected, when, and through which channel.
 * Privacy: prompts are never stored, only a short hash and length (enough to match a study session
 * to its log lines without keeping the text). Disable with INTENTRY_LOG=0.
 */

export interface LogEntry {
  at: string;
  channel: "hook" | "mcp" | "cli";
  event: "inject" | "brief" | "verify" | "search" | "selftest";
  actor?: string;
  promptHash?: string;
  promptChars?: number;
  itemIds?: string[];
  chars?: number;
  redactions?: number;
  result?: string;
}

const MAX_BYTES = 5 * 1024 * 1024;

export function logPathFor(storePath: string): string {
  return join(dirname(storePath), "session.log.jsonl");
}

export const hashPrompt = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

/** Append one entry. Never throws: logging must not break the hook or the MCP server. */
export function logEvent(storePath: string, e: Omit<LogEntry, "at"> & { at?: string }, env: NodeJS.ProcessEnv = process.env): void {
  if (env.INTENTRY_LOG === "0") return;
  try {
    const p = logPathFor(storePath);
    mkdirSync(dirname(p), { recursive: true });
    if (existsSync(p) && statSync(p).size > MAX_BYTES) renameSync(p, `${p}.1`); // keep one rotated file
    appendFileSync(p, JSON.stringify({ at: new Date().toISOString(), ...e }) + "\n", { mode: 0o600 });
  } catch { /* ignore */ }
}

export function readLog(storePath: string, limit = 50): LogEntry[] {
  const p = logPathFor(storePath);
  if (!existsSync(p)) return [];
  const out: LogEntry[] = [];
  for (const line of readFileSync(p, "utf8").split("\n").filter(Boolean).slice(-limit)) {
    try { out.push(JSON.parse(line)); } catch { /* skip */ }
  }
  return out;
}
