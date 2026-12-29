import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface InitOptions {
  cwd: string;
  distDir: string;
  targets: ("claude" | "cursor" | "vscode" | "codex")[];
  mode: "node" | "npx";
  hook: boolean;
  /** also log which rule files Claude Code loads (InstructionsLoaded, observe-only) */
  logLoads?: boolean;
  /** also run the fast checks when Claude Code is about to stop, and hand failures back to it (A2, opt-in) */
  stopChecks?: boolean;
}
export interface InitResult { changed: string[]; unchanged: string[] }

function readJson(path: string): any {
  if (!existsSync(path)) return {};
  const raw = readFileSync(path, "utf8");
  if (!raw.trim()) return {};
  try { return JSON.parse(raw); }
  catch { throw new Error(`${path} is not valid JSON; refusing to overwrite it. Fix or remove it, then re-run.`); }
}

function writeJsonIfChanged(path: string, next: any, res: InitResult) {
  const before = existsSync(path) ? readFileSync(path, "utf8") : null;
  const after = JSON.stringify(next, null, 2) + "\n";
  if (before === after) { res.unchanged.push(path); return; }
  mkdirSync(dirname(path), { recursive: true });
  if (before !== null && !existsSync(path + ".bak")) copyFileSync(path, path + ".bak"); // one-time backup
  writeFileSync(path, after);
  res.changed.push(path);
}

/** MCP server entry. `agent` is recorded as the actor on everything that agent writes (shared ledger, #13). */
export function mcpEntry(o: Pick<InitOptions, "mode" | "distDir">, agent?: string) {
  const base = o.mode === "npx"
    ? { command: "npx", args: ["-y", "-p", "intentry", "intentry-mcp"] }
    : { command: "node", args: [join(o.distDir, "mcp.js")] };
  return agent ? { ...base, env: { INTENTRY_AGENT: agent } } : base;
}

export function hookCommand(o: Pick<InitOptions, "mode" | "distDir">): string {
  return o.mode === "npx" ? "npx -y -p intentry intentry-hook --intentry" : `node "${join(o.distDir, "hook.js")}" --intentry`;
}

export function initProject(o: InitOptions): InitResult {
  const res: InitResult = { changed: [], unchanged: [] };

  if (o.targets.includes("claude")) {
    const p = join(o.cwd, ".mcp.json");
    const j = readJson(p);
    j.mcpServers = { ...(j.mcpServers ?? {}), intentry: mcpEntry(o, "claude-code") };
    writeJsonIfChanged(p, j, res);

    if (o.hook) {
      const sp = join(o.cwd, ".claude", "settings.json");
      const s = readJson(sp);
      s.hooks = s.hooks ?? {};
      const list: any[] = Array.isArray(s.hooks.UserPromptSubmit) ? s.hooks.UserPromptSubmit : [];
      const cmd = hookCommand(o);
      const isOurs = (h: any) => typeof h?.command === "string" && h.command.includes("--intentry");
      const kept = list
        .map((g) => ({ ...g, hooks: Array.isArray(g?.hooks) ? g.hooks.filter((h: any) => !isOurs(h)) : [] }))
        .filter((g) => g.hooks.length > 0);
      kept.push({ hooks: [{ type: "command", command: cmd, timeout: 10 }] });
      s.hooks.UserPromptSubmit = kept;
      if (o.logLoads) {
        const loads: any[] = Array.isArray(s.hooks.InstructionsLoaded) ? s.hooks.InstructionsLoaded : [];
        const keptLoads = loads
          .map((g) => ({ ...g, hooks: Array.isArray(g?.hooks) ? g.hooks.filter((h: any) => !isOurs(h)) : [] }))
          .filter((g) => g.hooks.length > 0);
        keptLoads.push({ hooks: [{ type: "command", command: cmd, timeout: 10 }] });
        s.hooks.InstructionsLoaded = keptLoads;
      }
      if (o.stopChecks) {
        const stops: any[] = Array.isArray(s.hooks.Stop) ? s.hooks.Stop : [];
        const keptStops = stops
          .map((g) => ({ ...g, hooks: Array.isArray(g?.hooks) ? g.hooks.filter((h: any) => !isOurs(h)) : [] }))
          .filter((g) => g.hooks.length > 0);
        keptStops.push({ hooks: [{ type: "command", command: cmd, timeout: 60 }] });
        s.hooks.Stop = keptStops;
      }
      writeJsonIfChanged(sp, s, res);
    }
  }

  if (o.targets.includes("cursor")) {
    const p = join(o.cwd, ".cursor", "mcp.json");
    const j = readJson(p);
    j.mcpServers = { ...(j.mcpServers ?? {}), intentry: mcpEntry(o, "cursor") };
    writeJsonIfChanged(p, j, res);
  }

  if (o.targets.includes("vscode")) {
    // VS Code (GitHub Copilot agent mode) reads .vscode/mcp.json with a top-level "servers" map
    const p = join(o.cwd, ".vscode", "mcp.json");
    const j = readJson(p);
    j.servers = { ...(j.servers ?? {}), intentry: { type: "stdio", ...mcpEntry(o, "vscode") } };
    writeJsonIfChanged(p, j, res);
  }

  if (o.targets.includes("codex") && o.stopChecks) {
    // Codex reads project hooks from .codex/hooks.json (in trusted projects, after the user reviews each hook);
    // its Stop protocol matches Claude Code's, so the same hook binary answers it
    const p = join(o.cwd, ".codex", "hooks.json");
    const j = readJson(p);
    j.hooks = j.hooks ?? {};
    const isOurs = (h: any) => typeof h?.command === "string" && h.command.includes("--intentry");
    const stops: any[] = Array.isArray(j.hooks.Stop) ? j.hooks.Stop : [];
    const kept = stops
      .map((g) => ({ ...g, hooks: Array.isArray(g?.hooks) ? g.hooks.filter((h: any) => !isOurs(h)) : [] }))
      .filter((g) => g.hooks.length > 0);
    kept.push({ hooks: [{ type: "command", command: `${hookCommand(o)} --agent codex`, timeout: 60, statusMessage: "Intentry: checking your changes" }] });
    j.hooks.Stop = kept;
    writeJsonIfChanged(p, j, res);
  }

  // keep the local store out of git (it may contain project details)
  const gi = join(o.cwd, ".gitignore");
  const cur = existsSync(gi) ? readFileSync(gi, "utf8") : "";
  if (!/^\.intentry\/?\s*$/m.test(cur)) {
    writeFileSync(gi, cur + (cur && !cur.endsWith("\n") ? "\n" : "") + ".intentry/\n");
    res.changed.push(gi);
  } else res.unchanged.push(gi);

  mkdirSync(join(o.cwd, ".intentry"), { recursive: true });
  return res;
}

/** Codex reads MCP servers from the user-global ~/.codex/config.toml, which init never edits. */
export function codexInstructions(o: Pick<InitOptions, "mode" | "distDir">, opts: { stopChecks?: boolean } = {}): string {
  const e = mcpEntry(o, "codex");
  const stop = opts.stopChecks ? [
    "",
    "Codex Stop hook: written to .codex/hooks.json in this project. Codex loads project hooks only when you trust",
    "the project, and runs a hook only after you review it: open Codex here, run /hooks and trust the Intentry hook.",
    "Codex has no limit of its own on Stop continuations; Intentry stops asking after 2 rounds.",
  ] : [];
  return [
    "Codex: add this to ~/.codex/config.toml yourself (Intentry does not edit user-global files):",
    "",
    "[mcp_servers.intentry]",
    `command = ${JSON.stringify(e.command)}`,
    `args = ${JSON.stringify(e.args)}`,
    "env = { INTENTRY_AGENT = \"codex\" }",
    "",
    "Codex also reads AGENTS.md: run `intentry export` to keep the managed rules block there current.",
    ...stop,
  ].join("\n");
}
