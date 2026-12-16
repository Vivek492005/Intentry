#!/usr/bin/env node
// Launcher for the Intentry Claude Code plugin.
// Runs the intentry hook or MCP server from the copy Claude Code installed next to the plugin
// (node_modules, from package.json + npm-shrinkwrap.json). If that copy is missing, it falls back
// to the same pinned version through npx. The child runs in the project folder, so the rules
// store (.intentry/) is the project's, wherever Claude Code started the process.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ENTRY = { hook: ["dist/hook.js", "intentry-hook", ["--intentry"]], mcp: ["dist/mcp.js", "intentry-mcp", []] };
const which = process.argv[2];
if (!ENTRY[which]) { process.stderr.write("usage: run.mjs hook|mcp\n"); process.exit(2); }
const [file, bin, extra] = ENTRY[which];
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const cwd = process.env.CLAUDE_PROJECT_DIR && existsSync(process.env.CLAUDE_PROJECT_DIR) ? process.env.CLAUDE_PROJECT_DIR : process.cwd();

let cmd, args;
try {
  const pkg = createRequire(join(root, "package.json")).resolve("intentry/package.json");
  const target = join(dirname(pkg), file);
  if (!existsSync(target)) throw new Error("missing " + target);
  [cmd, args] = [process.execPath, [target, ...extra, ...process.argv.slice(3)]];
} catch {
  const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).dependencies.intentry;
  const npxArgs = ["-y", "-p", `intentry@${version}`, bin, ...extra, ...process.argv.slice(3)];
  // On Windows npx is a .cmd shim that spawn() cannot start without a shell, so run npm's own npx script with node.
  const npxCli = join(dirname(process.execPath), "node_modules", "npm", "bin", "npx-cli.js");
  [cmd, args] = existsSync(npxCli) ? [process.execPath, [npxCli, ...npxArgs]] : ["npx", npxArgs];
}

const child = spawn(cmd, args, { cwd, stdio: "inherit" });
child.on("error", (e) => { process.stderr.write(`intentry plugin: could not start ${bin}: ${e.message}\n`); process.exit(which === "hook" ? 0 : 1); });
child.on("exit", (code, signal) => process.exit(signal ? 1 : code ?? 0));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => child.kill(s));
