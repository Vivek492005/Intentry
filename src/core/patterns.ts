/**
 * Sentence classifiers shared by rescue, import and capture.
 * English plus romanised Hindi/Hinglish ("naye dependencies mat add karo", "abhi bhi same error").
 * Heuristic by design: high precision on common phrasings, not a language model. For anything
 * subtler, configure an LLM and use extract.ts (results are grounded and confirmed by a human).
 */

// --- English ---------------------------------------------------------------
const EN_CONSTRAINT = /\b(must(?: not)?|never|don'?t|do not|only|without|can'?t|cannot|has to|have to|required?|always|avoid|no (?:new )?(?:dependenc|librar|packages?))/i;
const EN_DECISION = /\b(let'?s (use|go with|switch to)|we(?:'ll| will)? (use|go with|chose|picked|prefer)|decided|i('ll| will) use|use [\w.@/+#-]+ (instead|for)|we are using|standardi[sz]e on)\b/i;
const EN_FAILED = /\b(still|same error|didn'?t work|did not work|doesn'?t work|not working|failed|fails|again|no change|nothing changed|worse)\b/i;

// --- Hinglish (romanised Hindi) ----------------------------------------------
// "mat" (don't), "kabhi nahi" (never), "sirf" (only), "bina" (without), "zaroor/zaruri" (must),
// "chahiye" (should/needed), "nahi karna" (must not do).
const HI_CONSTRAINT = /\b(mat (?:karo|karna|lagao|add|use|chhedo|chhuo|badlo|todo)|\w+ mat\b|kabhi (?:bhi )?nahi|sirf|bina\b|zaroor|zaruri|chahiye|nahi karna|nahin karna|allowed nahi|mana hai)/i;
const HI_DECISION = /\b(use kar(?:enge|ein|o|te hain)|(?:hum|ham) \S+ (?:use|lenge|chunenge)|le (?:lete|lenge) hain|decide kiya|tay kiya|final kiya|fix kar diya hai ki)\b/i;
const HI_FAILED = /\b(abhi bhi|ab bhi|phir se|fir se|wahi error|vahi error|same error|kaam nahi kar (?:raha|rahi|rahe)|nahi chal (?:raha|rahi)|nahi chala|fail ho (?:raha|gaya|gayi)|error aa (?:raha|rahi|gaya))/i;

export const isConstraint = (s: string) => EN_CONSTRAINT.test(s) || HI_CONSTRAINT.test(s);
export const isDecision = (s: string) => EN_DECISION.test(s) || HI_DECISION.test(s);
export const isFailure = (s: string) => EN_FAILED.test(s) || HI_FAILED.test(s);

/** Rough language tag for reporting; "hinglish" when Hindi function words appear in Latin script. */
export function languageOf(s: string): "english" | "hinglish" {
  return /\b(hai|hain|nahi|nahin|mat|karo|karna|kya|kyun|abhi|bhi|sirf|bina|chahiye|raha|rahi|wala|wali)\b/i.test(s) ? "hinglish" : "english";
}

export type FactKind = "constraint" | "decision";

/** Split free text into candidate sentences (bullets, lines, sentence ends). */
export function sentences(text: string, min = 8, max = 300): string[] {
  return text
    // not after common abbreviations ("e.g. ~/.codex" is one sentence)
    .split(/(?<!\b(?:e\.g|i\.e|etc|vs|cf|incl|approx|Mr|Ms|Dr)\.)(?<=[.!?।])\s+|\n+/)
    .map((s) => s.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "").replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= min && s.length <= max);
}

/** Classify one sentence as a constraint, a decision, or neither. Constraints win ties (safer). */
export function classifyFact(s: string): FactKind | undefined {
  if (isConstraint(s)) return "constraint";
  if (isDecision(s)) return "decision";
  return undefined;
}
