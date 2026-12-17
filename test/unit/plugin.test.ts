import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, readdirSync, symlinkSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { liveDoctor } from "../../src/doctor.js";

const root = join(__dirname, "..", "..");
const json = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));
const num = (v: string) => v.split(/[.-]/).slice(0, 3).map(Number).reduce((n, p) => n * 1000 + p, 0);

describe("Claude Code plugin bundle", () => {
  const manifest = json("plugin/.claude-plugin/plugin.json");
  const pkg = json("plugin/package.json");
  const lock = json("plugin/npm-shrinkwrap.json");
  const market = json(".claude-plugin/marketplace.json");
  const pin: string = pkg.dependencies.intentry;

  it("pins one exact intentry version in package.json, the shrinkwrap and the docs", () => {
    expect(pin).toMatch(/^\d+\.\d+\.\d+$/);
    expect(lock.packages[""].dependencies.intentry).toBe(pin);
    expect(lock.packages["node_modules/intentry"].version).toBe(pin);
    const mds = ["plugin/README.md", ...readdirSync(join(root, "plugin", "skills")).map((s) => `plugin/skills/${s}/SKILL.md`)];
    for (const md of mds) for (const m of readFileSync(join(root, md), "utf8").matchAll(/intentry@(\d+\.\d+\.\d+)/g)) expect(`${md}: ${m[1]}`).toBe(`${md}: ${pin}`);
  });

  it("never pins a version newer than the package itself", () => {
    expect(num(pin)).toBeLessThanOrEqual(num(json("package.json").version));
  });

  it("versions the plugin on its own, as <pin>-plugin.<n>, so plugin-only fixes reach installed copies", () => {
    expect(manifest.version).toMatch(new RegExp(`^${pin.replace(/\./g, "\\.")}-plugin\\.\\d+$`));
    expect(market.plugins.find((p: any) => p.name === manifest.name)?.version).toBeUndefined(); // plugin.json is the one source
  });

  it("lists the plugin in the marketplace under the same name", () => {
    expect(market.owner.name).toBeTruthy();
    expect(market.plugins.find((p: any) => p.name === manifest.name)?.source).toBe("./plugin");
  });

  it("commits every plugin file: none of them is git-ignored", () => {
    const required = [".claude-plugin/marketplace.json", "plugin/.claude-plugin/plugin.json", "plugin/.mcp.json", "plugin/hooks/hooks.json",
      "plugin/package.json", "plugin/npm-shrinkwrap.json", "plugin/scripts/run.mjs", "plugin/skills/verify/SKILL.md"];
    for (const f of required) expect(existsSync(join(root, f)), f).toBe(true);
    const r = spawnSync("git", ["ls-files", "--others", "--ignored", "--exclude-standard", "--", "plugin", ".claude-plugin"], { cwd: root, encoding: "utf8" });
    expect(r.status).toBe(0);
    const ignored = r.stdout.split("\n").map((l) => l.trim()).filter((l) => l && !l.includes("node_modules/"));
    expect(ignored).toEqual([]);
  });

  it("wires the hook and MCP server through the launcher", () => {
    const hook = json("plugin/hooks/hooks.json").hooks.UserPromptSubmit[0].hooks[0];
    expect(hook.command).toBe('node "${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs" hook');
    const mcp = json("plugin/.mcp.json").mcpServers.intentry;
    expect(mcp.args).toEqual(["${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs", "mcp"]);
    expect(mcp.env.INTENTRY_AGENT).toBe("claude-code");
  });

  it("keeps the verify skill user-run, on the pinned copy, without command checks", () => {
    const skill = readFileSync(join(root, "plugin/skills/verify/SKILL.md"), "utf8");
    expect(skill.startsWith("---\n")).toBe(true);
    expect(skill).toMatch(/^disable-model-invocation: true$/m);
    const cmd = 'node "${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs" cli verify --no-record --no-commands';
    expect(skill).toContain(`allowed-tools: Bash(${cmd})`);
    expect(skill).toContain("`" + cmd + "`");
    expect(skill).not.toMatch(/npx/);
  });
});

describe("plugin launcher (scripts/run.mjs)", () => {
  let tmp: string, plug: string, proj: string, home: string;
  const pin = json("plugin/package.json").dependencies.intentry;
  const fake = (exitOn: string) => `
const chunks = []; process.stdin.on("data", (c) => chunks.push(c)); process.stdin.on("end", () => {
  const stdin = Buffer.concat(chunks).toString();
  process.stdout.write(JSON.stringify({ store: process.env.INTENTRY_STORE, cwd: process.cwd(), agent: process.env.INTENTRY_AGENT ?? null, args: process.argv.slice(2), stdin }));
  process.exit(stdin.includes("${exitOn}") || process.argv.includes("${exitOn}") ? 2 : 0);
}); if (process.stdin.isTTY) process.stdin.emit("end");`;

  function installFake(version: string) {
    const dir = join(plug, "node_modules", "intentry");
    mkdirSync(join(dir, "dist"), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "intentry", version }));
    for (const f of ["hook.js", "mcp.js", "cli.js"]) writeFileSync(join(dir, "dist", f), fake("EXIT2"));
  }
  function run(args: string[], opts: { input?: string; env?: Record<string, string>; base?: string } = {}) {
    const env: Record<string, string> = { ...(process.env as Record<string, string>), CLAUDE_PROJECT_DIR: proj, HOME: home, USERPROFILE: home, ...(opts.env ?? {}) };
    delete env.INTENTRY_STORE; delete env.INTENTRY_AGENT;
    if (opts.env?.INTENTRY_STORE) env.INTENTRY_STORE = opts.env.INTENTRY_STORE;
    return spawnSync(process.execPath, [join(opts.base ?? plug, "scripts", "run.mjs"), ...args], { input: opts.input ?? "", env, encoding: "utf8", timeout: 30_000 });
  }
  const hookInput = (cwd: string, prompt = "add lodash") => JSON.stringify({ prompt, cwd, session_id: "s1", hook_event_name: "UserPromptSubmit" });

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "intentry-plugin-"));
    plug = join(tmp, "plugin"); proj = join(tmp, "proj"); home = join(tmp, "home");
    for (const d of [join(plug, "scripts"), join(proj, "sub"), home]) mkdirSync(d, { recursive: true });
    copyFileSync(join(root, "plugin", "package.json"), join(plug, "package.json"));
    copyFileSync(join(root, "plugin", "scripts", "run.mjs"), join(plug, "scripts", "run.mjs"));
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  it("runs the hook in the project with the project's store, even from a subfolder", () => {
    installFake(pin);
    mkdirSync(join(proj, ".intentry"));
    const r = run(["hook"], { input: hookInput(join(proj, "sub")) });
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.store).toBe(join(proj, ".intentry", "store.json"));
    expect(realpathSync(out.cwd).toLowerCase()).toBe(realpathSync(proj).toLowerCase()); // the OS reports cwd as a real path (macOS: /private/var/...)
    expect(out.args).toEqual(["--intentry"]);
    expect(JSON.parse(out.stdin).cwd).toBe(join(proj, "sub")); // the hook's own input reaches it unchanged
  });

  it("stays silent in a project that has not opted in, and creates nothing there", () => {
    installFake(pin);
    const r = run(["hook"], { input: hookInput(proj) });
    expect([r.status, r.stdout]).toEqual([0, ""]);
    expect(existsSync(join(proj, ".intentry"))).toBe(false);
  });

  it("opts in through intentry.checks.json too", () => {
    installFake(pin);
    writeFileSync(join(proj, "intentry.checks.json"), "{}");
    expect(run(["hook"], { input: hookInput(proj) }).stdout).toContain("store");
  });

  it("stays silent in the home folder", () => {
    installFake(pin);
    mkdirSync(join(proj, ".intentry"));
    const r = run(["hook"], { input: hookInput(proj), env: { HOME: proj, USERPROFILE: proj } });
    expect([r.status, r.stdout]).toEqual([0, ""]);
  });

  it("stays silent when the project already runs Intentry's hook from .claude/settings.json", () => {
    installFake(pin);
    mkdirSync(join(proj, ".intentry"));
    mkdirSync(join(proj, ".claude"));
    writeFileSync(join(proj, ".claude", "settings.json"), JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: "npx -y -p intentry intentry-hook --intentry" }] }] } }));
    expect([run(["hook"], { input: hookInput(proj) }).stdout]).toEqual([""]);
  });

  it("fails open: a hook that exits 2 never blocks the prompt", () => {
    installFake(pin);
    mkdirSync(join(proj, ".intentry"));
    const r = run(["hook"], { input: hookInput(proj, "EXIT2") });
    expect(r.status).toBe(0);
  });

  it("never installs: without the pinned copy the hook exits 0 with one note, and mcp/cli exit 1", () => {
    mkdirSync(join(proj, ".intentry"));
    const hook = run(["hook"], { input: hookInput(proj) });
    expect([hook.status, hook.stdout]).toEqual([0, ""]);
    expect(hook.stderr).toMatch(/not installed in the plugin folder/);
    expect(hook.stderr.trim().split("\n")).toHaveLength(1);
    expect(run(["mcp"]).status).toBe(1);
    expect(run(["cli", "verify"]).status).toBe(1);
  });

  it("only trusts its own node_modules at the pinned version, not NODE_PATH or another version", () => {
    mkdirSync(join(proj, ".intentry"));
    const other = join(tmp, "elsewhere", "node_modules", "intentry");
    mkdirSync(join(other, "dist"), { recursive: true });
    writeFileSync(join(other, "package.json"), JSON.stringify({ name: "intentry", version: pin }));
    writeFileSync(join(other, "dist", "hook.js"), fake("EXIT2"));
    expect(run(["hook"], { input: hookInput(proj), env: { NODE_PATH: join(tmp, "elsewhere", "node_modules") } }).stdout).toBe("");
    installFake("0.0.1");
    const r = run(["hook"], { input: hookInput(proj) });
    expect([r.status, r.stdout]).toEqual([0, ""]);
    expect(r.stderr).toMatch(/not installed/);
  });

  it("runs the CLI as the agent, so loosening stays human-only, and passes its exit code", () => {
    installFake(pin);
    const ok = run(["cli", "verify", "--no-record"]);
    expect(ok.status).toBe(0);
    const out = JSON.parse(ok.stdout);
    expect(out.agent).toBe("claude-code");
    expect(out.args).toEqual(["verify", "--no-record"]);
    expect(out.store).toBe(join(proj, ".intentry", "store.json"));
    expect(run(["cli", "EXIT2"]).status).toBe(2);
  });

  it("still runs when started through a symlinked folder (a symlinked ~/.claude, macOS /var -> /private/var)", () => {
    const link = join(tmp, "plugin-link");
    symlinkSync(plug, link, process.platform === "win32" ? "junction" : "dir");
    const missing = run(["cli", "verify"], { base: link });
    expect([missing.status, missing.stdout]).toEqual([1, ""]); // must say the copy is missing, never exit 0 in silence
    expect(missing.stderr).toMatch(/not installed in the plugin folder/);
    installFake(pin);
    const r = run(["cli", "verify", "--no-record"], { base: link });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).args).toEqual(["verify", "--no-record"]);
    expect(JSON.parse(run(["hook"], { base: link, input: hookInput(proj), env: { INTENTRY_STORE: join(proj, ".intentry", "store.json") } }).stdout).args).toEqual(["--intentry"]);
  });

  it("keeps an INTENTRY_STORE the user set", () => {
    installFake(pin);
    const store = join(tmp, "custom", "store.json");
    expect(JSON.parse(run(["cli", "list"], { env: { INTENTRY_STORE: store } }).stdout).store).toBe(store);
  });
});

describe("doctor and the plugin", () => {
  it("counts the enabled plugin as the MCP server and hook instead of asking for init", async () => {
    const dir = mkdtempSync(join(tmpdir(), "intentry-doctor-plugin-"));
    const cfg = mkdtempSync(join(tmpdir(), "intentry-doctor-cfg-"));
    try {
      mkdirSync(join(dir, ".claude"));
      writeFileSync(join(dir, ".claude", "settings.json"), JSON.stringify({ enabledPlugins: { "intentry@intentry": true } }));
      const f = await liveDoctor(dir, join(dir, ".intentry", "store.json"), { skipClaudeCli: true, claudeConfigDir: cfg });
      const by = (n: string) => f.find((x) => x.name.startsWith(n));
      expect(by("MCP config")?.status).toBe("pass");
      expect(by("MCP config")?.detail).toMatch(/plugin intentry@intentry/);
      expect(by("Hook config")?.status).toBe("pass");
      expect(f.some((x) => x.status === "fail")).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(cfg, { recursive: true, force: true });
    }
  });
});
