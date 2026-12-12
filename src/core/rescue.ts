import type { ChatMessage } from "./types.js";
import { parseError } from "./errors.js";
import { redact } from "./redact.js";
import { truncateToTokens } from "./tokens.js";

export interface RescueSummary {
  goal: string;
  decisions: string[];
  constraints: string[];
  currentState: string[];
  failedAttempts: string[];
  openQuestion: string;
  artifacts: string[];
}

const DECISION = /\b(let'?s (use|go with|switch to)|we(?:'ll| will)? (use|go with)|decided|i('ll| will) use|use [\w.@/-]+ (instead|for))\b/i;
const CONSTRAINT = /\b(must|never|don'?t|do not|only|without|can'?t|cannot|has to|have to|required?|no (?:new )?dependenc)/i;
const FAILED = /\b(still|same error|didn'?t work|did not work|doesn'?t work|not working|failed|fails|again|no change|nothing changed|worse)\b/i;

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 8 && s.length < 300);
}

function uniq(xs: string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of xs) {
    const k = x.toLowerCase().replace(/\W+/g, " ").trim();
    if (!seen.has(k)) { seen.add(k); out.push(x); }
    if (out.length >= max) break;
  }
  return out;
}

export function summarizeChat(messages: ChatMessage[]): RescueSummary {
  const users = messages.filter((m) => m.role === "user");
  const goalSrc = users.find((m) => m.text.trim().length > 15)?.text ?? users[0]?.text ?? "";
  const goal = sentences(goalSrc)[0] ?? goalSrc.slice(0, 200);

  const decisions: string[] = [], constraints: string[] = [], failed: string[] = [], state: string[] = [];
  for (const m of messages) {
    for (const s of sentences(m.text)) {
      if (m.role === "user") {
        if (DECISION.test(s)) decisions.push(s);
        if (CONSTRAINT.test(s)) constraints.push(s);
        if (FAILED.test(s)) failed.push(s);
      }
    }
    if (m.role === "user") {
      const pe = parseError(m.text);
      if (pe) state.push(`Error seen: ${pe.errorType}: ${pe.message}${pe.frames[0]?.file ? ` (${pe.frames[0].file}:${pe.frames[0].line ?? "?"})` : ""}`);
    }
  }
  const lastUser = [...users].reverse().find((m) => m.text.trim().length > 0);
  const openQuestion = lastUser ? (sentences(lastUser.text).slice(-1)[0] ?? lastUser.text.slice(0, 200)) : "";

  const codeBlocks: string[] = [];
  for (const m of messages) for (const b of m.text.matchAll(/```[\s\S]*?```/g)) codeBlocks.push(b[0]);
  const artifacts = codeBlocks.slice(-2).map((b) => truncateToTokens(b, 250));

  return {
    goal,
    decisions: uniq(decisions, 6),
    constraints: uniq(constraints, 8),
    currentState: uniq(state, 4),
    failedAttempts: uniq(failed, 6),
    openQuestion,
    artifacts,
  };
}

export function renderRescueBrief(s: RescueSummary): string {
  const list = (xs: string[]) => (xs.length ? xs.map((x) => `- ${x}`).join("\n") : "- (none captured)");
  const text = [
    "I'm restarting this conversation with a clean summary. Please treat it as the full context.",
    "",
    `Goal: ${s.goal || "(unclear: please ask me)"}`,
    "",
    "Decisions made:",
    list(s.decisions),
    "",
    "Hard constraints:",
    list(s.constraints),
    "",
    "Current state:",
    list(s.currentState),
    "",
    "Failed attempts (do NOT repeat these):",
    list(s.failedAttempts),
    "",
    `Open question: ${s.openQuestion || "(none)"}`,
    "",
    ...(s.artifacts.length ? ["Key artifacts:", ...s.artifacts, ""] : []),
    "First restate the goal and constraints in your own words, then propose a plan before changing anything.",
  ].join("\n");
  return redact(text).text;
}
