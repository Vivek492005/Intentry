import { join, resolve } from "node:path";
import { isMain } from "./ismain.js";
import { loadStore, findStoreUp, parseError, redact, selectContext, truncateToTokens, emphasis, promptPathHints, riskBriefing, renderRisk, abResults, effectScores, abWithhold, loadRecord } from "./core/index.js";
import { readAb } from "./abconfig.js";
import { logEvent, hashPrompt, readAllLog } from "./sessionlog.js";

/**
 * Which store a hook call uses: INTENTRY_STORE (which `--store` sets), else the nearest `.intentry/` at or
 * above the agent's current folder, else that folder's own (empty) store.
 */
export function hookStorePath(cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  return env.INTENTRY_STORE ?? findStoreUp(cwd) ?? join(cwd, ".intentry", "store.json");
}

/**
 * `--store <path>` or `--store=<path>` from the hook command's arguments, as an absolute path. For setups
 * where the agent's folder is not the project's, such as a chat whose project lives in a subfolder. A path
 * is resolved against the hook's working directory, which follows the agent's `cd`: pass an absolute one.
 */
export function storeArg(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--store") { const v = argv[i + 1]; return v && !v.startsWith("--") ? resolve(v) : undefined; }
    if (a.startsWith("--store=")) { const v = a.slice("--store=".length); return v ? resolve(v) : undefined; }
  }
  return undefined;
}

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
  const storePath = hookStorePath(input.cwd || process.cwd(), env);
  const store = loadStore(storePath);
  const lines: string[] = [];

  const err = parseError(redact(prompt).text);
  if (err) {
    const loc = err.frames[0]?.file ? ` at ${err.frames[0].file}${err.frames[0].line ? ":" + err.frames[0].line : ""}` : "";
    lines.push(`Detected ${err.language} error: ${err.errorType}: ${err.message}${loc}`);
  }

  const session = typeof input.session_id === "string" && input.session_id ? input.session_id.slice(0, 64) : hashPrompt(prompt);
  const ab = readAb(storePath);
  let log: ReturnType<typeof readAllLog> = [];
  try { log = readAllLog(storePath); } catch { /* no log yet */ }
  // #10: once the A/B test has measured effects, rules that help rank higher and rules with no benefit lower
  const effect = ab ? effectScores(abResults(log, store.items, ab)) : undefined;
  const chosen = selectContext(store.items, { query: prompt, budgetTokens: 500, pinTypes: ["constraint"], ...(effect?.size ? { effect } : {}) })
    .filter((s) => s.item.type === "constraint" || s.item.type === "decision" || s.item.type === "doc");
  // #9: with the team's consent, withhold each eligible (checked, non-critical) rule in a random share of sessions
  const withheld = chosen.filter((s) => abWithhold(ab, session, s.item)).map((s) => s.item.id);
  const sel = chosen.filter((s) => !withheld.includes(s.item.id));
  if (sel.length) {
    lines.push("Project context to respect (from Intentry):");
    for (const s of sel) lines.push(`- [${s.item.type}] ${s.item.text}${emphasis(s.item)}`);
  }
  // pre-task risk briefing (#5): rules recently broken in the files this prompt points at
  let risks: ReturnType<typeof riskBriefing> = [];
  try {
    const hints = [...promptPathHints(prompt), ...(err?.frames ?? []).map((f) => f.file).filter((f): f is string => !!f)];
    risks = riskBriefing(log, store.items, hints).filter((r) => !withheld.includes(r.item));
    for (const r of risks) lines.push(renderRisk(r));
  } catch { /* a briefing must never break the hook */ }
  if (!lines.length) {
    // nothing to show, but a session whose rules were all withheld must still be logged, or the A/B arms are biased
    if (withheld.length) logEvent(storePath, { channel: "hook", event: "inject", actor: env.INTENTRY_AGENT || "claude-code", session, withheld, promptHash: hashPrompt(prompt), promptChars: prompt.length, itemIds: [], chars: 0 }, env);
    return "";
  }
  const additionalContext = truncateToTokens(redact(lines.join("\n")).text, 600);
  logEvent(storePath, {
    channel: "hook", event: "inject", actor: env.INTENTRY_AGENT || "claude-code",
    session, ...(withheld.length ? { withheld } : {}), promptHash: hashPrompt(prompt), promptChars: prompt.length, itemIds: [...new Set([...sel.map((s) => s.item.id), ...risks.map((r) => r.item)])], chars: additionalContext.length,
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

/** Claude Code InstructionsLoaded hook (observe-only, opt-in via init --log-loads): records which rule files the agent loaded and why. */
export function recordInstructionsLoaded(input: Record<string, unknown>, env: NodeJS.ProcessEnv = process.env): void {
  if (env.INTENTRY_HOOK_DISABLE === "1") return;
  const cwd = typeof input.cwd === "string" && input.cwd ? input.cwd : process.cwd();
  const r = loadRecord(input, cwd);
  if (!r) return;
  const storePath = hookStorePath(cwd, env);
  const session = typeof input.session_id === "string" && input.session_id ? input.session_id.slice(0, 64) : undefined;
  logEvent(storePath, { channel: "hook", event: "load", actor: env.INTENTRY_AGENT || "claude-code", files: [r.file], ...(session ? { session } : {}),
    ...(r.reason ? { loadReason: r.reason } : {}), ...(r.memoryType ? { memoryType: r.memoryType } : {}), ...(r.trigger ? { trigger: r.trigger } : {}) }, env);
}

async function main() {
  try {
    // the flag beats INTENTRY_STORE; setting the variable also covers code that reads process.env directly
    const store = storeArg(process.argv.slice(2));
    if (store) process.env.INTENTRY_STORE = store;
    const raw = await readStdin();
    const input = raw.trim() ? JSON.parse(raw) : {};
    if (input?.hook_event_name === "InstructionsLoaded") { recordInstructionsLoaded(input); process.exit(0); }
    if (input?.hook_event_name === "Stop") {
      const { buildStopOutput } = await import("./stophook.js");
      const ai = process.argv.indexOf("--agent");
      const agent = ai >= 0 ? process.argv[ai + 1]?.replace(/[^\w.-]/g, "").slice(0, 32) || undefined : undefined;
      const out = buildStopOutput(input, process.env, { commands: process.argv.includes("--commands"), agent });
      if (out) process.stdout.write(out + "\n");
      process.exit(0);
    }
    const out = buildHookOutput(input);
    if (out) process.stdout.write(out + "\n");
  } catch {
    // swallow: a hook must never break the user's session
  }
  process.exit(0);
}

if (isMain(import.meta.url)) void main();
