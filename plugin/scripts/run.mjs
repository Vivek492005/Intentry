#!/usr/bin/env node
// Launcher for the Intentry Claude Code plugin.
//
//   run.mjs hook          the UserPromptSubmit hook (hooks/hooks.json)
//   run.mjs mcp           the stdio MCP server (.mcp.json)
//   run.mjs cli <args>    the intentry CLI, for the /intentry:verify skill
//   run.mjs repair        reinstall the pinned copy into the plugin folder (run by a person)
//
// It only runs the copy of intentry that Claude Code installed into this plugin's own
// node_modules (from package.json + npm-shrinkwrap.json), and only at the pinned version.
// It never installs anything on its own: a cold install takes longer than the hook timeout,
// and an install killed halfway breaks npm's cache for every later run.
//
// Every entry runs in the project folder (CLAUDE_PROJECT_DIR) with the rules store pinned to
// <project>/.intentry/store.json, so the hook, the MCP server and the CLI read the same store
// even after the session moves into a subfolder.
//
// The hook fails open: it always exits 0, and it stays silent when
//   - the project has not opted in (no .intentry/ folder and no intentry.checks.json),
//   - the project folder is the home folder,
//   - the project already runs Intentry's own hook from .claude/settings.json (intentry init),
//   - the pinned copy is missing.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ENTRY = { hook: ["dist/hook.js", ["--intentry"]], mcp: ["dist/mcp.js", []], cli: ["dist/cli.js", []] };

export const pluginRoot = dirname(dirname(fileURLToPath(import.meta.url)));

export function pinnedVersion(root = pluginRoot) {
  return JSON.parse(readFileSync(join(root, "package.json"), "utf8")).dependencies.intentry;
}

/** The pinned copy in this plugin's own node_modules, or null. Never looks in parent folders or NODE_PATH. */
export function localCopy(root = pluginRoot) {
  const dir = join(root, "node_modules", "intentry");
  try {
    const v = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version;
    return v === pinnedVersion(root) ? dir : null;
  } catch {
    return null;
  }
}

const sameDir = (a, b) => {
  const norm = (p) => resolve(p).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
};

const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

export function projectDir(env = process.env, inputCwd) {
  const d = env.CLAUDE_PROJECT_DIR;
  if (d && isDir(d)) return d;
  if (inputCwd && isDir(inputCwd)) return inputCwd;
  return process.cwd();
}

export function optedIn(dir, env = process.env) {
  if (env.INTENTRY_STORE) return true;
  return isDir(join(dir, ".intentry")) || existsSync(join(dir, "intentry.checks.json"));
}

/** True when the project's own Claude settings already run Intentry's hook (written by `intentry init --claude`). */
export function hasInitHook(dir) {
  for (const f of ["settings.json", "settings.local.json"]) {
    try {
      const s = JSON.parse(readFileSync(join(dir, ".claude", f), "utf8"));
      const groups = Array.isArray(s?.hooks?.UserPromptSubmit) ? s.hooks.UserPromptSubmit : [];
      if (groups.some((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => typeof h?.command === "string" && h.command.includes("--intentry")))) return true;
    } catch { /* missing or invalid: not ours */ }
  }
  return false;
}

/** Why the hook should stay silent in this project, or null to run it. */
export function hookSkipReason(dir, env = process.env, home = homedir()) {
  if (sameDir(dir, home)) return "home";
  if (!optedIn(dir, env)) return "not-opted-in";
  if (hasInitHook(dir)) return "init-hook";
  return null;
}

function childEnv(dir, which, env = process.env) {
  const out = { ...env };
  if (!out.INTENTRY_STORE) out.INTENTRY_STORE = join(dir, ".intentry", "store.json");
  if (which === "cli" && !out.INTENTRY_AGENT) out.INTENTRY_AGENT = "claude-code"; // the skill's commands are the model's: loosening stays human-only
  return out;
}

const note = (msg) => process.stderr.write(`intentry plugin: ${msg}\n`);
const missingCopy = () =>
  `intentry ${pinnedVersion()} is not installed in the plugin folder. Run \`claude plugin update intentry@intentry\`, ` +
  `or reinstall it with \`node "${join(pluginRoot, "scripts", "run.mjs")}" repair\`.`;

function readStdin() {
  return new Promise((res) => {
    const chunks = [];
    process.stdin.on("data", (c) => chunks.push(c));
    process.stdin.on("end", () => res(Buffer.concat(chunks)));
    process.stdin.on("error", () => res(Buffer.concat(chunks)));
  });
}

async function runHook() {
  const input = await readStdin();
  let inputCwd;
  try { inputCwd = JSON.parse(input.toString("utf8") || "{}").cwd; } catch { /* not JSON: let the hook ignore it */ }
  const dir = projectDir(process.env, typeof inputCwd === "string" ? inputCwd : undefined);
  if (hookSkipReason(dir)) return 0;
  const copy = localCopy();
  if (!copy) { note(missingCopy()); return 0; }
  return await new Promise((res) => {
    const child = spawn(process.execPath, [join(copy, ENTRY.hook[0]), ...ENTRY.hook[1]], { cwd: dir, env: childEnv(dir, "hook"), stdio: ["pipe", "inherit", "inherit"] });
    child.on("error", (e) => { note(`could not start the hook: ${e.message}`); res(0); });
    child.on("exit", () => res(0)); // fail open: never block or fail the user's prompt
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

function runPassthrough(which, args) {
  const dir = projectDir();
  const copy = localCopy();
  if (!copy) { note(missingCopy()); return Promise.resolve(1); }
  const [file, extra] = ENTRY[which];
  return new Promise((res) => {
    const child = spawn(process.execPath, [join(copy, file), ...extra, ...args], { cwd: dir, env: childEnv(dir, which), stdio: "inherit" });
    for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => child.kill(s));
    child.on("error", (e) => { note(`could not start ${which}: ${e.message}`); res(1); });
    child.on("exit", (code, signal) => res(signal ? 1 : code ?? 0));
  });
}

/** Reinstall the pinned copy with npm, from the public registry, without install scripts. Only ever run by a person. */
function repair() {
  const npmCli = join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  const [cmd, pre] = existsSync(npmCli) ? [process.execPath, [npmCli]] : ["npm", []];
  const r = spawnSync(cmd, [...pre, "ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], {
    cwd: pluginRoot, stdio: "inherit", env: { ...process.env, npm_config_registry: "https://registry.npmjs.org/" },
  });
  if (r.status !== 0) { note("repair failed; see npm's output above."); return 1; }
  if (!localCopy()) { note(`npm finished, but intentry ${pinnedVersion()} is still missing.`); return 1; }
  process.stdout.write(`intentry ${pinnedVersion()} is installed in ${pluginRoot}\n`);
  return 0;
}

async function main(argv) {
  const which = argv[0];
  if (which === "hook") return runHook();
  if (which === "mcp" || which === "cli") return runPassthrough(which, argv.slice(1));
  if (which === "repair") return repair();
  process.stderr.write("usage: run.mjs hook | mcp | cli <args> | repair\n");
  return 2;
}

/** True when this file is the process entry point. Node gives import.meta.url as the real path but leaves
 *  argv[1] as typed, so compare real paths: otherwise a symlinked folder on the way (a symlinked ~/.claude,
 *  macOS /var -> /private/var) makes the launcher exit 0 without doing anything. Same check as src/ismain.ts. */
function isMain() {
  if (!process.argv[1]) return false;
  try { return sameDir(realpathSync(process.argv[1]), realpathSync(fileURLToPath(import.meta.url))); }
  catch { return false; }
}

if (isMain()) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    note(String(e?.message ?? e));
    process.exit(process.argv[2] === "hook" ? 0 : 1);
  });
}
