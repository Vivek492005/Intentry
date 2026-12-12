import { looksLikeError } from "./errors.js";

export interface GateInput {
  draft: string;
  lastAssistantText?: string;
  trigger: "assistant_done" | "error_detected" | "rescue_signal" | "user_initiated" | "typing";
  secondsSinceLastSuggestion?: number;
  cooldownSeconds?: number;
  budgetExceeded?: boolean;
}

export interface GateDecision { suggest: boolean; reason: string; specificity: number }

/** Heuristic 0..1 score of how well-specified a draft prompt already is. */
export function specificityScore(draft: string): number {
  const d = draft.trim();
  if (!d) return 0;
  let s = 0;
  const words = d.split(/\s+/).length;
  if (words >= 25) s += 0.25; else if (words >= 12) s += 0.12;
  if (/\b(fix|add|implement|create|build|write|refactor|explain|debug|migrate|optimi[sz]e|convert|review|compare)\b/i.test(d)) s += 0.15; // goal verb
  if (/\b(must|should|don't|do not|never|only|without|constraint|requirement|keep|preserve)\b/i.test(d)) s += 0.2; // constraints
  if (/\b(expected|should return|acceptance|test|passes?|verify|so that|success)\b/i.test(d)) s += 0.2; // success criterion
  if (/[\w./-]+\.(ts|tsx|js|jsx|py|java|c|cpp|go|rs|sql|md|json|yml|yaml)\b|line \d+|```/.test(d) || looksLikeError(d)) s += 0.2; // concrete refs
  return Math.min(1, s);
}

const SPECIFIC_ENOUGH = 0.7;

export function shouldSuggest(i: GateInput): GateDecision {
  const specificity = specificityScore(i.draft);
  if (i.trigger === "user_initiated") return { suggest: true, reason: "user_initiated", specificity };
  if (i.budgetExceeded) return { suggest: false, reason: "budget_exceeded", specificity };
  const cd = i.cooldownSeconds ?? 20;
  if ((i.secondsSinceLastSuggestion ?? Infinity) < cd) return { suggest: false, reason: "cooldown", specificity };
  if (specificity >= SPECIFIC_ENOUGH) return { suggest: false, reason: "draft_already_specific", specificity };
  if (i.lastAssistantText && /\?\s*$/.test(i.lastAssistantText.trim()) && !i.draft.trim() && i.trigger === "assistant_done") {
    return { suggest: false, reason: "assistant_asked_question", specificity };
  }
  if (i.trigger === "typing") return { suggest: false, reason: "no_trigger_while_typing", specificity };
  return { suggest: true, reason: i.trigger, specificity };
}
