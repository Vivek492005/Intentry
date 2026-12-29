import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { buildStopOutput, STOP_MAX_BLOCKS } from "../../src/stophook.js";
import { initProject, codexInstructions } from "../../src/init.js";
import { readAllLog } from "../../src/sessionlog.js";

// A repo whose checks live in intentry.checks.json at HEAD; the agent's work is the uncommitted tree.
let dir = "", store = "";
const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "pipe" }).toString();
const pkg = (deps: string[]) => JSON.stringify({ name: "x", dependencies: Object.fromEntries(deps.map((d) => [d, "^1.0.0"])) }, null, 2) + "\n";
const checks = (list: unknown[]) => JSON.stringify({ version: 1, checks: list }, null, 2) + "\n";
const DEPS = { id: "deps", text: "No new dependencies without asking", check: { kind: "no-new-deps" } };
const FAILING_CMD = { id: "tests", text: "Tests must pass", check: { kind: "command", run: "node -e \"process.exit(1)\"", label: "unit tests", approvedBy: "human", approvedAt: "2026-12-01T00:00:00.000Z" } };
const env = (extra: Record<string, string> = {}) => ({ INTENTRY_STORE: store, INTENTRY_LOG: "0", ...extra }) as NodeJS.ProcessEnv;
const stop = (input: Record<string, unknown> = {}, opts: { commands?: boolean } = {}, e = env()) =>
  buildStopOutput({ hook_event_name: "Stop", cwd: dir, session_id: "sess-1", stop_hook_active: false, ...input }, e, opts);
const parse = (s: string) => (s ? JSON.parse(s) : {});
const addDep = () => writeFileSync(join(dir, "package.json"), pkg(["a", "lodash"]));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "intentry-stop-"));
  store = join(mkdtempSync(join(tmpdir(), "intentry-stop-store-")), "store.json");
  git("init", "-q"); git("config", "user.email", "t@t"); git("config", "user.name", "t"); git("config", "core.autocrlf", "false");
  writeFileSync(join(dir, "package.json"), pkg(["a"]));
  writeFileSync(join(dir, "intentry.checks.json"), checks([DEPS, FAILING_CMD]));
  git("add", "-A"); git("commit", "-qm", "base");
});

describe("Stop hook: check results back to the agent (A2)", () => {
  it("lets the agent stop when no check fails", () => {
    expect(stop()).toBe("");
  });

  it("blocks with the rule, the file and a fix hint when a check fails", () => {
    addDep();
    const out = parse(stop());
    expect(out.decision).toBe("block");
    expect(out.reason).toContain("No new dependencies without asking");
    expect(out.reason).toContain("package.json");
    expect(out.reason).toContain("lodash");
    expect(out.reason).toMatch(/Fix:/);
    expect(out.reason).toContain(`round 1 of ${STOP_MAX_BLOCKS}`);
    expect(out.reason).toMatch(/waivers are for humans/i);
    expect(out.reason).not.toContain("Tests must pass"); // command checks do not run here by default
  });

  it(`blocks at most ${STOP_MAX_BLOCKS} times in a row, then lets the agent stop and tells the user`, () => {
    addDep();
    expect(parse(stop()).reason).toContain(`round 1 of ${STOP_MAX_BLOCKS}`);
    expect(parse(stop({ stop_hook_active: true })).reason).toContain(`round 2 of ${STOP_MAX_BLOCKS}`);
    const last = parse(stop({ stop_hook_active: true }));
    expect(last.decision).toBeUndefined();
    expect(last.systemMessage).toMatch(/still fail/);
    expect(last.systemMessage).toContain("intentry verify");
  });

  it("starts a new count on a fresh stop, keeps sessions apart, and resets once checks pass", () => {
    addDep();
    stop(); stop({ stop_hook_active: true }); stop({ stop_hook_active: true });
    expect(parse(stop({ stop_hook_active: false })).reason).toContain(`round 1 of ${STOP_MAX_BLOCKS}`);
    expect(parse(stop({ session_id: "sess-2", stop_hook_active: true })).reason).toContain(`round 1 of ${STOP_MAX_BLOCKS}`);
    writeFileSync(join(dir, "package.json"), pkg(["a"]));
    expect(stop({ stop_hook_active: true })).toBe("");
    addDep();
    expect(parse(stop({ stop_hook_active: true })).reason).toContain(`round 1 of ${STOP_MAX_BLOCKS}`);
  });

  it("reads checks from the last commit, so editing intentry.checks.json cannot switch one off", () => {
    addDep();
    writeFileSync(join(dir, "intentry.checks.json"), checks([]));
    const out = parse(stop());
    expect(out.decision).toBe("block");
    expect(out.reason).toContain("No new dependencies without asking");
    expect(out.reason).toMatch(/intentry\.checks\.json.*(changed|edited)/i);
  });

  it("runs approved command checks only when asked to", () => {
    expect(stop({}, { commands: false })).toBe("");
    const out = parse(stop({}, { commands: true }));
    expect(out.decision).toBe("block");
    expect(out.reason).toContain("Tests must pass");
  });

  it("stays silent outside git, when disabled, and on bad input", () => {
    addDep();
    expect(stop({}, {}, env({ INTENTRY_HOOK_DISABLE: "1" }))).toBe("");
    expect(stop({ cwd: mkdtempSync(join(tmpdir(), "intentry-nogit-")) })).toBe("");
    expect(stop({ cwd: join(dir, "does-not-exist") })).toBe("");
    expect(() => buildStopOutput({} as never, env())).not.toThrow();
  });

  it("output is one JSON object and never contains a secret from the diff", () => {
    writeFileSync(join(dir, "package.json"), pkg(["a", "lodash"]).replace('"name": "x"', '"name": "x", "token": "ghp_' + "a".repeat(36) + '"'));
    const raw = stop();
    expect(() => JSON.parse(raw)).not.toThrow();
    expect(raw.trim().split("\n")).toHaveLength(1);
    expect(raw).not.toContain("ghp_" + "a".repeat(36));
  });
});

describe("init --stop-checks", () => {
  it("adds the Stop hook only when asked, once", () => {
    const d = mkdtempSync(join(tmpdir(), "intentry-init-stop-"));
    initProject({ cwd: d, distDir: "/x/dist", targets: ["claude"], mode: "node", hook: true });
    expect(JSON.parse(readFileSync(join(d, ".claude", "settings.json"), "utf8")).hooks.Stop).toBeUndefined();
    initProject({ cwd: d, distDir: "/x/dist", targets: ["claude"], mode: "node", hook: true, stopChecks: true });
    initProject({ cwd: d, distDir: "/x/dist", targets: ["claude"], mode: "node", hook: true, stopChecks: true }); // idempotent
    const hooks = JSON.parse(readFileSync(join(d, ".claude", "settings.json"), "utf8")).hooks;
    expect(hooks.Stop).toHaveLength(1);
    expect(hooks.Stop[0].hooks[0].command).toContain("--intentry");
    expect(hooks.Stop[0].hooks[0].timeout).toBeGreaterThanOrEqual(30);
    expect(hooks.UserPromptSubmit).toHaveLength(1);
  });
});

describe("Codex Stop hook", () => {
  const codexInput = { hook_event_name: "Stop", session_id: "codex-1", turn_id: "t-9", model: "some-model", permission_mode: "default", stop_hook_active: false, last_assistant_message: "Done." };
  it("answers Codex's Stop event in the same format and logs the agent as codex", () => {
    addDep();
    const out = parse(buildStopOutput({ ...codexInput, cwd: dir }, env({ INTENTRY_LOG: "1" }), { agent: "codex" }));
    expect(out.decision).toBe("block");
    expect(out.reason).toContain("No new dependencies without asking");
    const e = readAllLog(store).filter((x) => x.event === "stop-check");
    expect(e.at(-1)?.actor).toBe("codex");
    expect(e.at(-1)?.session).toBe("codex-1");
  });

  it("init --codex --stop-checks writes .codex/hooks.json, keeps other hooks, once", () => {
    const d = mkdtempSync(join(tmpdir(), "intentry-init-codex-"));
    initProject({ cwd: d, distDir: "/x/dist", targets: ["codex"], mode: "node", hook: true });
    expect(existsSync(join(d, ".codex", "hooks.json"))).toBe(false); // only when asked
    mkdirSync(join(d, ".codex"), { recursive: true });
    writeFileSync(join(d, ".codex", "hooks.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "python3 mine.py", timeout: 30 }] }], PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "x" }] }] } }));
    initProject({ cwd: d, distDir: "/x/dist", targets: ["codex"], mode: "node", hook: true, stopChecks: true });
    initProject({ cwd: d, distDir: "/x/dist", targets: ["codex"], mode: "node", hook: true, stopChecks: true }); // idempotent
    const hooks = JSON.parse(readFileSync(join(d, ".codex", "hooks.json"), "utf8")).hooks;
    expect(hooks.PreToolUse).toHaveLength(1);
    expect(hooks.Stop).toHaveLength(2);
    expect(hooks.Stop[0].hooks[0].command).toBe("python3 mine.py");
    const ours = hooks.Stop[1].hooks[0];
    expect(ours.type).toBe("command");
    expect(ours.command).toContain("--intentry");
    expect(ours.command).toContain("--agent codex");
    expect(ours.timeout).toBeGreaterThanOrEqual(30);
    expect(existsSync(join(d, ".claude", "settings.json"))).toBe(false); // --codex alone does not touch Claude Code
  });

  it("refuses to overwrite an invalid .codex/hooks.json", () => {
    const d = mkdtempSync(join(tmpdir(), "intentry-init-codex-bad-"));
    mkdirSync(join(d, ".codex"), { recursive: true });
    writeFileSync(join(d, ".codex", "hooks.json"), "{ not json");
    expect(() => initProject({ cwd: d, distDir: "/x/dist", targets: ["codex"], mode: "node", hook: true, stopChecks: true })).toThrow(/not valid JSON/);
    expect(readFileSync(join(d, ".codex", "hooks.json"), "utf8")).toBe("{ not json");
  });

  it("tells the user Codex must trust the hook before it runs", () => {
    const t = codexInstructions({ mode: "node", distDir: "/x/dist" }, { stopChecks: true });
    expect(t).toContain(".codex/hooks.json");
    expect(t).toContain("/hooks");
    expect(codexInstructions({ mode: "node", distDir: "/x/dist" })).not.toContain("/hooks");
  });
});
