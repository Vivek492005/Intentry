import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { loadStore } from "./core/index.js";
import { readLog } from "./sessionlog.js";

/**
 * `intentry doctor --live` (#1): checks the integration the way Claude Code will use it,
 * using the project's real config files rather than assumptions.
 */

export type Status = "pass" | "fail" | "warn" | "skip";
export interface Finding { name: string; status: Status; detail: string }

function readJson(p: string): any {
  try { return JSON.parse(readFileSync(p, "utf8")); } catch { return undefined; }
}

/**
 * The Intentry Claude Code plugin, if it is enabled for this project: in the project's
 * .claude/settings(.local).json or in the user's Claude settings. Read-only.
 */
export function intentryPlugin(cwd: string, claudeConfigDir: string = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude")): { key: string; file: string } | undefined {
  const files = [join(cwd, ".claude", "settings.local.json"), join(cwd, ".claude", "settings.json"), join(claudeConfigDir, "settings.json")];
  for (const file of files) {
    const enabled = readJson(file)?.enabledPlugins;
    if (!enabled || typeof enabled !== "object") continue;
    const key = Object.keys(enabled).find((k) => /^intentry@/.test(k) && enabled[k] === true);
    if (key) return { key, file };
  }
  return undefined;
}

export async function liveDoctor(cwd: string, storePath: string, opts: { now?: Date; skipClaudeCli?: boolean; claudeConfigDir?: string } = {}): Promise<Finding[]> {
  const out: Finding[] = [];
  const now = opts.now ?? new Date();
  const plugin = intentryPlugin(cwd, opts.claudeConfigDir);

  // 1) .mcp.json entry
  const mcpCfg = readJson(join(cwd, ".mcp.json"));
  const entry = mcpCfg?.mcpServers?.intentry;
  if (!entry && plugin) out.push({ name: "MCP config (.mcp.json)", status: "pass", detail: `provided by the Claude Code plugin ${plugin.key} (enabled in ${plugin.file})` });
  else if (!entry) out.push({ name: "MCP config (.mcp.json)", status: "fail", detail: "no 'intentry' server; run `intentry init --claude` or install the Claude Code plugin" });
  else {
    const target = entry.command === "node" ? entry.args?.[0] : undefined;
    if (target && !existsSync(target)) out.push({ name: "MCP config (.mcp.json)", status: "fail", detail: `points to missing file ${target}; re-run init` });
    else out.push({ name: "MCP config (.mcp.json)", status: "pass", detail: `${entry.command} ${(entry.args ?? []).join(" ")}` });
  }

  // 2) hook entry
  const settings = readJson(join(cwd, ".claude", "settings.json"));
  const hookCmd: string | undefined = (settings?.hooks?.UserPromptSubmit ?? [])
    .flatMap((g: any) => (Array.isArray(g?.hooks) ? g.hooks : []))
    .map((h: any) => h?.command)
    .find((c: unknown) => typeof c === "string" && c.includes("--intentry"));
  out.push(hookCmd
    ? { name: "Hook config (.claude/settings.json)", status: "pass", detail: plugin ? `${hookCmd} (the plugin's hook stays silent here, so rules are added once)` : hookCmd }
    : plugin
      ? { name: "Hook config (.claude/settings.json)", status: "pass", detail: `provided by the Claude Code plugin ${plugin.key}; it runs once the project has a .intentry/ folder or intentry.checks.json` }
      : { name: "Hook config (.claude/settings.json)", status: "warn", detail: "no Intentry UserPromptSubmit hook (fine if you only use MCP)" });

  // 3) run the hook exactly as configured, with a probe prompt that should match a stored rule
  if (hookCmd) {
    const store = loadStore(storePath);
    const probe = store.items.find((i) => i.type === "constraint" && i.status !== "pending")?.text ?? "intentry doctor probe";
    const r = spawnSync(hookCmd, { cwd, shell: true, input: JSON.stringify({ prompt: probe, cwd }), encoding: "utf8", timeout: 15_000, env: { ...process.env, INTENTRY_LOG: "0" } });
    if (r.status !== 0) out.push({ name: "Hook runs", status: "fail", detail: `exit ${r.status ?? "timeout"}: ${(r.stderr || r.error?.message || "").slice(0, 200)}` });
    else if (!r.stdout.trim()) out.push({ name: "Hook runs", status: store.items.length ? "warn" : "pass", detail: store.items.length ? "ran, but added no context for a prompt matching a stored rule" : "ran (store is empty, so nothing to add yet)" });
    else {
      try {
        const j = JSON.parse(r.stdout);
        const ok = j?.hookSpecificOutput?.hookEventName === "UserPromptSubmit" && typeof j.hookSpecificOutput.additionalContext === "string";
        out.push({ name: "Hook runs", status: ok ? "pass" : "fail", detail: ok ? `adds ${j.hookSpecificOutput.additionalContext.length} chars of context` : "unexpected output shape" });
      } catch { out.push({ name: "Hook runs", status: "fail", detail: "printed something that is not JSON (Claude Code would ignore it)" }); }
    }
  }

  // 4) start the MCP server as configured and list its tools
  if (entry) {
    const client = new Client({ name: "intentry-doctor", version: "0" });
    const transport = new StdioClientTransport({ command: entry.command, args: entry.args ?? [], cwd, env: { ...(process.env as Record<string, string>), ...(entry.env ?? {}), INTENTRY_LOG: "0" }, stderr: "ignore" });
    try {
      await withTimeout(client.connect(transport), 20_000);
      const tools = (await withTimeout(client.listTools(), 10_000)).tools.map((t) => t.name);
      out.push({ name: "MCP server starts", status: tools.includes("intentry_brief") ? "pass" : "fail", detail: `${tools.length} tools` });
    } catch (e) {
      out.push({ name: "MCP server starts", status: "fail", detail: (e as Error).message.slice(0, 200) });
    } finally {
      await client.close().catch(() => {});
    }
  }

  // 5) ask Claude Code itself, if its CLI is installed
  if (!opts.skipClaudeCli) {
    const r = spawnSync("claude mcp list", { cwd, shell: true, encoding: "utf8", timeout: 30_000 });
    if (r.error || r.status === 127 || /not (found|recognized)/i.test(r.stderr ?? "")) out.push({ name: "Claude Code sees the server", status: "skip", detail: "claude CLI not found on PATH" });
    else {
      const line = (r.stdout ?? "").split("\n").find((l) => /intentry/i.test(l));
      out.push(line
        ? { name: "Claude Code sees the server", status: /fail|error|✗/i.test(line) ? "fail" : "pass", detail: line.trim() }
        : { name: "Claude Code sees the server", status: "warn", detail: "`claude mcp list` does not list intentry; you may need to approve the project server in Claude Code" });
    }
  }

  // 6) proof of real use: has Claude Code actually called the hook recently?
  const last = readLog(storePath, 500).filter((e) => e.channel === "hook" && e.event === "inject").pop();
  if (!last) out.push({ name: "Hook used in a real session", status: "warn", detail: "no hook call recorded yet: open Claude Code here, send a prompt related to a stored rule, then re-run" });
  else {
    const mins = Math.round((now.getTime() - new Date(last.at).getTime()) / 60_000);
    out.push({ name: "Hook used in a real session", status: "pass", detail: `last injection ${mins} min ago (${last.itemIds?.length ?? 0} items, ${last.chars ?? 0} chars)` });
  }
  return out;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out after ${ms / 1000}s`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export function renderFindings(fs: Finding[]): string {
  const tag = { pass: "PASS", fail: "FAIL", warn: "WARN", skip: "SKIP" } as const;
  return fs.map((f) => `${tag[f.status]}  ${f.name}  (${f.detail})`).join("\n");
}
