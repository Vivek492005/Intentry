import { isMain } from "./ismain.js";
import { parseArgs } from "node:util";
import { existsSync, readFileSync, writeFileSync, accessSync, constants, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  addFeedback, addItem, compile, defaultStorePath, loadStore, parseError, providerFromEnv, redact,
  renderManagedBlock, renderRescueBrief, saveStore, selectContext, summarizeChat, upsertManagedBlock,
  type ChatMessage, type CompileOutput,
} from "./core/index.js";
import { initProject } from "./init.js";

const HELP = `intentry: context-aware brief compiler

Usage:
  intentry brief   [--draft "..."] [--error-file F | --error "..."] [--chat-file F.json] [--mode next|error|spec|rescue] [--json]
  intentry rescue  --chat-file F.json
  intentry error   (--error-file F | --error "...")
  intentry remember --type constraint|decision|doc "text"
  intentry search  "query" [--budget 800]
  intentry export  [--file AGENTS.md]      write/update the managed block
  intentry feedback --action accepted|edited|rejected|ignored [--outcome solved|not_solved]
  intentry init    [--claude] [--cursor] [--no-hook] [--npx]
  intentry doctor

Env: INTENTRY_PROVIDER=none|openai|anthropic|ollama  INTENTRY_MODEL  INTENTRY_BASE_URL  INTENTRY_API_KEY  INTENTRY_STORE
Chat file: JSON array of {"role":"user|assistant","text":"..."}.`;

function readText(path: string): string {
  if (!existsSync(path)) throw new Error(`file not found: ${path}`);
  return readFileSync(path, "utf8");
}
function readChat(path: string): ChatMessage[] {
  const j = JSON.parse(readText(path));
  if (!Array.isArray(j)) throw new Error("chat file must be a JSON array");
  return j.map((m: any, i: number) => {
    if (!m || typeof m.text !== "string" || !["user", "assistant", "system"].includes(m.role)) throw new Error(`chat[${i}] needs {role, text}`);
    return { role: m.role, text: m.text } as ChatMessage;
  });
}
function show(o: CompileOutput): string {
  if (!o.suggest) return `No suggestion (gate: ${o.gateReason}).`;
  const out = [`# mode=${o.mode} source=${o.source} redacted=${o.redaction.total}`];
  if (o.parsedError) out.push(`# detected: ${o.parsedError.language} ${o.parsedError.errorType}: ${o.parsedError.message}`);
  if (o.clarify.needed) out.push("# clarify first:", ...o.clarify.questions.map((q) => `#   ? ${q}`));
  for (const opt of o.options) out.push("", `===== option ${opt.rank}: ${opt.strategy} =====`, opt.text);
  for (const w of o.warnings) out.push(`# warning: ${w}`);
  return out.join("\n");
}

export async function run(argv: string[], io: { out: (s: string) => void; err: (s: string) => void } = { out: (s) => console.log(s), err: (s) => console.error(s) }): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      draft: { type: "string" }, error: { type: "string" }, "error-file": { type: "string" }, "chat-file": { type: "string" },
      mode: { type: "string" }, json: { type: "boolean" }, type: { type: "string" }, budget: { type: "string" }, file: { type: "string" },
      action: { type: "string" }, outcome: { type: "string" }, claude: { type: "boolean" }, cursor: { type: "boolean" },
      "no-hook": { type: "boolean" }, npx: { type: "boolean" }, help: { type: "boolean", short: "h" },
    },
  });
  const [cmd, ...rest] = positionals;
  if (!cmd || values.help || cmd === "help") { io.out(HELP); return 0; }
  const storePath = defaultStorePath();

  try {
    switch (cmd) {
      case "brief": {
        const errorText = values.error ?? (values["error-file"] ? readText(values["error-file"]) : undefined);
        const messages = values["chat-file"] ? readChat(values["chat-file"]) : undefined;
        const mode = values.mode as any;
        if (mode && !["next", "error", "spec", "rescue"].includes(mode)) throw new Error("--mode must be next|error|spec|rescue");
        const out = await compile({ draft: values.draft ?? rest.join(" "), errorText, messages, mode, items: loadStore(storePath).items }, { provider: providerFromEnv(), trigger: "user_initiated" });
        io.out(values.json ? JSON.stringify(out, null, 2) : show(out));
        return 0;
      }
      case "rescue": {
        if (!values["chat-file"]) throw new Error("--chat-file is required");
        io.out(renderRescueBrief(summarizeChat(readChat(values["chat-file"]))));
        return 0;
      }
      case "error": {
        if (values.error === undefined && !values["error-file"]) {
          throw new Error(values.file ? "the error command takes --error-file, not --file" : "--error or --error-file is required");
        }
        const t = values.error ?? readText(values["error-file"]!);
        const e = parseError(redact(t).text);
        io.out(e ? JSON.stringify({ language: e.language, errorType: e.errorType, message: e.message, frames: e.frames }, null, 2) : "No recognizable error format.");
        return e ? 0 : 2;
      }
      case "remember": {
        const type = values.type as any;
        if (!["constraint", "decision", "doc"].includes(type)) throw new Error("--type must be constraint|decision|doc");
        const text = rest.join(" ").trim();
        if (!text) throw new Error("missing text");
        const store = loadStore(storePath);
        const item = addItem(store, { type, text, source: "cli" });
        saveStore(storePath, store);
        io.out(`saved ${item.type} ${item.id}${item.supersedes ? ` (supersedes ${item.supersedes})` : ""}`);
        return 0;
      }
      case "search": {
        const q = rest.join(" ").trim();
        if (!q) throw new Error("missing query");
        const budget = values.budget ? Number(values.budget) : 800;
        if (!Number.isFinite(budget) || budget < 50) throw new Error("--budget must be a number >= 50");
        const sel = selectContext(loadStore(storePath).items, { query: q, budgetTokens: budget });
        io.out(sel.length ? sel.map((s) => `[${s.item.type}] ${s.item.text}`).join("\n") : "No relevant stored context.");
        return 0;
      }
      case "export": {
        const file = resolve(values.file ?? "AGENTS.md");
        const existing = existsSync(file) ? readFileSync(file, "utf8") : "";
        writeFileSync(file, upsertManagedBlock(existing, renderManagedBlock(loadStore(storePath).items)));
        io.out(`updated ${file}`);
        return 0;
      }
      case "feedback": {
        const a = values.action as any;
        if (!["accepted", "edited", "rejected", "ignored"].includes(a)) throw new Error("--action must be accepted|edited|rejected|ignored");
        const store = loadStore(storePath);
        addFeedback(store, { action: a, outcome: values.outcome as any });
        saveStore(storePath, store);
        io.out("feedback recorded");
        return 0;
      }
      case "init": {
        const distDir = dirname(fileURLToPath(import.meta.url));
        const targets: ("claude" | "cursor")[] = [];
        if (values.claude || !values.cursor) targets.push("claude");
        if (values.cursor) targets.push("cursor");
        const r = initProject({ cwd: process.cwd(), distDir, targets, mode: values.npx ? "npx" : "node", hook: !values["no-hook"] });
        for (const c of r.changed) io.out(`updated  ${c}`);
        for (const u of r.unchanged) io.out(`ok       ${u} (already up to date)`);
        io.out("\nNext: restart your agent, then run /mcp (Claude Code) to confirm 'intentry' is connected.");
        return 0;
      }
      case "doctor": {
        const checks: [string, boolean, string][] = [];
        const major = Number(process.versions.node.split(".")[0]);
        checks.push(["node >= 20", major >= 20, `found ${process.versions.node}`]);
        const here = dirname(fileURLToPath(import.meta.url));
        for (const f of ["mcp.js", "hook.js", "cli.js"]) checks.push([`dist/${f} present`, existsSync(join(here, f)), join(here, f)]);
        try { mkdirSync(dirname(storePath), { recursive: true }); accessSync(dirname(storePath), constants.W_OK); checks.push(["store dir writable", true, storePath]); }
        catch (e) { checks.push(["store dir writable", false, (e as Error).message]); }
        try { const p = providerFromEnv(); checks.push(["LLM provider config", true, p ? p.name : "none (template mode, fully offline)"]); }
        catch (e) { checks.push(["LLM provider config", false, (e as Error).message]); }
        for (const [n, ok, d] of checks) io.out(`${ok ? "PASS" : "FAIL"}  ${n}  (${d})`);
        return checks.every((c) => c[1]) ? 0 : 1;
      }
      default:
        io.err(`unknown command: ${cmd}\n\n${HELP}`);
        return 64;
    }
  } catch (e) {
    io.err(`error: ${(e as Error).message}`);
    return 1;
  }
}

if (isMain(import.meta.url)) {
  run(process.argv.slice(2)).then((c) => process.exit(c));
}
