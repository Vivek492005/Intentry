// Load observability (#11): agents cut or skip rule files past their size limits, usually silently.
// Limits as documented in Dec 2026 (research/comparison-2026-12.md); they change, so these are warnings, not errors.

export interface RuleFileWarning { file: string; what: string }

const CLAUDE = /(^|\/)CLAUDE(\.local)?\.md$|(^|\/)\.claude\/rules\/[^/]+\.md$/;
const AGENTS = /(^|\/)AGENTS(\.override)?\.md$/;
const WINDSURF = /(^|\/)\.windsurf\/rules\/[^/]+$|(^|\/)\.windsurfrules$/;

export const LIMITS = {
  claudeLines: 200, // Claude Code docs: aim for under 200 lines per CLAUDE.md
  claudeChars: 40_000, // Claude Code: startup warning per file; on-demand files are cut here (200K context)
  codexBytes: 32 * 1024, // Codex: stops adding AGENTS.md files once the combined size reaches 32 KiB
  windsurfChars: 12_000, // Windsurf: per rule file
} as const;

/** Files an agent loads as rules, by path. */
export const isRuleFile = (p: string) => CLAUDE.test(p) || AGENTS.test(p) || WINDSURF.test(p);

export function ruleFileWarnings(files: { path: string; text: string }[]): RuleFileWarning[] {
  const out: RuleFileWarning[] = [];
  for (const { path, text } of files) {
    const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
    if (CLAUDE.test(path)) {
      if (lines > LIMITS.claudeLines) out.push({ file: path, what: `${lines} lines; Claude Code recommends under ${LIMITS.claudeLines} (longer files cost context and adherence)` });
      if (text.length > LIMITS.claudeChars) out.push({ file: path, what: `${text.length} characters; Claude Code warns above ${LIMITS.claudeChars} and cuts on-demand files there` });
    }
    if (WINDSURF.test(path) && text.length > LIMITS.windsurfChars) out.push({ file: path, what: `${text.length} characters; Windsurf caps a rule file at ${LIMITS.windsurfChars}` });
  }
  const agents = files.filter((f) => AGENTS.test(f.path));
  const bytes = agents.reduce((n, f) => n + Buffer.byteLength(f.text, "utf8"), 0);
  if (bytes > LIMITS.codexBytes)
    out.push({ file: agents.map((f) => f.path).join(", "), what: `AGENTS.md files total ${bytes} bytes; Codex stops adding files at ${LIMITS.codexBytes} (32 KiB), so the deepest ones may be dropped` });
  return out;
}

/** What to keep from an InstructionsLoaded hook event: no absolute paths outside the project (they hold user names). */
export function loadRecord(input: Record<string, unknown>, cwd: string): { file: string; memoryType?: string; reason?: string; trigger?: string } | undefined {
  const raw = typeof input.file_path === "string" ? input.file_path : "";
  if (!raw) return undefined;
  const rel = (p: string) => {
    const a = p.replace(/\\/g, "/"), root = cwd.replace(/\\/g, "/").replace(/\/+$/, "") + "/";
    return a.toLowerCase().startsWith(root.toLowerCase()) ? a.slice(root.length) : `(outside project) ${a.split("/").pop()}`;
  };
  const str = (k: string) => (typeof input[k] === "string" && input[k] ? String(input[k]).slice(0, 40) : undefined);
  return { file: rel(raw), memoryType: str("memory_type"), reason: str("load_reason"), trigger: typeof input.trigger_file_path === "string" ? rel(input.trigger_file_path) : undefined };
}
