import type { ParsedError, Strategy } from "./types.js";
import { UNPARSED } from "./errors.js";

export interface TemplateCtx {
  draft?: string;
  error?: ParsedError;
  constraints: string[];
  decisions: string[];
  extra: string[]; // other selected context snippets
}

const bullets = (xs: string[]) => xs.map((x) => `- ${x}`).join("\n");

const EXCERPT_MAX_LINES = 20;
const EXCERPT_MAX_CHARS = 1500;

/** Tail of the (already redacted) raw error, so a brief keeps the failing source line and frames. */
export function errorExcerpt(raw: string): string {
  let lines = raw.replace(/\r\n/g, "\n").trimEnd().split("\n");
  if (lines.length > EXCERPT_MAX_LINES) lines = ["...", ...lines.slice(-EXCERPT_MAX_LINES)];
  let s = lines.join("\n");
  if (s.length > EXCERPT_MAX_CHARS) s = "..." + s.slice(-EXCERPT_MAX_CHARS);
  return s.replace(/```/g, "'''"); // never let captured text close our code fence
}

function errorBlock(e: ParsedError, draft?: string): string {
  const loc = e.frames[0]?.file ? ` at ${e.frames[0].file}${e.frames[0].line ? ":" + e.frames[0].line : ""}` : "";
  const summary = e.language === UNPARSED ? e.message : `${e.language} ${e.errorType}: ${e.message}${loc}`;
  const raw = e.raw?.trim() ?? "";
  // Single-line errors add nothing beyond the summary; an error parsed from the draft is already shown.
  if (!raw.includes("\n") || raw === draft?.trim()) return summary;
  return `${summary}\n\n\`\`\`\n${errorExcerpt(raw)}\n\`\`\``;
}

function contextTail(c: TemplateCtx): string {
  const parts: string[] = [];
  if (c.constraints.length) parts.push("Constraints:\n" + bullets(c.constraints));
  if (c.decisions.length) parts.push("Decisions already made:\n" + bullets(c.decisions));
  if (c.extra.length) parts.push("Relevant context:\n" + bullets(c.extra));
  return parts.length ? "\n\n" + parts.join("\n\n") : "";
}

export function renderErrorOption(strategy: Strategy, c: TemplateCtx): string {
  const e = c.error!;
  const head = c.draft?.trim() ? `${c.draft.trim()}\n\n` : "";
  const err = `Error: ${errorBlock(e, c.draft)}`;
  const tail = contextTail(c);
  switch (strategy) {
    case "direct":
      return `${head}${err}${tail}\n\nGive the minimal fix, explain the root cause in 3 lines, and tell me how to verify it works.`;
    case "diagnose":
      return `${head}${err}${tail}\n\nDon't fix anything yet. List the 3 most likely root causes, rank them, and give one quick check for each so I can confirm which one it is.`;
    case "verify":
      return `${head}${err}${tail}\n\nFirst write a failing test (or a minimal repro command) that reproduces this error, then fix it, then show me how to run the test to prove it's fixed.`;
    default:
      return `${head}${err}${tail}\n\nPropose a step-by-step plan first and wait for my approval before changing code.`;
  }
}

export function renderNextOption(strategy: Strategy, c: TemplateCtx): string {
  const base = c.draft?.trim() || "Continue with the task we were working on";
  const tail = contextTail(c);
  switch (strategy) {
    case "direct":
      return `${base}${tail}\n\nBe concrete: give the exact change/answer I can apply now, and keep it minimal.`;
    case "diagnose":
      return `${base}${tail}\n\nBefore answering, state your assumptions and list what you'd need to confirm. If something critical is missing, ask me one question.`;
    case "verify":
      return `${base}${tail}\n\nAfter your answer, give me a short checklist to verify it worked and one way it could still be wrong.`;
    default:
      return `${base}${tail}\n\nPropose a short plan first, then wait for my go-ahead.`;
  }
}

export function renderSpecOption(c: TemplateCtx): string {
  const goal = c.draft?.trim() || "(describe the feature)";
  return [
    `Objective: ${goal}`,
    c.constraints.length ? `Constraints:\n${bullets(c.constraints)}` : "Constraints: (none stated: ask me before assuming any)",
    c.decisions.length ? `Decisions already made:\n${bullets(c.decisions)}` : "",
    "Non-goals: anything not required for the objective above.",
    "Acceptance criteria: list testable criteria and get my approval before coding.",
    "Edge cases: enumerate them and tell me which ones you will handle.",
    "Process: propose a plan first, wait for approval, then implement in small steps and run the tests after each step.",
  ].filter(Boolean).join("\n\n");
}
