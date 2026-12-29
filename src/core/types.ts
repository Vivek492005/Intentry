export type ContextType =
  | "message" | "error" | "code" | "doc" | "decision" | "constraint" | "summary" | "artifact";

/**
 * A machine-checkable form of a constraint (see checks.ts).
 * `command` checks run a shell command and may only be created by a human through the CLI.
 */
export type CheckSpec =
  | { kind: "no-new-deps"; /** also count packages new to a lockfile (transitive dependencies) */ lockfiles?: boolean }
  | { kind: "protected-paths"; paths: string[] }
  | { kind: "public-api"; paths?: string[] }
  /** `ignore: ["suppressions"]` leaves out new lint/type/coverage suppressions (a human narrows the check this way) */
  | { kind: "no-loosening"; ignore?: "suppressions"[] }
  /** hidden Unicode added to agent instruction files (or to `paths`, e.g. ["**"] for all files) */
  | { kind: "hidden-unicode"; paths?: string[] }
  | { kind: "command"; run: string; label?: string; approvedBy: "human"; approvedAt: string; timeoutSec?: number };

export interface ContextItem {
  id: string;
  type: ContextType;
  text: string;
  createdAt: string; // ISO
  importance?: number; // 0..1 override
  /** pending = captured but not yet confirmed by a human; never used as context until accepted */
  status?: "active" | "resolved" | "stale" | "pending";
  supersedes?: string; // id of an older item this one replaces
  outcome?: "solved" | "not_solved" | "unknown";
  /** where the text came from (cli, mcp, hook, import:AGENTS.md, capture:git, ...) */
  source?: string;
  /** who recorded it (INTENTRY_AGENT, e.g. claude-code, cursor, human) */
  actor?: string;
  /** "task" constraints are ephemeral and usually carry expiresAt */
  scope?: "project" | "task";
  expiresAt?: string; // ISO
  check?: CheckSpec;
  /** ids of active decisions/constraints this item appears to contradict (heuristic) */
  conflictsWith?: string[];
  /** verification history for constraints with a check */
  verify?: { passes: number; violations: number; lastAt?: string; lastResult?: "pass" | "violation" | "error" };
  /** staged rollout of this item's check: shadow (warn only) until labelled evidence clears a bar set in advance (rollout.ts) */
  rollout?: Rollout;
  /** Never withheld by the A/B test (#9). Clearing it is human-only. */
  critical?: boolean;
  /** Expiring exceptions to this item's check, granted by a human. */
  waivers?: Waiver[];
}

/** One would-be violation found while a check was in shadow mode, or by replaying it over past commits. */
export interface RolloutHit {
  /** stable id: "bt:<commit sha>" for a backtest hit, "sh:<hash>" for a shadow hit from verify */
  key: string;
  source: "backtest" | "shadow";
  /** the commit, for backtest hits */
  ref?: string;
  subject?: string;
  at: string;
  details: string[];
  /** set by a human: "real" = the rule really was broken, "false" = a false alarm */
  label?: "real" | "false";
  labelledAt?: string;
}

/** A human-granted, expiring exception to one check: for some paths, or (allFiles) the whole check. */
export interface Waiver {
  id: string;
  /** Globs the check ignores while the waiver holds; absent means the whole check (allFiles). */
  paths?: string[];
  reason: string;
  /** ISO time the waiver stops applying. */
  until: string;
  by: string;
  createdAt: string;
  revokedAt?: string;
}

export interface Rollout {
  mode: "shadow" | "enforce";
  /** the precision the check must reach before it may block; fixed when shadow mode starts */
  minPrecision: number;
  startedAt: string;
  promotedAt?: string;
  /** promoted although the evidence did not clear the bar (e.g. no hits yet) */
  forced?: boolean;
  hits: RolloutHit[];
}

/** True if the item may be used as context right now (not pending, stale or expired). */
export function isUsable(i: ContextItem, now: Date = new Date()): boolean {
  if (i.status === "pending" || i.status === "stale") return false;
  if (i.expiresAt && new Date(i.expiresAt).getTime() <= now.getTime()) return false;
  return true;
}

export interface ErrorFrame { file?: string; line?: number; col?: number; fn?: string }
export interface ParsedError {
  language: string;
  errorType: string;
  message: string;
  frames: ErrorFrame[];
  raw: string;
}

export type Mode = "next" | "error" | "spec" | "rescue" | "clarify";
export type Strategy = "direct" | "diagnose" | "verify" | "plan";

export interface ChatMessage { role: "user" | "assistant" | "system"; text: string }

export interface Option {
  strategy: Strategy;
  text: string;
  why: string[]; // ids of context items used
  scores: { intentPreserve: number; grounded: number };
  rank: number;
}

export interface Clarify { needed: boolean; questions: string[] }

export interface CompileInput {
  draft?: string;
  messages?: ChatMessage[];
  errorText?: string;
  items?: ContextItem[];
  mode?: Mode;
  tokenBudget?: number;
  now?: Date;
}

export interface CompileOutput {
  mode: Mode;
  suggest: boolean;
  gateReason: string;
  options: Option[];
  clarify: Clarify;
  usedItems: string[];
  redaction: RedactionReport;
  parsedError?: ParsedError;
  source: "llm" | "template";
  warnings: string[];
}

export interface RedactionFinding { type: string; count: number }
export interface RedactionReport { total: number; findings: RedactionFinding[] }
