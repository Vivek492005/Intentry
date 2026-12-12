import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface InitOptions {
  cwd: string;
  distDir: string;
  targets: ("claude" | "cursor")[];
  mode: "node" | "npx";
  hook: boolean;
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

export function mcpEntry(o: Pick<InitOptions, "mode" | "distDir">) {
  return o.mode === "npx"
    ? { command: "npx", args: ["-y", "-p", "intentry", "intentry-mcp"] }
    : { command: "node", args: [join(o.distDir, "mcp.js")] };
}

export function hookCommand(o: Pick<InitOptions, "mode" | "distDir">): string {
  return o.mode === "npx" ? "npx -y -p intentry intentry-hook --intentry" : `node "${join(o.distDir, "hook.js")}" --intentry`;
}

export function initProject(o: InitOptions): InitResult {
  const res: InitResult = { changed: [], unchanged: [] };

  if (o.targets.includes("claude")) {
    const p = join(o.cwd, ".mcp.json");
    const j = readJson(p);
    j.mcpServers = { ...(j.mcpServers ?? {}), intentry: mcpEntry(o) };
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
      writeJsonIfChanged(sp, s, res);
    }
  }

  if (o.targets.includes("cursor")) {
    const p = join(o.cwd, ".cursor", "mcp.json");
    const j = readJson(p);
    j.mcpServers = { ...(j.mcpServers ?? {}), intentry: mcpEntry(o) };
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
