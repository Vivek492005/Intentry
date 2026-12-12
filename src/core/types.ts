export type ContextType =
  | "message" | "error" | "code" | "doc" | "decision" | "constraint" | "summary" | "artifact";

export interface ContextItem {
  id: string;
  type: ContextType;
  text: string;
  createdAt: string; // ISO
  importance?: number; // 0..1 override
  status?: "active" | "resolved" | "stale";
  supersedes?: string; // id of an older item this one replaces
  outcome?: "solved" | "not_solved" | "unknown";
  source?: string;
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
