import { isMain } from "./ismain.js";
import { loadStore, defaultStorePath, parseError, redact, selectContext, truncateToTokens, emphasis, promptPathHints, riskBriefing, renderRisk } from "./core/index.js";
import { logEvent, hashPrompt, readAllLog } from "./sessionlog.js";

/**
 * Claude Code UserPromptSubmit hook.
 * Contract (verified against Claude Code hook docs): reads JSON on stdin, may print
 *   {"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"..."}}
 * on stdout with exit 0. It can ADD context but cannot rewrite the user's prompt.
 * Safety rules: never block, never throw, never print anything but the JSON, hard size cap.
 */
export function buildHookOutput(input: { prompt?: string; cwd?: string; session_id?: string }, env: NodeJS.ProcessEnv = process.env): string {
  if (env.INTENTRY_HOOK_DISABLE === "1") return "";
  const prompt = String(input.prompt ?? "");
  if (!prompt.trim()) return "";
  const storePath = env.INTENTRY_STORE ?? defaultStorePath(input.cwd || process.cwd());
  const store = loadStore(storePath);
  const lines: string[] = [];

  const err = parseError(redact(prompt).text);
  if (err) {
    const loc = err.frames[0]?.file ? ` at ${err.frames[0].file}${err.frames[0].line ? ":" + err.frames[0].line : ""}` : "";
    lines.push(`Detected ${err.language} error: ${err.errorType}: ${err.message}${loc}`);
  }

  const sel = selectContext(store.items, { query: prompt, budgetTokens: 500, pinTypes: ["constraint"] })
    .filter((s) => s.item.type === "constraint" || s.item.type === "decision" || s.item.type === "doc");
  if (sel.length) {
    lines.push("Project context to respect (from Intentry):");
    for (const s of sel) lines.push(`- [${s.item.type}] ${s.item.text}${emphasis(s.item)}`);
  }
  // pre-task risk briefing (#5): rules recently broken in the files this prompt points at
  let risks: ReturnType<typeof riskBriefing> = [];
  try {
    const hints = [...promptPathHints(prompt), ...(err?.frames ?? []).map((f) => f.file).filter((f): f is string => !!f)];
    risks = riskBriefing(readAllLog(storePath), store.items, hints);
    for (const r of risks) lines.push(renderRisk(r));
  } catch { /* a briefing must never break the hook */ }
  if (!lines.length) return "";
  const additionalContext = truncateToTokens(redact(lines.join("\n")).text, 600);
  logEvent(storePath, {
    channel: "hook", event: "inject", actor: env.INTENTRY_AGENT || "claude-code",
    session: typeof input.session_id === "string" && input.session_id ? input.session_id.slice(0, 64) : hashPrompt(prompt), promptHash: hashPrompt(prompt), promptChars: prompt.length, itemIds: [...new Set([...sel.map((s) => s.item.id), ...risks.map((r) => r.item)])], chars: additionalContext.length,
  }, env);
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext } });
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of process.stdin) {
    const b = c as Buffer;
    size += b.length;
    if (size > 5_000_000) break;
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  try {
    const raw = await readStdin();
    const input = raw.trim() ? JSON.parse(raw) : {};
    const out = buildHookOutput(input);
    if (out) process.stdout.write(out + "\n");
  } catch {
    // swallow: a hook must never break the user's session
  }
  process.exit(0);
}

if (isMain(import.meta.url)) void main();
