import { isMain } from "./ismain.js";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  addItem, compile, defaultStorePath, loadStore, parseError, providerFromEnv, redact, renderManagedBlock,
  renderRescueBrief, saveStore, selectContext, summarizeChat, type CompileOutput,
} from "./core/index.js";

const msg = z.object({ role: z.enum(["user", "assistant", "system"]), text: z.string().max(200_000) });
const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (e: unknown) => ({ isError: true, content: [{ type: "text" as const, text: `intentry error: ${(e as Error).message}` }] });

function formatOutput(o: CompileOutput): string {
  if (!o.suggest) return `No suggestion (gate: ${o.gateReason}).`;
  const lines = [`mode: ${o.mode} | source: ${o.source} | redacted: ${o.redaction.total}`];
  if (o.parsedError) lines.push(`detected error: ${o.parsedError.language} ${o.parsedError.errorType}: ${o.parsedError.message}`);
  if (o.clarify.needed) lines.push("clarify first:", ...o.clarify.questions.map((q) => `  ? ${q}`));
  o.options.forEach((opt) => lines.push("", `--- option ${opt.rank} (${opt.strategy}) ---`, opt.text));
  if (o.warnings.length) lines.push("", "warnings:", ...o.warnings.map((w) => `  ! ${w}`));
  return lines.join("\n");
}

export function buildServer(opts: { storePath?: string } = {}): McpServer {
  const storePath = opts.storePath ?? defaultStorePath();
  const server = new McpServer({ name: "intentry", version: "0.1.1" });

  server.registerTool(
    "intentry_brief",
    {
      title: "Compile a brief / next prompt",
      description: "Given the user's draft, optional chat messages and optional error text, return up to 3 strategically different ready-to-send prompts built from project constraints, decisions and relevant context. Secrets are redacted.",
      inputSchema: z.object({
              draft: z.string().max(50_000).optional(),
              error_text: z.string().max(200_000).optional(),
              messages: z.array(msg).max(200).optional(),
              mode: z.enum(["next", "error", "spec", "rescue"]).optional(),
            }),
    },
    async (a) => {
      try {
        const store = loadStore(storePath);
        const out = await compile({ draft: a.draft, errorText: a.error_text, messages: a.messages, mode: a.mode, items: store.items }, { provider: providerFromEnv(), trigger: "user_initiated" });
        return text(formatOutput(out));
      } catch (e) { return fail(e); }
    },
  );

  server.registerTool(
    "intentry_rescue",
    {
      title: "Fresh-start brief for a derailed chat",
      description: "Summarize a long or looping conversation into a clean restart brief (goal, decisions, constraints, failed attempts, open question). Deterministic, no LLM call.",
      inputSchema: z.object({ messages: z.array(msg).min(1).max(500) }),
    },
    async (a) => {
      try { return text(renderRescueBrief(summarizeChat(a.messages))); } catch (e) { return fail(e); }
    },
  );

  server.registerTool(
    "intentry_error_analyze",
    {
      title: "Parse an error / stack trace",
      description: "Detect language, error type, message and top stack frames from raw error text (Python, JS/Node, TypeScript, Java, Rust, Go, C/C++, npm, pip, SQL).",
      inputSchema: z.object({ error_text: z.string().max(200_000) }),
    },
    async (a) => {
      try {
        const e = parseError(redact(a.error_text).text);
        return text(e ? JSON.stringify({ language: e.language, errorType: e.errorType, message: e.message, frames: e.frames }, null, 2) : "No recognizable error format.");
      } catch (e) { return fail(e); }
    },
  );

  server.registerTool(
    "intentry_remember",
    {
      title: "Remember a project constraint/decision",
      description: "Store a durable constraint (e.g. 'no new dependencies') or decision (e.g. 'we use Postgres') for this project. Near-duplicates supersede older entries. Text is redacted before saving.",
      inputSchema: z.object({ type: z.enum(["constraint", "decision", "doc"]), text: z.string().min(3).max(2000) }),
    },
    async (a) => {
      try {
        const store = loadStore(storePath);
        const item = addItem(store, { type: a.type, text: a.text, source: "mcp" });
        saveStore(storePath, store);
        return text(`saved ${item.type} ${item.id}${item.supersedes ? ` (supersedes ${item.supersedes})` : ""}`);
      } catch (e) { return fail(e); }
    },
  );

  server.registerTool(
    "intentry_context_search",
    {
      title: "Search stored project context",
      description: "Return the most relevant stored constraints/decisions/docs for a query within a token budget.",
      inputSchema: z.object({ query: z.string().min(1).max(5000), token_budget: z.number().int().min(100).max(8000).optional() }),
    },
    async (a) => {
      try {
        const store = loadStore(storePath);
        const sel = selectContext(store.items, { query: a.query, budgetTokens: a.token_budget ?? 800 });
        return text(sel.length ? sel.map((s) => `[${s.item.type}] ${s.item.text}`).join("\n") : "No relevant stored context.");
      } catch (e) { return fail(e); }
    },
  );

  server.registerTool(
    "intentry_export_agents_md",
    {
      title: "Render the AGENTS.md / CLAUDE.md managed block",
      description: "Return the markdown block (constraints + decisions) that `intentry export` writes into AGENTS.md / CLAUDE.md. Read-only: does not write files.",
      inputSchema: z.object({}),
    },
    async () => {
      try { return text(renderManagedBlock(loadStore(storePath).items)); } catch (e) { return fail(e); }
    },
  );

  return server;
}

async function main() {
  const server = buildServer();
  await server.connect(new StdioServerTransport());
  console.error("[intentry-mcp] ready (stdio)"); // stderr only: stdout is the protocol channel
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error("[intentry-mcp] fatal:", e); process.exit(1); });
}
