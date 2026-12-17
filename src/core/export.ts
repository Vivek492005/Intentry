import type { ContextItem } from "./types.js";
import { isUsable } from "./types.js";
import { markSuperseded } from "./select.js";
import { stripHidden } from "./integrity.js";

export const BLOCK_START = "<!-- intentry:start -->";
export const BLOCK_END = "<!-- intentry:end -->";

/** Who reads the exported block: a coding agent (rules to follow) or a PR reviewer (rules to flag). */
export type Audience = "agent" | "reviewer";

/** Export targets: the file each tool reads, and who reads it. */
export const EXPORT_TARGETS = {
  agents: { file: "AGENTS.md", audience: "agent" },
  claude: { file: "CLAUDE.md", audience: "agent" },
  copilot: { file: ".github/copilot-instructions.md", audience: "agent" }, // read by Copilot chat, agent and code review
  review: { file: "REVIEW.md", audience: "reviewer" }, // Claude Code Review
  bugbot: { file: ".cursor/BUGBOT.md", audience: "reviewer" }, // Cursor Bugbot
} as const satisfies Record<string, { file: string; audience: Audience }>;
export type ExportTarget = keyof typeof EXPORT_TARGETS;

export function renderManagedBlock(items: ContextItem[], audience: Audience = "agent"): string {
  // task-scoped constraints are ephemeral, so they never go into a committed rules file
  const active = markSuperseded(items).filter((i) => isUsable(i) && i.scope !== "task");
  const pick = (t: ContextItem["type"]) => active.filter((i) => i.type === t).map((i) => `- ${stripHidden(i.text).replace(/\n+/g, " ")}`);
  const constraints = pick("constraint"), decisions = pick("decision");
  const reviewer = audience === "reviewer";
  return [
    BLOCK_START,
    reviewer
      ? "## Project rules for reviewers (managed by Intentry; edit via `intentry remember`, not by hand)"
      : "## Project context (managed by Intentry; edit via `intentry remember`, not by hand)",
    ...(reviewer ? ["", "Flag any change in the pull request that breaks one of these rules, and quote the rule."] : []),
    "",
    "### Hard constraints",
    constraints.length ? constraints.join("\n") : "- (none recorded)",
    "",
    reviewer ? "### Decisions already made (flag a change that reverses one without saying so)" : "### Decisions already made",
    decisions.length ? decisions.join("\n") : "- (none recorded)",
    BLOCK_END,
  ].join("\n");
}

/** Inserts or replaces the managed block, leaving everything else byte-for-byte untouched. */
export function upsertManagedBlock(existing: string, block: string): string {
  const s = existing.indexOf(BLOCK_START);
  const e = existing.indexOf(BLOCK_END);
  if (s >= 0 && e > s) return existing.slice(0, s) + block + existing.slice(e + BLOCK_END.length);
  const sep = existing.length === 0 ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
  return existing + sep + block + "\n";
}
