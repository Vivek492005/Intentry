import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadStore, isUsable, runChecks, redact, stripHidden, truncateToTokens, type CheckResult, type CheckSpec } from "./core/index.js";
import { gitRoot, gitRepoView, parseChecksFile, parseWaivers, withFileWaivers, CHECKS_FILE, WAIVERS_FILE } from "./verify.js";
import { hookStorePath } from "./hook.js";
import { logEvent } from "./sessionlog.js";

/**
 * Claude Code and Codex Stop hook (A2): run the project's fast checks on the agent's uncommitted changes before it
 * finishes, and hand any failure back to the agent so it can fix it in the same turn.
 *
 * Contract (Claude Code and Codex hook docs, which agree on it): stdin carries `stop_hook_active` (true when Claude is already continuing
 * because a Stop hook blocked). Printing {"decision":"block","reason":"..."} with exit 0 makes Claude keep
 * working with the reason; printing nothing lets it stop.
 *
 * Safety rules (AGENTS.md invariant 2): never throw, always exit 0, print one JSON object or nothing. Block
 * only on a check violation, at most STOP_MAX_BLOCKS rounds in a row, then let the agent stop and tell the
 * user. Checks and waivers are read as they stand at HEAD, so the agent cannot edit its way past a check.
 * Command checks (shell commands) run only when the hook was installed with --commands. Results are not
 * recorded on the rules: an intermediate state of the agent's work is not a verdict.
 */
export const STOP_MAX_BLOCKS = 2;
const STATE_FILE = "stop-hook.json";
const STATE_TTL_MS = 24 * 3_600_000;

export interface StopInput { hook_event_name?: string; cwd?: string; session_id?: string; stop_hook_active?: boolean }
export interface StopOptions { commands?: boolean; maxBlocks?: number; /** agent name for the log (`--agent codex`); default INTENTRY_AGENT, else claude-code */ agent?: string }

type State = { version: 1; sessions: Record<string, { rounds: number; at: string }> };

function readState(path: string): State {
  try {
    const j = JSON.parse(readFileSync(path, "utf8")) as State;
    if (j?.version === 1 && j.sessions && typeof j.sessions === "object") return j;
  } catch { /* missing or corrupt: start over */ }
  return { version: 1, sessions: {} };
}

function writeRounds(path: string, session: string, rounds: number, now: Date): void {
  try {
    const s = readState(path);
    for (const [k, v] of Object.entries(s.sessions)) if (now.getTime() - new Date(v.at).getTime() > STATE_TTL_MS) delete s.sessions[k];
    if (rounds > 0) s.sessions[session] = { rounds, at: now.toISOString() };
    else delete s.sessions[session];
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(s) + "\n", { mode: 0o600 });
    renameSync(tmp, path);
  } catch { /* the round counter is best effort; Claude Code also caps blocks on its own */ }
}

const HINTS: Record<CheckSpec["kind"], (spec: CheckSpec) => string> = {
  "no-new-deps": () => "remove the new dependency and use what the project already has, or stop and ask the user: only they can approve a new dependency.",
  "protected-paths": () => "undo your changes to the protected files listed above, or stop and ask the user.",
  "public-api": () => "keep the existing exported names and signatures listed above; add new exports instead of changing or removing old ones, or stop and ask the user.",
  "no-loosening": () => "restore the test, CI or coverage setting you weakened, and fix the code under test instead.",
  "hidden-unicode": () => "remove the hidden Unicode characters from the files listed above (`intentry scan` shows where they are).",
  command: (spec) => `run \`${(spec as Extract<CheckSpec, { kind: "command" }>).run}\` yourself and fix what fails.`,
};

const clean = (s: string) => stripHidden(s).replace(/[\r\n]+/g, " ").trim();

function renderReason(failed: CheckResult[], specs: Map<string, CheckSpec>, round: number, max: number, notes: string[]): string {
  const lines = [`Intentry: ${failed.length} project check${failed.length === 1 ? "" : "s"} fail on your uncommitted changes (round ${round} of ${max}). Fix ${failed.length === 1 ? "it" : "them"} before you finish:`];
  for (const r of failed) {
    lines.push(`- ${clean(r.text)} [${r.kind} check, rule ${r.id}]`);
    for (const d of r.details.slice(0, 5)) lines.push(`    ${clean(d)}`);
    if (r.details.length > 5) lines.push(`    (${r.details.length - 5} more)`);
    const spec = specs.get(r.id);
    lines.push(`    Fix: ${spec ? HINTS[spec.kind]?.(spec) ?? "make the change satisfy the rule, or stop and ask the user." : "make the change satisfy the rule, or stop and ask the user."}`);
  }
  lines.push(...notes);
  lines.push("Do not edit intentry.checks.json, intentry.waivers.json or the stored rules to make a check pass: waivers are for humans. If a rule cannot be met, stop and explain why to the user.");
  return truncateToTokens(redact(lines.join("\n")).text, 700);
}

/** The Stop hook's stdout: "" to let the agent stop, else one JSON object. Never throws. */
export function buildStopOutput(input: StopInput, env: NodeJS.ProcessEnv = process.env, opts: StopOptions = {}): string {
  try {
    if (env.INTENTRY_HOOK_DISABLE === "1") return "";
    const cwd = typeof input?.cwd === "string" && input.cwd ? input.cwd : process.cwd();
    if (!existsSync(cwd)) return "";
    const root = gitRoot(cwd);
    if (!root) return "";
    const storePath = hookStorePath(cwd, env);
    const store = loadStore(storePath);
    const repo = gitRepoView(root, { base: "HEAD", allowCommands: !!opts.commands });

    // same precedence as `intentry verify`: the store's checks if it has any, else the committed checks file
    const fromStore = store.items.filter((i) => i.type === "constraint" && i.check && isUsable(i));
    const baseChecks = repo.readBase(CHECKS_FILE);
    let fromFile: ReturnType<typeof parseChecksFile> = [];
    try { fromFile = baseChecks ? parseChecksFile(baseChecks) : []; } catch { /* unreadable checks file at HEAD: no file checks */ }
    const chosen: Parameters<typeof runChecks>[0] = fromStore.length ? fromStore : fromFile;
    if (!chosen.length) return "";
    const baseWaivers = repo.readBase(WAIVERS_FILE);
    const results = runChecks(withFileWaivers(chosen, parseWaivers(baseWaivers)), repo);
    const failed = results.filter((r) => r.status === "violation");

    const session = typeof input.session_id === "string" && input.session_id ? input.session_id.slice(0, 64) : "unknown";
    const statePath = join(dirname(storePath), STATE_FILE);
    const now = new Date();
    const max = opts.maxBlocks ?? STOP_MAX_BLOCKS;
    const log = (result: string) => logEvent(storePath, { channel: "hook", event: "stop-check", actor: opts.agent || env.INTENTRY_AGENT || "claude-code", session, result, itemIds: failed.map((r) => r.id) }, env);

    if (!failed.length) { writeRounds(statePath, session, 0, now); log(`pass / ${results.length}`); return ""; }
    const prev = input.stop_hook_active === true ? (readState(statePath).sessions[session]?.rounds ?? 0) : 0;
    const round = prev + 1;
    if (round > max) {
      writeRounds(statePath, session, 0, now);
      log(`gave up: ${failed.length} violations / ${results.length}`);
      const systemMessage = `Intentry: ${failed.length} check${failed.length === 1 ? "" : "s"} still fail after ${max} rounds of feedback, so Claude was allowed to stop. Run \`intentry verify\` to see ${failed.length === 1 ? "it" : "them"}.`;
      return JSON.stringify({ systemMessage: redact(systemMessage).text });
    }
    writeRounds(statePath, session, round, now);
    log(`block ${round}/${max}: ${failed.length} violations / ${results.length}`);

    const notes: string[] = [];
    if ((repo.readCurrent(CHECKS_FILE) ?? "") !== (baseChecks ?? "")) notes.push(`Note: ${CHECKS_FILE} was changed in your work. Checks are read from the last commit, so that change does not count until a human commits it.`);
    if ((repo.readCurrent(WAIVERS_FILE) ?? "") !== (baseWaivers ?? "")) notes.push(`Note: ${WAIVERS_FILE} was changed in your work. Waivers count only as they stand in the last commit.`);
    const specs = new Map(chosen.map((c) => [c.id, c.check!] as const));
    return JSON.stringify({ decision: "block", reason: renderReason(failed, specs, round, max, notes) });
  } catch {
    return ""; // a hook must never break the session
  }
}
