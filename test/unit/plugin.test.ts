import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");
const json = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));

describe("Claude Code plugin bundle", () => {
  const manifest = json("plugin/.claude-plugin/plugin.json");
  const pkg = json("plugin/package.json");
  const lock = json("plugin/npm-shrinkwrap.json");
  const market = json(".claude-plugin/marketplace.json");

  it("pins one intentry version everywhere", () => {
    expect(pkg.dependencies.intentry).toBe(manifest.version);
    expect(lock.packages["node_modules/intentry"].version).toBe(manifest.version);
    expect(lock.packages[""].dependencies.intentry).toBe(manifest.version);
  });

  it("never pins a version newer than the package itself", () => {
    const num = (v: string) => v.split(".").map(Number).reduce((n, p) => n * 1000 + p, 0);
    const cmp = num(manifest.version) - num(json("package.json").version);
    expect(cmp).toBeLessThanOrEqual(0);
  });

  it("lists the plugin in the marketplace under the same name", () => {
    expect(market.owner.name).toBeTruthy();
    const entry = market.plugins.find((p: any) => p.name === manifest.name);
    expect(entry?.source).toBe("./plugin");
  });

  it("wires the hook and MCP server through the launcher", () => {
    const hook = json("plugin/hooks/hooks.json").hooks.UserPromptSubmit[0].hooks[0];
    expect(hook.command).toContain("${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs");
    expect(hook.command).toMatch(/ hook$/);
    const mcp = json("plugin/.mcp.json").mcpServers.intentry;
    expect(mcp.args).toEqual(["${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs", "mcp"]);
    expect(existsSync(join(root, "plugin/scripts/run.mjs"))).toBe(true);
  });

  it("keeps the verify skill user-run only", () => {
    const skill = readFileSync(join(root, "plugin/skills/verify/SKILL.md"), "utf8");
    expect(skill.startsWith("---\n")).toBe(true);
    expect(skill).toMatch(/^disable-model-invocation: true$/m);
  });
});
