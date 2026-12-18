// Intentry in a chat app: for each user message, pick the rules that fit and send them to the model.
//
// Copy this folder into your Node app (Node 22 or newer), then:
//   npm install intentry@0.9.0 @anthropic-ai/sdk
//
// buildHookOutput and the core helpers below are Intentry internals, not a documented API.
// Keep the intentry version pinned and re-test when you upgrade.
import { buildHookOutput } from "intentry/dist/hook.js";
import { loadStore, defaultStorePath, isUsable, emphasis, redact } from "intentry/dist/core/index.js";

const RULE_TYPES = new Set(["constraint", "decision", "doc"]);
const HEADER = "Project context to respect (from Intentry):"; // the same header the hook writes

/** Where the rules live: $INTENTRY_STORE, or .intentry/store.json under the current folder. */
export function storePath() {
  return process.env.INTENTRY_STORE ?? defaultStorePath(process.cwd());
}

/** The rules Intentry picks for this message, as its Claude Code hook would send them ("" if none). */
export function intentryRules(text, sessionId = "chat") {
  const out = buildHookOutput({ prompt: text, cwd: process.cwd(), session_id: String(sessionId) });
  return out ? JSON.parse(out).hookSpecificOutput.additionalContext : "";
}

/** Every usable rule in the same format: the "paste all the rules into the prompt" baseline. */
export function allRules() {
  const items = loadStore(storePath()).items.filter((i) => isUsable(i) && RULE_TYPES.has(i.type));
  if (!items.length) return "";
  return redact([HEADER, ...items.map((i) => `- [${i.type}] ${i.text}${emphasis(i)}`)].join("\n")).text;
}

/** No rules at all. */
export const noRules = () => "";

/** How many rules a rules text carries. */
export const countRules = (rules) => rules.split("\n").filter((l) => l.startsWith("- [")).length;

/**
 * A chat that keeps one history per user. Each turn sends the user's message, then this turn's rules
 * as a system message, so the earlier turns stay the same from one request to the next.
 *   callModel: ({ system, messages }) => Promise<{ content, text, stopReason, inputTokens, outputTokens }>
 *   rules:     (text, userId) => string   (intentryRules, allRules or noRules)
 */
export function createChat({ callModel, systemPrompt, rules = intentryRules }) {
  const histories = new Map();
  return {
    async send(userId, text) {
      const history = histories.get(userId) ?? [];
      const t0 = performance.now();
      const turnRules = rules(text, userId);
      const rulesMs = performance.now() - t0;
      const turn = [{ role: "user", content: text }, ...(turnRules ? [{ role: "system", content: turnRules }] : [])];
      const t1 = performance.now();
      const res = await callModel({ system: systemPrompt, messages: [...history, ...turn] });
      const modelMs = performance.now() - t1;
      // keep the turn only when the model answered: after a refusal or an error the history is unchanged
      if (res.stopReason !== "refusal") histories.set(userId, [...history, ...turn, { role: "assistant", content: res.content }]);
      return { ...res, rules: turnRules, rulesMs: Math.round(rulesMs * 10) / 10, modelMs: Math.round(modelMs) };
    },
    history: (userId) => histories.get(userId) ?? [],
  };
}

/** Claude through the official SDK (credentials: `ant auth login`, or ANTHROPIC_API_KEY). Not free: every call is billed. */
export function claudeModel({ model = "claude-opus-5-5", effort = "medium" } = {}) {
  let client;
  return async ({ system, messages }) => {
    if (!client) {
      const { default: Anthropic } = await import("@anthropic-ai/sdk");
      client = new Anthropic();
    }
    const res = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      output_config: { effort }, // "low" is often enough for chat; measure before you change it
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: [{ model: "claude-opus-4-8" }], // if the model declines, Claude Opus 4.8 retries the same request
      system,
      messages,
    });
    const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    return { content: res.content, text, stopReason: res.stop_reason, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };
  };
}

/** Offline stand-in: no network and no cost. It reports what it was sent, so you can test the wiring. */
export function fakeModel() {
  return async ({ system, messages }) => {
    const last = messages.at(-1);
    const rules = last?.role === "system" ? last.content : "";
    const user = messages.filter((m) => m.role === "user").at(-1)?.content ?? "";
    const text = `[fake model] got ${countRules(rules)} rule(s) and ${messages.length} message(s); you said: ${user.slice(0, 60)}`;
    const chars = system.length + messages.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : JSON.stringify(m.content).length), 0);
    return { content: [{ type: "text", text }], text, stopReason: "end_turn", inputTokens: Math.ceil(chars / 4), outputTokens: Math.ceil(text.length / 4) };
  };
}
