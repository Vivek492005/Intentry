// Rule-wording lint (B7 in research/agent-adoption-gaps-2026-12.md): advice, never a rewrite. A stored rule
// is delivered as written; changing its text would change what agents receive, so this only says what to
// consider. Each note names its source. The evidence is thin (one preprint plus vendor guidance), which is
// another reason it stays advisory.

export const WORDING_SOURCES = {
  tsuchida: {
    cite: 'Tsuchida et al., "Do Coding Agents Follow AGENTS.md? The Effect of Policy Wording on Instruction Compliance", arXiv:2611.04367 (preprint, Nov 2026)',
    url: "https://arxiv.org/abs/2611.04367",
  },
  claudeMemory: {
    cite: 'Claude Code docs, "Write effective instructions"',
    url: "https://code.claude.com/docs/en/memory",
  },
  claudePrompting: {
    cite: "Anthropic, prompting best practices",
    url: "https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices",
  },
} as const;
export type WordingSource = keyof typeof WORDING_SOURCES;

export type WordingCode = "conditional" | "vague" | "shouting" | "long";
export interface WordingNote { code: WordingCode; what: string; tip: string; source: WordingSource }

/** Opening condition: "If you add a function, ...", "When editing X, ...", Hinglish "Agar ... toh ...". */
const CONDITIONAL = /^\s*(?:[-*•]\s+)?(if|when|whenever|in case|unless|in the event that|agar|jab bhi|jab)\b/i;

/** Words that leave "done" to the agent's judgment. English plus common Hinglish. */
const VAGUE = /\b(properly|appropriately|correctly|as needed|as appropriate|when appropriate|where appropriate|if possible|where possible|when possible|as much as possible|try to|best practices?|clean code|good code|nicely|sensibly|reasonable|acch?h?e se|sahi se|theek se|thik se)\b/i;

/** Emphasis in capitals. Acronyms such as API or CI are not in the list. */
const SHOUT = /\b(CRITICAL|IMPORTANT|MUST|NEVER|ALWAYS|MANDATORY|REQUIRED|DO NOT|DON'T)\b|!{2,}/;

export const LONG_RULE_CHARS = 300;

/** Advice on how a rule is worded. Returns [] for rules that look fine. */
export function lintWording(text: string): WordingNote[] {
  const t = text.trim();
  const out: WordingNote[] = [];
  const cond = CONDITIONAL.exec(t);
  if (cond) out.push({
    code: "conditional", source: "tsuchida",
    what: `starts with a condition ("${cond[1]} ...")`,
    tip: "Put the action first and fold the condition in, and say why if it helps: \"Add type hints to every new Python function\" rather than \"If you add a Python function, add type hints\". In one study, conditional wording was followed less often than a direct instruction or one that gives its reason, in 3 of 4 agent and model setups.",
  });
  const vague = VAGUE.exec(t);
  if (vague) out.push({
    code: "vague", source: "claudeMemory",
    what: `"${vague[1]}" leaves it to the agent to decide what counts`,
    tip: "Say exactly what to do, so it can be followed and checked: \"Use 2-space indentation\" rather than \"Format code properly\" (Claude Code's docs give this example).",
  });
  const shout = SHOUT.exec(t);
  if (shout) out.push({
    code: "shouting", source: "claudePrompting",
    what: `emphasis in capitals ("${shout[0]}")`,
    tip: "Write it plainly and give the reason. Anthropic's prompting guide notes that recent Claude models follow the system prompt closely and suggests softening wording like \"CRITICAL: You MUST\", which can make them overreact; it also shows a reason working better than a bare \"NEVER\".",
  });
  if (t.length > LONG_RULE_CHARS) out.push({
    code: "long", source: "claudeMemory",
    what: `${t.length} characters long`,
    tip: "Split it into one instruction per rule. Claude Code's docs say specific, concise instructions are followed more consistently, and one rule per instruction can be checked on its own.",
  });
  return out;
}
