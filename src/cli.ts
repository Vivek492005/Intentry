import { VERSION } from "./version.js";
import { isMain } from "./ismain.js";
import { parseArgs } from "node:util";
import { existsSync, readFileSync, writeFileSync, accessSync, constants, mkdirSync, readdirSync, unlinkSync, renameSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  addFeedback, addItem, TEAM_FILE, TEAM_GITATTRIBUTES, parseTeamRules, renderTeamFile, exportTeam, planSync, shareableCheck, compile, defaultStorePath, loadStore, parseError, providerFromEnv, redact,
  renderManagedBlock, EXPORT_TARGETS, CHECK_PRESETS, PATH_TARGETS, PATH_RULES_MARK, pathGroups, renderPathRules, type PathTarget, parseLearnings, ruleFileWarnings, isRuleFile, type Audience, renderRescueBrief, saveStore, searchContext, summarizeChat, upsertManagedBlock,
  updateItem, ledgerPathFor, readLedger, itemsAt, staleItems, historyOf, isUsable, extractFacts, extractFactsLLM, dedupeFacts,
  suggestCheck, runChecks, selfTestChecks, renderSelfTest, selfTestExitCode, ecosystemsOf,
  startShadow, addHits, labelHit, promotionDecision, promote, rolloutSummary, renderRollout, backtest, backtestHitsToRollout, shadowHitKey, DEFAULT_MIN_PRECISION, makeWaiver, revokeWaiver, renderWaivers, waiverState, proposeRenames, renderRenames, attribute, outcomeEntries, agentReport, renderAgentReport, buildReceipt, renderReceipt, abConfig, abResults, renderAbReport, abEligible, strategyPriors, verifyPatch, embedderFromEnv, semanticSims,
  buildRecord, unverifiedRecord, renderRecord, recordSummary, detectDrift, renderDrift,
  findHidden, describeHidden, stripHidden, suspiciousPhrases, auditRules, renderAudit, type AuditReport, type ExistingCheck,
  type ChatMessage, type CompileOutput, type CheckSpec, type ContextItem, type StoreData, type EmbedCache,
  LOOSENING_IGNORABLE,
} from "./core/index.js";
import { instructionFiles, scanTargets, fixFile, renderScan, lintItems, renderLint, wordingHints } from "./scan.js";
import { initProject, codexInstructions } from "./init.js";
import { gitRepoView, gitRoot, WAIVERS_FILE, parseWaivers, readWaiversFile, writeWaiversFile, withFileWaivers, detectTestCommand, exportChecks, readChecksFile, renderReport, renderMarkdown, renderSarif, renderAnnotations, exitCodeFor, installPreCommit, checksFileFor, writeChecksFile, parseChecksFile, commitRepoView, trackedFiles, recentCommits, fileRenames, branchInfo, CHECKS_FILE } from "./verify.js";
import { liveDoctor, renderFindings } from "./doctor.js";
import { findRulesFiles, readSource, rel, gitCommitText } from "./sources.js";
import { NOTES_REF, stagedTree, commitInfo, readNote, writeNote, listRecords, savePending, takePending, installPostCommit } from "./records.js";
import { logEvent, readLog, logPathFor, readAllLog } from "./sessionlog.js";
import { buildRepoMap, renderRepoMap } from "./repomap.js";
import { readAb, writeAb } from "./abconfig.js";

const HELP = `intentry: records what you want from AI coding agents, and checks whether they did it

Usage: intentry <command> [options]

Context
  intentry remember --type constraint|decision|doc "text" [--task] [--ttl 4h] [--with-check]
  intentry list     [--type T] [--pending] [--all] [--json] [--at DATE|REF]   --at: the rules as they stood then
  intentry stale    [--days 90] [--json]   rules not delivered lately, or whose path anchor is gone (report only)
  intentry history  <id>                    every change to one item, with who made it
  intentry lint     ["rule text"] [--json]  wording advice for stored rules, or for a draft (advisory, with sources)
  intentry scan     [files...] [--fix] [--reveal] [--json]
                                            hidden Unicode and injection-style phrases in rules files and stored rules
  intentry receipt [--base origin/main] [--since T] [--json] [--commands]
                                            per relevant rule: delivered to the agent? checked? passed? (markdown for a PR)
  intentry ab enable --share 0.1 --yes-withhold-rules [--min-per-arm 20]   opt-in per-rule A/B test (human-only)
  intentry ab disable | ab report [--json]  stop it (anyone) / results with the pre-set analysis
  intentry critical <id> [--off]            never withhold this rule in the A/B test (--off is human-only)
  intentry report agents [--days 90] [--json]   rule compliance by agent on your own verify runs (association, not a ranking)
  intentry renames  [--commits 500] [--json]   rules naming paths git has since moved, and paths that point at nothing
  intentry renames apply <id...>|--all      update those rules to the new paths (human-only)
  intentry retire   <id>                    mark a decision/constraint as no longer true
  intentry search   "query" [--budget 800]
  intentry export   [--file AGENTS.md | --to agents,claude,copilot,review,bugbot,claude-rules,cursor-rules,copilot-paths]
                                            write/update the managed rules block (review/bugbot: as rules for a PR reviewer;
                                            *-rules/copilot-paths: one path-scoped file per group of rules that name a path)
  intentry team export <id...> | --all [--dry-run]   share accepted rules through a committed intentry.rules.jsonl
  intentry team sync [--dry-run]            bring the team's rules into your ledger (docs/TEAM-RULES.md)

Getting rules in
  intentry import   [files...] [--dry-run] [--llm]     AGENTS.md, CLAUDE.md, .cursor/rules, ...
  intentry import   --learnings FILE [--dry-run]      rules another reviewer learned (CodeRabbit CSV, JSON, Bugbot list) as pending
  intentry capture  --git [--since "60 days ago"] | --chat-file F.json | --text-file F [--llm]
  intentry pending                          captured candidates waiting for you
  intentry accept   <id...> | --all         intentry reject <id...> | --all

Checks and verification
  intentry check suggest <id>
  intentry check add <id> --kind no-new-deps|public-api|protected-paths|no-loosening|hidden-unicode|command [--paths a/,b/] [--preset reviewer-config] [--lockfiles] [--ignore suppressions] [--run "npm test"]
  intentry check rm <id>
  intentry check shadow <id> [--min-precision 0.9]   warn only until labelled evidence clears the bar (set now)
  intentry check label <id> <hit> real|false         intentry check promote <id> [--force]
  intentry check waive <id> --until YYYY-MM-DD --reason "..." (--paths a/,b/ | --all-files)
                                            human-only, at most 90 days; kept in the ledger
  intentry check unwaive <id> <waiver>      end a waiver early (anyone may tighten)
  intentry checks waivers [--all] [--json]  active waivers (--all: expired and revoked too)
  intentry checks export [--file ${CHECKS_FILE}]       commit this file so CI can verify
  intentry checks selftest [--strict] [--verbose] [--json] [--checks-file F]
                                            prove each check catches the violations it claims to
  intentry checks backtest [--commits 50] [--id X] [--json]   replay checks over past commits; hits become evidence
  intentry checks rollout [--json]          checks in shadow mode, their hits and precision
  intentry audit-rules [files...] [--write] [--all] [--json]   which rules in AGENTS.md, CLAUDE.md, .cursor/rules, ... a check can verify;
                                            --write adds those checks to intentry.checks.json in shadow mode (warn only)
  intentry drift    [files...] [--all] [--json] [--strict]   rules that contradict or differ between AGENTS.md, CLAUDE.md,
                                            GEMINI.md, Cursor, Copilot and Windsurf rules (--strict: exit 1 on a contradiction)
  intentry record   [<commit>] [--dry-run] [--force] [--json]   replay the checks for a commit and attach the record as a git note
  intentry record   show [<commit>] [--json] | list [--commits 20] [--json]   what each commit was held to, and the verdict
  intentry verify   [--base REF] [--staged] [--checks-file F] [--json] [--markdown F] [--sarif F] [--annotations] [--no-commands] [--no-record]

Briefs
  intentry brief    [--draft "..."] [--error-file F | --error "..."] [--chat-file F.json] [--mode next|error|spec|rescue] [--map] [--json]
  intentry rescue   --chat-file F.json
  intentry error    (--error-file F | --error "...")
  intentry feedback --action accepted|edited|rejected|ignored [--strategy direct|diagnose|verify] [--outcome solved|not_solved]
  intentry map      [--query "..."] [--budget 800]

Setup and diagnostics
  intentry init     [--claude] [--cursor] [--vscode] [--codex] [--pre-commit] [--records] [--no-hook] [--npx] [--log-loads] [--stop-checks]
  intentry doctor   [--live]
  intentry log      [--tail 20]

Env: INTENTRY_PROVIDER=none|openai|anthropic|ollama  INTENTRY_MODEL  INTENTRY_BASE_URL  INTENTRY_API_KEY
     INTENTRY_EMBED_MODEL (optional semantic search)  INTENTRY_STORE  INTENTRY_AGENT  INTENTRY_LOG=0
Chat file: JSON array of {"role":"user|assistant","text":"..."}.`;

type IO = { out: (s: string) => void; err: (s: string) => void };

function readText(path: string): string {
  if (!existsSync(path)) throw new Error(`file not found: ${path}`);
  return readFileSync(path, "utf8");
}
function readChat(path: string): ChatMessage[] {
  const j = JSON.parse(readText(path));
  if (!Array.isArray(j)) throw new Error("chat file must be a JSON array");
  return j.map((m: any, i: number) => {
    if (!m || typeof m.text !== "string" || !["user", "assistant", "system"].includes(m.role)) throw new Error(`chat[${i}] needs {role, text}`);
    return { role: m.role, text: m.text } as ChatMessage;
  });
}
function show(o: CompileOutput): string {
  if (!o.suggest) return `No suggestion (gate: ${o.gateReason}).`;
  const out = [`# mode=${o.mode} source=${o.source} redacted=${o.redaction.total}`];
  if (o.parsedError) out.push(`# detected: ${o.parsedError.language} ${o.parsedError.errorType}: ${o.parsedError.message}`);
  if (o.clarify.needed) out.push("# clarify first:", ...o.clarify.questions.map((q) => `#   ? ${q}`));
  for (const opt of o.options) out.push("", `===== option ${opt.rank}: ${opt.strategy} =====`, opt.text);
  for (const w of o.warnings) out.push(`# warning: ${w}`);
  out.push("", "# Tell Intentry how it went: intentry feedback --strategy <direct|diagnose|verify> --action accepted --outcome solved");
  return out.join("\n");
}
function parseTtl(ttl: string, now = new Date()): string {
  const m = /^(\d+)\s*([mhd])$/i.exec(ttl.trim());
  if (!m) throw new Error("--ttl must look like 30m, 4h or 2d");
  const ms = Number(m[1]) * ({ m: 60_000, h: 3_600_000, d: 86_400_000 } as const)[m[2]!.toLowerCase() as "m" | "h" | "d"];
  return new Date(now.getTime() + ms).toISOString();
}
const short = (id: string) => id.slice(0, 11);

const NO_RULES_FILES = "No rules files found (looked for AGENTS.md, CLAUDE.md, GEMINI.md, .cursorrules, .cursor/rules/*, .github/copilot-instructions.md, .windsurfrules).";

/** The raw checks file, or undefined when there is none. Throws when it exists but is not one (never overwrite it). */
function readChecksFileRaw(path: string): { version: 1; checks: any[]; [k: string]: unknown } | undefined {
  if (!existsSync(path)) return undefined;
  let j: any;
  try { j = JSON.parse(readFileSync(path, "utf8")); } catch { j = undefined; }
  if (j?.version !== 1 || !Array.isArray(j.checks)) throw new Error(`${path} is not a valid Intentry checks file; refusing to change it. Fix or remove it, then re-run.`);
  return j;
}

/** Audit the given rules files against the checks the project already has: stored rules with checks, and the checks file. */
function auditProject(root: string, files: string[], storePath: string, checksFile: string, warn: (s: string) => void = () => {}): AuditReport {
  const texts = files.map((f) => {
    const text = readSource(f);
    const hidden = findHidden(text, { bomOk: true });
    if (hidden.length) warn(`warning: ${rel(root, f)} contains ${describeHidden(hidden)}; the audit reads it without them. Inspect it with: intentry scan ${rel(root, f)}`);
    return { path: rel(root, f), text };
  });
  const existing: ExistingCheck[] = [];
  try {
    for (const i of loadStore(storePath).items) if (i.type === "constraint" && i.check && isUsable(i)) existing.push({ id: short(i.id), text: i.text, check: i.check });
  } catch { /* no readable store: only the checks file counts */ }
  try {
    for (const c of readChecksFileRaw(checksFile)?.checks ?? []) if (c && typeof c.id === "string" && c.check && typeof c.check.kind === "string") existing.push({ id: c.id, text: c.text, check: c.check });
  } catch (e) { warn(`warning: ${(e as Error).message}`); }
  return auditRules(texts, { existing, testCommand: detectTestCommand(root) });
}
/**
 * The project a store's rules are about, for guessing its test command: the repository holding the store's
 * `.intentry/` folder. Only a store elsewhere (INTENTRY_STORE pointing at a loose file) falls back to the
 * folder the CLI runs in, which may be another project entirely.
 */
function storeProjectRoot(storePath: string, cwd: string): string {
  const dir = dirname(resolve(storePath));
  if (basename(dir) !== ".intentry") return gitRoot(cwd) ?? cwd;
  return gitRoot(dirname(dir)) ?? dirname(dir);
}
const fmtItem = (i: ContextItem) => {
  const flags = [i.status && i.status !== "active" ? i.status : "", i.scope === "task" ? "task" : "", i.check ? `check:${i.check.kind}` : "", i.conflictsWith?.length ? "conflict?" : ""].filter(Boolean);
  return `${short(i.id)}  [${i.type}] ${i.text}${flags.length ? `  (${flags.join(", ")})` : ""}${i.actor ? `  by ${i.actor}` : ""}`;
};

function embedCachePath(storePath: string) { return join(dirname(storePath), "embeddings.json"); }
async function semantic(storePath: string, query: string, items: ContextItem[], io: IO): Promise<Map<string, number> | undefined> {
  let embedder;
  try { embedder = embedderFromEnv(); } catch (e) { io.err(`warning: ${(e as Error).message}; using keyword search`); return undefined; }
  if (!embedder) return undefined;
  const p = embedCachePath(storePath);
  let cache: EmbedCache = {};
  try { if (existsSync(p)) cache = JSON.parse(readFileSync(p, "utf8")); } catch { cache = {}; }
  try {
    const sims = await semanticSims(embedder, query, items.filter((i) => isUsable(i)), cache);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify(cache), { mode: 0o600 });
    return sims;
  } catch (e) {
    io.err(`warning: embeddings failed (${(e as Error).message}); using keyword search`);
    return undefined;
  }
}

function saveFacts(store: StoreData, facts: { type: "constraint" | "decision"; text: string }[], source: string, status: "active" | "pending"): ContextItem[] {
  return dedupeFacts(facts, store.items).map((f) => addItem(store, { type: f.type, text: f.text, source, status }));
}

function resolveIds(store: StoreData, ids: string[]): ContextItem[] {
  return ids.map((id) => {
    const m = store.items.filter((i) => i.id === id || i.id.startsWith(id));
    if (!m.length) throw new Error(`no item with id ${id}`);
    if (m.length > 1) throw new Error(`id prefix ${id} is ambiguous`);
    return m[0]!;
  });
}

/** Loosening a guardrail (removing, retiring or replacing a check) is a human decision; an agent must not weaken what judges it. */
function refuseAgentLoosening(what: string): void {
  if (process.env.INTENTRY_AGENT) throw new Error(`${what} would weaken a check, so only a human may do it; refusing because INTENTRY_AGENT is set`);
}

export async function run(argv: string[], io: IO = { out: (s) => console.log(s), err: (s) => console.error(s) }): Promise<number> {
  const { values: v, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      draft: { type: "string" }, error: { type: "string" }, "error-file": { type: "string" }, "chat-file": { type: "string" },
      mode: { type: "string" }, json: { type: "boolean" }, type: { type: "string" }, budget: { type: "string" }, file: { type: "string" },
      action: { type: "string" }, outcome: { type: "string" }, strategy: { type: "string" },
      claude: { type: "boolean" }, cursor: { type: "boolean" }, vscode: { type: "boolean" }, codex: { type: "boolean" }, "pre-commit": { type: "boolean" },
      "no-hook": { type: "boolean" }, npx: { type: "boolean" }, help: { type: "boolean", short: "h" },
      live: { type: "boolean" }, task: { type: "boolean" }, ttl: { type: "string" }, "with-check": { type: "boolean" },
      pending: { type: "boolean" }, all: { type: "boolean" }, "dry-run": { type: "boolean" }, llm: { type: "boolean" },
      git: { type: "boolean" }, since: { type: "string" }, "text-file": { type: "string" },
      kind: { type: "string" }, paths: { type: "string" }, preset: { type: "string" }, lockfiles: { type: "boolean" }, ignore: { type: "string" }, learnings: { type: "string" }, at: { type: "string" }, "log-loads": { type: "boolean" }, "stop-checks": { type: "boolean" }, to: { type: "string" }, sarif: { type: "string" }, annotations: { type: "boolean" }, run: { type: "string" }, label: { type: "string" },
      base: { type: "string" }, staged: { type: "boolean" }, "checks-file": { type: "string" }, markdown: { type: "string" }, "no-record": { type: "boolean" }, "no-commands": { type: "boolean" }, strict: { type: "boolean" }, verbose: { type: "boolean" },
      until: { type: "string" }, share: { type: "string" }, "min-per-arm": { type: "string" }, "yes-withhold-rules": { type: "boolean" }, off: { type: "boolean" }, commands: { type: "boolean" }, days: { type: "string" }, reason: { type: "string" }, "all-files": { type: "boolean" }, shadow: { type: "boolean" }, "min-precision": { type: "string" }, force: { type: "boolean" }, commits: { type: "string" }, id: { type: "string" },
      query: { type: "string" }, tail: { type: "string" }, map: { type: "boolean" }, version: { type: "boolean", short: "v" }, fix: { type: "boolean" }, reveal: { type: "boolean" }, write: { type: "boolean" }, records: { type: "boolean" }, hook: { type: "boolean" },
    },
  });
  const [cmd, ...rest] = positionals;
  if (v.version || cmd === "version") { io.out(VERSION); return 0; }
  if (!cmd || v.help || cmd === "help") { io.out(HELP); return 0; }
  const storePath = defaultStorePath();
  const cwd = process.cwd();

  try {
    switch (cmd) {
      case "brief": {
        const errorText = v.error ?? (v["error-file"] ? readText(v["error-file"]) : undefined);
        const messages = v["chat-file"] ? readChat(v["chat-file"]) : undefined;
        const mode = v.mode as any;
        if (mode && !["next", "error", "spec", "rescue"].includes(mode)) throw new Error("--mode must be next|error|spec|rescue");
        const store = loadStore(storePath);
        const draft = v.draft ?? rest.join(" ");
        const items = [...store.items];
        if (v.map) {
          const pe = parseError(redact(errorText ?? draft).text);
          const mapText = renderRepoMap(buildRepoMap(gitRoot(cwd) ?? cwd), { query: `${draft} ${pe?.message ?? ""}`, files: pe?.frames.map((f) => f.file!).filter(Boolean), budgetTokens: 300 });
          if (mapText) items.push({ id: "repo_map", type: "code", text: `Relevant files and symbols:\n${mapText}`, createdAt: new Date().toISOString(), importance: 0.9 });
        }
        const out = await compile({ draft, errorText, messages, mode, items }, { provider: providerFromEnv(), trigger: "user_initiated", strategyPrior: strategyPriors(store.feedback) });
        logEvent(storePath, { channel: "cli", event: "brief", itemIds: out.usedItems, redactions: out.redaction.total, result: out.mode });
        io.out(v.json ? JSON.stringify(out, null, 2) : show(out));
        return 0;
      }
      case "rescue": {
        if (!v["chat-file"]) throw new Error("--chat-file is required");
        io.out(renderRescueBrief(summarizeChat(readChat(v["chat-file"]))));
        return 0;
      }
      case "error": {
        if (v.error === undefined && !v["error-file"]) throw new Error(v.file ? "the error command takes --error-file, not --file" : "--error or --error-file is required");
        const e = parseError(redact(v.error ?? readText(v["error-file"]!)).text);
        io.out(e ? JSON.stringify({ language: e.language, errorType: e.errorType, message: e.message, frames: e.frames }, null, 2) : "No recognizable error format.");
        return e ? 0 : 2;
      }
      case "remember": {
        const type = v.type as any;
        if (!["constraint", "decision", "doc"].includes(type)) throw new Error("--type must be constraint|decision|doc");
        const text = rest.join(" ").trim();
        if (!text) throw new Error("missing text");
        const store = loadStore(storePath);
        const expiresAt = v.ttl ? parseTtl(v.ttl) : undefined;
        const item = addItem(store, { type, text, source: "cli", actor: process.env.INTENTRY_AGENT || "human", scope: v.task || v.ttl ? "task" : undefined, expiresAt });
        const lines = [`saved ${item.type} ${short(item.id)}${item.supersedes ? ` (supersedes ${short(item.supersedes)})` : ""}${expiresAt ? ` (expires ${expiresAt})` : ""}`];
        for (const c of item.conflicts ?? []) {
          const o = store.items.find((i) => i.id === c.id)!;
          lines.push(`warning: possible conflict with ${short(c.id)} "${o.text}" (${c.reason}). If the old one no longer holds: intentry retire ${short(c.id)}`);
        }
        for (const p of suspiciousPhrases(text)) lines.push(`warning: this rule ${p.what} ("${p.match}"). Agents will read it every time it applies.`);
        lines.push(...wordingHints(text));
        if (type === "constraint") {
          const sug = suggestCheck(text, { testCommand: detectTestCommand(storeProjectRoot(storePath, cwd)) });
          if (sug && v["with-check"] && !sug.needsApproval) {
            updateItem(store, item.id, { check: sug.spec as CheckSpec });
            lines.push(`attached check: ${sug.spec.kind} (${sug.reason})`);
          } else if (sug) {
            lines.push(sug.needsApproval
              ? `this looks checkable by running \`${(sug.spec as any).run}\`. To approve it: intentry check add ${short(item.id)} --kind command --run "${(sug.spec as any).run}"`
              : `this looks checkable (${sug.reason}). Attach with: intentry check add ${short(item.id)} --kind ${sug.spec.kind}${sug.spec.kind === "protected-paths" ? ` --paths ${(sug.spec as any).paths.join(",")}` : ""}`);
          }
        }
        saveStore(storePath, store);
        io.out(lines.join("\n"));
        return 0;
      }
      case "list": {
        const store = loadStore(storePath);
        let items = store.items;
        if (v.at) {
          // the rules as they stood then: a date, an ISO time, or a git ref (its commit time)
          let when = new Date(v.at);
          if (Number.isNaN(when.getTime()) || !/^\d{4}-\d{2}-\d{2}/.test(v.at)) {
            const root = gitRoot(cwd);
            if (!root) throw new Error("--at must be a date (YYYY-MM-DD), an ISO time, or a git ref inside a repository");
            if (v.at.startsWith("-")) throw new Error("--at: a git ref cannot start with '-'"); // never let it become a git option
            let iso = "";
            try { iso = execFileSync("git", ["log", "-1", "--format=%cI", v.at, "--"], { cwd: root, encoding: "utf8" }).trim(); } catch { /* not a ref */ }
            if (!iso) throw new Error(`--at: "${v.at}" is not a date or a git ref`);
            when = new Date(iso);
          }
          items = itemsAt(readLedger(ledgerPathFor(storePath)).events, when);
          if (v.type) items = items.filter((i) => i.type === v.type);
          io.out(v.json ? JSON.stringify(items, null, 2) : `rules in effect at ${when.toISOString()}:\n` + (items.length ? items.map(fmtItem).join("\n") : "(none)"));
          return 0;
        }
        if (v.pending) items = items.filter((i) => i.status === "pending");
        else if (!v.all) items = items.filter((i) => isUsable(i));
        if (v.type) items = items.filter((i) => i.type === v.type);
        io.out(v.json ? JSON.stringify(items, null, 2) : items.length ? items.map(fmtItem).join("\n") : "(nothing stored)");
        return 0;
      }
      case "stale": {
        const days = v.days !== undefined ? Number(v.days) : 90;
        if (!(days > 0)) throw new Error("--days must be a positive number");
        const root = gitRoot(cwd);
        const injects = readAllLog(storePath).filter((e) => e.event === "inject");
        const rows = staleItems({ items: loadStore(storePath).items, injects, files: root ? trackedFiles(root) : undefined, days });
        if (v.json) { io.out(JSON.stringify(rows, null, 2)); return 0; }
        if (!rows.length) { io.out(`No stale rules: every active rule was delivered in the last ${days} days${root ? " and its path anchors still exist" : ""}.`); return 0; }
        io.out(`${rows.length} rule(s) worth a look (delivery from this machine's session log only):`);
        for (const r of rows) io.out(`  ${short(r.id)}  [${r.type}] ${r.text}\n      ${r.reasons.join("; ")}`);
        io.out(`\nStill true? Keep it. No longer true? intentry retire <id> (a human decision; retiring a rule with a check turns that check off).`);
        return 0;
      }
      case "receipt": {
        const root = gitRoot(cwd);
        if (!root) throw new Error("receipt must run inside a git repository");
        const repo = gitRepoView(root, { base: v.base, allowCommands: !!v.commands });
        const store = loadStore(storePath);
        const withChecks = store.items.filter((i) => i.type === "constraint" && i.check && isUsable(i));
        const results = runChecks(withChecks, repo);
        const info = v.base ? branchInfo(root, v.base) : { subjects: [] as string[] };
        const since = v.since ? new Date(v.since) : info.since ?? new Date(Date.now() - 24 * 3_600_000);
        if (Number.isNaN(since.getTime())) throw new Error("--since must be a date or ISO time");
        const changed = repo.changedFiles();
        const receipt = buildReceipt({ items: store.items, results, log: readAllLog(storePath), since, changedFiles: changed, query: [...info.subjects, ...changed].join("\n") });
        io.out(v.json ? JSON.stringify(receipt, null, 2) : renderReceipt(receipt));
        return 0;
      }
      case "ab": {
        const sub = rest[0];
        if (sub === "enable") {
          // withholding rules from an agent is a loosening the team must choose knowingly
          refuseAgentLoosening("enabling the A/B test (it withholds rules)");
          if (!v["yes-withhold-rules"]) throw new Error("the A/B test withholds each eligible rule (checked, not critical) in a random share of agent sessions. Mark rules that must never be withheld with `intentry critical <id>`, then rerun with --yes-withhold-rules");
          const prevCfg = readAb(storePath);
          if (prevCfg?.enabled) throw new Error(`already running since ${prevCfg.startedAt.slice(0, 10)}; the share and analysis cannot change mid-test (disable first, which starts a new test)`);
          const cfg = abConfig({ share: v.share !== undefined ? Number(v.share) : undefined, minPerArm: v["min-per-arm"] !== undefined ? Number(v["min-per-arm"]) : undefined, by: "human" });
          writeAb(storePath, cfg);
          const eligible = loadStore(storePath).items.filter((i) => abEligible(i)).length;
          io.out(`A/B test on: each of ${eligible} eligible rule(s) is withheld in ${Math.round(cfg.share * 100)}% of agent sessions. Results: intentry ab report. Stop: intentry ab disable.`);
          return 0;
        }
        if (sub === "disable") {
          // stopping only tightens (every rule is delivered again), so anyone may do it
          const cfg = readAb(storePath);
          if (!cfg?.enabled) { io.out("A/B test is not running"); return 0; }
          writeAb(storePath, { ...cfg, enabled: false, stoppedAt: new Date().toISOString() });
          io.out("A/B test stopped; every rule is delivered again. Its results stay available: intentry ab report");
          return 0;
        }
        if (sub === "report" || sub === "status" || !sub) {
          const cfg = readAb(storePath);
          const rows = cfg ? abResults(readAllLog(storePath), loadStore(storePath).items, cfg) : [];
          io.out(v.json ? JSON.stringify({ config: cfg ?? null, rows }, null, 2) : renderAbReport(rows, cfg));
          return 0;
        }
        throw new Error("usage: intentry ab enable --share 0.1 --yes-withhold-rules | disable | report [--json]");
      }
      case "critical": {
        const store = loadStore(storePath);
        const [item] = resolveIds(store, [rest[0] ?? ""]);
        if (v.off) refuseAgentLoosening(`clearing critical on ${short(item!.id)}`);
        updateItem(store, item!.id, { critical: v.off ? undefined : true });
        saveStore(storePath, store);
        io.out(v.off ? `${short(item!.id)} is no longer critical: the A/B test may withhold it` : `${short(item!.id)} is critical: never withheld by the A/B test`);
        return 0;
      }
      case "report": {
        if (rest[0] !== "agents") throw new Error("usage: intentry report agents [--days 90] [--json]");
        const days = v.days ? Number(v.days) : 90;
        if (!(days > 0)) throw new Error("--days must be a positive number");
        const rows = agentReport(readAllLog(storePath), loadStore(storePath).items, { days });
        io.out(v.json ? JSON.stringify(rows, null, 2) : renderAgentReport(rows, { days }));
        return 0;
      }
      case "renames": {
        const root = gitRoot(cwd);
        if (!root) throw new Error("renames must run inside a git repository");
        const n = v.commits ? Number(v.commits) : 500;
        if (!(n >= 1 && n <= 100000)) throw new Error("--commits must be between 1 and 100000");
        const store = loadStore(storePath);
        const renames = fileRenames(root, n);
        const res = proposeRenames(store.items, renames, trackedFiles(root));
        if (rest[0] !== "apply") {
          io.out(v.json ? JSON.stringify({ scanned: renames.length, ...res }, null, 2) : renderRenames(res, { scanned: renames.length }));
          return 0;
        }
        // rewriting a rule's paths changes what its check guards, so a human accepts it (as with replacing a check)
        refuseAgentLoosening("rewriting rule paths after a rename");
        const ids = v.all ? res.proposals.map((p) => p.id) : resolveIds(store, rest.slice(1)).map((i) => i.id);
        if (!ids.length) throw new Error(v.all ? "no rule needs to follow a rename" : "usage: intentry renames apply <id...> | --all");
        let applied = 0;
        for (const id of ids) {
          const p = res.proposals.find((x) => x.id === id);
          if (!p) { io.err(`${short(id)}: no rename to follow`); continue; }
          updateItem(store, id, p.next);
          applied++;
          io.out(`${short(id)}: ${p.changes.map((c) => `${c.value} -> ${c.to}`).join(", ")}`);
        }
        saveStore(storePath, store);
        io.out(`updated ${applied} rule(s); see intentry history <id>`);
        return applied ? 0 : 1;
      }
      case "history": {
        if (!rest[0]) throw new Error("usage: intentry history <id>");
        const [item] = resolveIds(loadStore(storePath), [rest[0]]);
        const evs = historyOf(readLedger(ledgerPathFor(storePath)).events, item!.id);
        io.out(evs.map((e) => `${e.at}  ${e.op.padEnd(6)}  by ${e.actor}${e.op !== "evict" ? `  status=${e.item.status ?? "active"}${e.item.check ? ` check=${e.item.check.kind}` : ""}${e.item.rollout ? ` rollout=${e.item.rollout.mode}@${e.item.rollout.minPrecision}${e.item.rollout.forced ? "(forced)" : ""}` : ""}${e.item.waivers?.length ? ` waivers=${e.item.waivers.map((w) => w.id + (w.revokedAt ? "(revoked)" : "")).join(",")}` : ""}  "${e.item.text}"` : ""}`).join("\n") || "(no ledger history; item predates the ledger)");
        return 0;
      }
      case "retire": case "accept": case "reject": {
        const store = loadStore(storePath);
        const targets = v.all ? store.items.filter((i) => i.status === "pending") : resolveIds(store, rest);
        if (!targets.length) throw new Error(v.all ? "nothing pending" : `usage: intentry ${cmd} <id...>`);
        for (const t of targets) {
          if (cmd === "retire") {
            // retiring a rule switches its check off in verify, so it counts as removing the check
            if (t.check) refuseAgentLoosening(`retiring ${short(t.id)} (it has a ${t.check.kind} check)`);
            updateItem(store, t.id, { status: "stale" });
          }
          else if (cmd === "accept") {
            if (t.status !== "pending") throw new Error(`${short(t.id)} is not pending`);
            updateItem(store, t.id, { status: "active", actor: process.env.INTENTRY_AGENT || "human" });
          } else {
            if (t.status !== "pending") throw new Error(`${short(t.id)} is not pending`);
            updateItem(store, t.id, { status: "stale" });
          }
        }
        saveStore(storePath, store);
        io.out(`${cmd === "retire" ? "retired" : cmd === "accept" ? "accepted" : "rejected"} ${targets.length} item(s)`);
        return 0;
      }
      case "search": {
        const q = rest.join(" ").trim();
        if (!q) throw new Error("missing query");
        const budget = v.budget ? Number(v.budget) : 800;
        if (!Number.isFinite(budget) || budget < 50) throw new Error("--budget must be a number >= 50");
        const items = loadStore(storePath).items;
        const sel = searchContext(items, { query: q, budgetTokens: budget, semantic: await semantic(storePath, q, items, io) });
        io.out(sel.length ? sel.map((s) => `[${s.item.type}] ${s.item.text}`).join("\n") : "No relevant stored context.");
        return 0;
      }
      case "export": {
        const items = loadStore(storePath).items;
        const root = gitRoot(cwd) ?? cwd;
        const targets: { file: string; audience: Audience }[] = [];
        if (v.to) {
          if (v.file) throw new Error("use --to or --file, not both");
          for (const t of v.to.split(",").map((x) => x.trim()).filter(Boolean)) {
            if (t in PATH_TARGETS) {
              // one file per path group in the agent's own path-scoped rules folder; our old files there are replaced
              const dir = join(root, PATH_TARGETS[t as PathTarget].dir);
              const files = renderPathRules(t as PathTarget, pathGroups(items));
              const keep = new Set(files.map((x) => join(root, x.path)));
              if (existsSync(dir)) for (const name of readdirSync(dir)) {
                const p = join(dir, name);
                if (name.startsWith("intentry-") && !keep.has(p) && readFileSync(p, "utf8").includes(PATH_RULES_MARK)) { unlinkSync(p); io.out(`removed ${p} (no longer matches a rule)`); }
              }
              for (const x of files) { const p = join(root, x.path); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, x.content); io.out(`updated ${p}`); }
              if (!files.length) io.out(`${t}: no rule names a path, so there is nothing to scope (rules without a path belong in AGENTS.md)`);
              continue;
            }
            const spec = (EXPORT_TARGETS as Record<string, { file: string; audience: Audience }>)[t];
            if (!spec) throw new Error(`--to must be a comma list of: ${[...Object.keys(EXPORT_TARGETS), ...Object.keys(PATH_TARGETS)].join(", ")}`);
            targets.push({ file: join(root, spec.file), audience: spec.audience });
          }
        } else targets.push({ file: resolve(v.file ?? "AGENTS.md"), audience: "agent" });
        for (const t of targets) {
          const existing = existsSync(t.file) ? readFileSync(t.file, "utf8") : "";
          mkdirSync(dirname(t.file), { recursive: true });
          writeFileSync(t.file, upsertManagedBlock(existing, renderManagedBlock(items, t.audience)));
          io.out(`updated ${t.file}${t.audience === "reviewer" ? " (as rules for a PR reviewer)" : ""}`);
          for (const x of ruleFileWarnings([{ path: t.file.replace(/\\/g, "/"), text: readFileSync(t.file, "utf8") }])) io.out(`  warning: ${x.what}`);
        }
        return 0;
      }
      case "import": {
        const root = gitRoot(cwd) ?? cwd;
        if (v.learnings) {
          // rules another reviewer learned: always pending, never active, so a human decides
          const file = resolve(v.learnings);
          const store = loadStore(storePath);
          const raw = readFileSync(file, "utf8");
          const hiddenL = findHidden(raw, { bomOk: true });
          if (hiddenL.length) io.out(`warning: ${rel(root, file)} contains ${describeHidden(hiddenL)}. They are removed from the imported rules; inspect the file with: intentry scan ${rel(root, file)}`);
          const facts = parseLearnings(file, raw);
          const fresh = dedupeFacts(facts, store.items);
          io.out(`${rel(root, file)}: ${fresh.length} new learned rule(s) (${facts.length - fresh.length} already known)`);
          for (const x of fresh) io.out(`  ? [${x.type}] ${x.text}`);
          if (v["dry-run"]) { io.out(`\n(dry run) would add ${fresh.length} pending item(s).`); return 0; }
          saveFacts(store, fresh, `learnings:${rel(root, file)}`, "pending");
          saveStore(storePath, store);
          io.out(`\nadded ${fresh.length} as pending. Review: intentry list --pending · keep: intentry accept <id> · then a check starts warn-only: intentry check add <id> --kind ... --shadow`);
          return 0;
        }
        const files = rest.length ? rest.map((f) => resolve(f)) : findRulesFiles(root);
        if (!files.length) { io.out("No rules files found (looked for AGENTS.md, CLAUDE.md, GEMINI.md, .cursorrules, .cursor/rules/*, .github/copilot-instructions.md)."); return 0; }
        const store = loadStore(storePath);
        const provider = v.llm ? providerFromEnv() : undefined;
        if (v.llm && !provider) throw new Error("--llm needs INTENTRY_PROVIDER and INTENTRY_MODEL");
        let total = 0;
        for (const f of files) {
          const text = readSource(f);
          const hiddenF = findHidden(text, { bomOk: true });
          if (hiddenF.length) io.out(`warning: ${rel(root, f)} contains ${describeHidden(hiddenF)}. Its rules come in as pending, without them; inspect it with: intentry scan ${rel(root, f)}`);
          let facts = extractFacts(text);
          if (provider) facts = dedupeFacts([...facts, ...(await extractFactsLLM(provider, text)).facts]);
          const fresh = dedupeFacts(facts, store.items);
          io.out(`${rel(root, f)}: ${fresh.length} new (${facts.length - fresh.length} already known)`);
          for (const x of fresh) io.out(`  ${hiddenF.length ? "?" : "+"} [${x.type}] ${x.text}`);
          if (!v["dry-run"]) saveFacts(store, fresh, `import:${rel(root, f)}`, hiddenF.length ? "pending" : "active");
          total += fresh.length;
        }
        if (!v["dry-run"]) saveStore(storePath, store);
        io.out(v["dry-run"] ? `\n(dry run) would import ${total} item(s).` : `\nimported ${total} item(s). Review with: intentry list`);
        return 0;
      }
      case "capture": {
        const store = loadStore(storePath);
        const provider = v.llm ? providerFromEnv() : undefined;
        if (v.llm && !provider) throw new Error("--llm needs INTENTRY_PROVIDER and INTENTRY_MODEL");
        const sources: { source: string; text: string }[] = [];
        if (v.git) for (const c of gitCommitText(cwd, v.since ?? "60 days ago")) sources.push({ source: `capture:git:${c.hash}`, text: c.text });
        if (v["chat-file"]) sources.push({ source: "capture:chat", text: readChat(v["chat-file"]).filter((m) => m.role === "user").map((m) => m.text).join("\n") });
        if (v["text-file"]) sources.push({ source: `capture:file:${v["text-file"]}`, text: readSource(v["text-file"]) });
        if (!sources.length) throw new Error("capture needs --git, --chat-file or --text-file");
        let n = 0;
        for (const s of sources) {
          let facts = extractFacts(s.text);
          if (provider) facts = dedupeFacts([...facts, ...(await extractFactsLLM(provider, s.text)).facts]);
          n += saveFacts(store, facts, s.source, "pending").length; // captured text is untrusted: never active until a human accepts it
        }
        saveStore(storePath, store);
        io.out(`captured ${n} candidate(s) as pending. Review: intentry pending, then intentry accept <id> | --all`);
        return 0;
      }
      case "pending": {
        const p = loadStore(storePath).items.filter((i) => i.status === "pending");
        io.out(p.length ? p.map((i) => `${fmtItem(i)}  from ${i.source}`).join("\n") : "Nothing pending.");
        return 0;
      }
      case "check": {
        const [sub, id] = rest;
        const store = loadStore(storePath);
        if (sub === "suggest") {
          const [item] = resolveIds(store, [id ?? ""]);
          const s = suggestCheck(item!.text, { testCommand: detectTestCommand(storeProjectRoot(storePath, cwd)) });
          io.out(s ? `${s.spec.kind}: ${s.reason}${s.needsApproval ? ` (runs \`${(s.spec as any).run}\`; needs your approval via check add --kind command)` : ""}\n${JSON.stringify(s.spec)}` : "No automatic check fits this constraint; it needs human review.");
          return 0;
        }
        if (sub === "rm") {
          const [item] = resolveIds(store, [id ?? ""]);
          if (item!.check) refuseAgentLoosening(`check rm ${short(item!.id)}`);
          updateItem(store, item!.id, { check: undefined, rollout: undefined, waivers: undefined });
          saveStore(storePath, store);
          io.out(`removed check from ${short(item!.id)}`);
          return 0;
        }
        if (sub === "waive" || sub === "unwaive") {
          const inStore = store.items.some((i) => i.id === id || i.id.startsWith(id ?? "\0"));
          const repoRoot = gitRoot(cwd) ?? cwd;
          const cf = checksFileFor(repoRoot);
          const entry = !inStore && id && existsSync(cf) ? readChecksFile(cf).find((c) => c.id === id) : undefined;
          if (entry) {
            // the check lives in intentry.checks.json (CI, pre-commit): its waivers go to intentry.waivers.json
            const wfPath = join(repoRoot, WAIVERS_FILE);
            const wf = readWaiversFile(wfPath);
            if (sub === "waive") {
              refuseAgentLoosening(`a waiver on ${id}`);
              const w = makeWaiver({ check: entry.check, waivers: wf.waivers.filter((x) => x.check === id) }, { paths: v.paths?.split(","), allFiles: !!v["all-files"], reason: v.reason ?? "", until: v.until ?? "", by: "human" });
              writeWaiversFile(wfPath, { version: 1, waivers: [...wf.waivers, { check: entry.id, ...w }] });
              io.out(`waiver ${w.id}: ${entry.check.kind} check ${id} ignores ${w.paths ? w.paths.join(", ") : "everything"} until ${w.until.slice(0, 10)}, written to ${WAIVERS_FILE}.\nIt applies once that file is on the base: commit it on its own first (git add ${WAIVERS_FILE} && git commit), then your change. In a pull request it applies after merge.`);
              return 0;
            }
            const [, , wid] = rest;
            const mine = wf.waivers.filter((x) => x.check === id);
            if (!mine.some((x) => x.id === wid)) throw new Error(`no waiver ${wid} on ${id} in ${WAIVERS_FILE}`);
            const revoked = revokeWaiver(mine, wid ?? "");
            writeWaiversFile(wfPath, { version: 1, waivers: [...wf.waivers.filter((x) => x.check !== id), ...revoked.map((w) => ({ check: entry.id, ...w }))] });
            io.out(`revoked waiver ${wid} in ${WAIVERS_FILE}; commit the file and the check applies in full again`);
            return 0;
          }
          const [item] = resolveIds(store, [id ?? ""]);
          if (!item!.check) throw new Error(`${short(item!.id)} has no check`);
          if (sub === "waive") {
            // an exception loosens a check, so only a human grants one (same rule as check rm)
            refuseAgentLoosening(`a waiver on ${short(item!.id)}`);
            const w = makeWaiver(item!, { paths: v.paths?.split(","), allFiles: !!v["all-files"], reason: v.reason ?? "", until: v.until ?? "", by: "human" });
            updateItem(store, item!.id, { waivers: [...(item!.waivers ?? []), w] });
            saveStore(storePath, store);
            io.out(`waiver ${w.id}: ${item!.check.kind} check on ${short(item!.id)} ignores ${w.paths ? w.paths.join(", ") : "everything"} until ${w.until.slice(0, 10)}. verify will say when it ends.`);
            return 0;
          }
          const [, , wid] = rest;
          updateItem(store, item!.id, { waivers: revokeWaiver(item!.waivers ?? [], wid ?? "") });
          saveStore(storePath, store);
          io.out(`revoked waiver ${wid}; the check applies in full again`);
          return 0;
        }
        if (sub === "shadow" || sub === "label" || sub === "promote") {
          // these decide whether a check may block; an agent must not be able to loosen its own guardrails
          if (process.env.INTENTRY_AGENT) throw new Error(`check ${sub} changes whether a check blocks, so only a human may run it; refusing because INTENTRY_AGENT is set`);
          const [item] = resolveIds(store, [id ?? ""]);
          if (!item!.check) throw new Error(`${short(item!.id)} has no check`);
          if (sub === "shadow") {
            const r = startShadow(item!, v["min-precision"] !== undefined ? Number(v["min-precision"]) : undefined);
            updateItem(store, item!.id, { rollout: r });
            saveStore(storePath, store);
            io.out(`${short(item!.id)} is in shadow mode: verify warns instead of failing. It can block again once labelled hits reach ${Math.round(r.minPrecision * 100)}% precision (bar fixed now).\nGather evidence: intentry checks backtest --id ${item!.id}`);
            return 0;
          }
          if (!item!.rollout) throw new Error(`${short(item!.id)} is not in shadow mode (intentry check shadow <id>)`);
          if (sub === "label") {
            const [, , hit, label] = rest;
            const r = labelHit(item!.rollout, hit ?? "", label as "real" | "false");
            updateItem(store, item!.id, { rollout: r });
            saveStore(storePath, store);
            const s = rolloutSummary(r);
            io.out(`labelled ${label}. ${s.real} real, ${s.falseAlarms} false, ${s.unlabelled} unlabelled${s.precision === undefined ? "" : ` · precision ${Math.round(s.precision * 100)}%`}`);
            return 0;
          }
          const d = promotionDecision(item!.rollout, { force: !!v.force });
          if (!d.ok) { io.err(`not promoted: ${d.reason}`); return 1; }
          updateItem(store, item!.id, { rollout: promote(item!.rollout, d.forced) });
          saveStore(storePath, store);
          io.out(`promoted: ${short(item!.id)} blocks again. ${d.reason}`);
          return 0;
        }
        if (sub !== "add") throw new Error("usage: intentry check suggest|add|rm|shadow|label|promote|waive|unwaive <id>");
        const [item] = resolveIds(store, [id ?? ""]);
        if (item!.type !== "constraint") throw new Error("checks can only be attached to constraints");
        let spec: CheckSpec;
        if (v.ignore !== undefined && v.kind !== "no-loosening") throw new Error("--ignore only applies to --kind no-loosening");
        switch (v.kind) {
          case "no-new-deps": spec = { kind: "no-new-deps", ...(v.lockfiles ? { lockfiles: true } : {}) }; break;
          case "no-loosening": {
            const ignore = (v.ignore ?? "").split(",").map((p) => p.trim()).filter(Boolean);
            const bad = ignore.filter((x) => !(LOOSENING_IGNORABLE as readonly string[]).includes(x));
            if (bad.length) throw new Error(`--ignore must be one of: ${LOOSENING_IGNORABLE.join(", ")} (got ${bad.join(", ")})`);
            spec = { kind: "no-loosening", ...(ignore.length ? { ignore: ignore as "suppressions"[] } : {}) };
            break;
          }
          case "hidden-unicode": spec = { kind: "hidden-unicode", ...(v.paths ? { paths: v.paths.split(",").map((p) => p.trim()).filter(Boolean) } : {}) }; break;
          case "public-api": spec = { kind: "public-api", ...(v.paths ? { paths: v.paths.split(",").map((p) => p.trim()).filter(Boolean) } : {}) }; break;
          case "protected-paths": {
            const paths = (v.paths ?? "").split(",").map((p) => p.trim()).filter(Boolean);
            if (v.preset) {
              const preset = CHECK_PRESETS[v.preset];
              if (!preset) throw new Error(`--preset must be one of: ${Object.keys(CHECK_PRESETS).join(", ")}`);
              paths.push(...preset.filter((p) => !paths.includes(p)));
            }
            if (!paths.length) throw new Error("--paths or --preset is required for protected-paths (comma-separated globs)");
            spec = { kind: "protected-paths", paths };
            break;
          }
          case "command": {
            if (!v.run?.trim()) throw new Error("--run is required for command checks");
            if (process.env.INTENTRY_AGENT) throw new Error("command checks must be approved by a human; refusing because INTENTRY_AGENT is set (this looks like an agent session)");
            spec = { kind: "command", run: v.run.trim(), label: v.label, approvedBy: "human", approvedAt: new Date().toISOString() };
            break;
          }
          default: throw new Error("--kind must be no-new-deps|public-api|protected-paths|no-loosening|hidden-unicode|command");
        }
        const previous = item!.check; // one check per rule: say so when replacing one
        // an agent may add a check to a rule that has none, but not swap out one that exists (it could narrow it)
        if (previous) refuseAgentLoosening(`replacing the ${previous.kind} check on ${short(item!.id)}`);
        // a new or replaced check starts fresh; --shadow starts it warn-only with a precision bar fixed now
        const rollout = v.shadow ? startShadow({}, v["min-precision"] !== undefined ? Number(v["min-precision"]) : undefined) : undefined;
        updateItem(store, item!.id, { check: spec, rollout, waivers: undefined }); // waivers were granted for the old check
        saveStore(storePath, store);
        io.out(`attached ${spec.kind} check to ${short(item!.id)}${previous ? ` (replaced its ${previous.kind} check)` : ""}${rollout ? ` in shadow mode (warns only until labelled hits reach ${Math.round(rollout.minPrecision * 100)}% precision)` : ""}${spec.kind === "command" ? `\nverify will run: ${spec.run}` : ""}`);
        return 0;
      }
      case "checks": {
        if (rest[0] === "selftest") {
          // same check source as verify: the ledger, or the committed checks file (CI)
          const root = gitRoot(cwd);
          const fromStore = loadStore(storePath).items.filter((i) => i.type === "constraint" && i.check && isUsable(i));
          const checksFile = v["checks-file"] ? resolve(v["checks-file"]) : checksFileFor(root ?? cwd);
          const items = fromStore.length && !v["checks-file"] ? fromStore : existsSync(checksFile) ? readChecksFile(checksFile) : fromStore;
          const repoFiles = root ? trackedFiles(root) : undefined;
          const results = selfTestChecks(items, { strict: !!v.strict, repoFiles, ecosystems: repoFiles ? ecosystemsOf(repoFiles) : undefined });
          logEvent(storePath, { channel: "cli", event: "selftest", result: `${results.filter((r) => r.status === "failed").length} failed / ${results.length}` });
          io.out(v.json ? JSON.stringify(results, null, 2) : renderSelfTest(results, { verbose: !!v.verbose }));
          return selfTestExitCode(results);
        }
        if (rest[0] === "waivers") {
          const root = gitRoot(cwd) ?? cwd;
          const fileWaivers = readWaiversFile(join(root, WAIVERS_FILE)).waivers;
          const fileChecks = existsSync(checksFileFor(root)) ? readChecksFile(checksFileFor(root)) : [];
          const fromFile = withFileWaivers(fileChecks.map((c) => ({ id: c.id, text: c.text, check: c.check, waivers: c.waivers }) as Pick<ContextItem, "id" | "text" | "check" | "waivers">), fileWaivers).filter((i) => i.waivers?.length);
          const items = [...loadStore(storePath).items.filter((i) => i.waivers?.length), ...fromFile];
          const now = new Date();
          io.out(v.json ? JSON.stringify(items.flatMap((i) => i.waivers!.filter((w) => v.all || waiverState(w, now) === "active").map((w) => ({ itemId: i.id, text: i.text, kind: i.check?.kind, state: waiverState(w, now), ...w }))), null, 2) : renderWaivers(items, { all: !!v.all, now }));
          return 0;
        }
        if (rest[0] === "rollout") {
          const items = loadStore(storePath).items;
          io.out(v.json ? JSON.stringify(items.filter((i) => i.rollout?.mode === "shadow").map((i) => ({ id: i.id, text: i.text, kind: i.check?.kind, rollout: i.rollout, summary: rolloutSummary(i.rollout!), decision: promotionDecision(i.rollout) })), null, 2) : renderRollout(items));
          return 0;
        }
        if (rest[0] === "backtest") {
          const root = gitRoot(cwd);
          if (!root) throw new Error("backtest must run inside a git repository");
          const n = v.commits ? Number(v.commits) : 50;
          if (!(n >= 1 && n <= 5000)) throw new Error("--commits must be between 1 and 5000");
          const store = loadStore(storePath);
          let items = store.items.filter((i) => i.type === "constraint" && i.check && isUsable(i));
          if (v.id) items = resolveIds(store, [v.id]);
          const commits = recentCommits(root, n);
          const res = backtest(items, commits);
          // hits become evidence only for checks in shadow mode; for the rest the replay is informational
          let recorded = 0;
          for (const it of items.filter((i) => i.rollout?.mode === "shadow")) {
            const { rollout, added } = addHits(it.rollout!, backtestHitsToRollout(res.hits.filter((h) => h.id === it.id)));
            if (added) { updateItem(store, it.id, { rollout }); recorded += added; }
          }
          if (recorded) saveStore(storePath, store);
          if (v.json) { io.out(JSON.stringify({ commits: commits.length, ...res, recorded }, null, 2)); return 0; }
          const lines = [`replayed ${items.length} check(s) over ${commits.length} commit(s)`];
          for (const it of items) {
            const hs = res.hits.filter((h) => h.id === it.id);
            const tag = res.skipped.includes(it.id) ? "SKIP" : it.rollout?.mode === "shadow" ? "SHADOW" : "ACTIVE";
            lines.push(`${tag.padEnd(6)}  [${it.check!.kind}] ${it.text}  (${it.id})  ${res.skipped.includes(it.id) ? "command checks are never replayed" : `would have flagged ${hs.length} of ${commits.length} commits`}`);
            for (const h of hs.slice(0, 20)) lines.push(`          ${h.ref.slice(0, 10)}  "${h.subject.slice(0, 60)}"  ${h.details.slice(0, 2).join("; ")}`);
            if (hs.length > 20) lines.push(`          ... and ${hs.length - 20} more (--json for all)`);
          }
          for (const e of res.errors.slice(0, 10)) lines.push(`ERR     ${e.id} at ${e.ref.slice(0, 10)}: ${e.message}`);
          lines.push("", recorded ? `recorded ${recorded} new hit(s) as evidence. Label them: intentry checks rollout` : items.some((i) => i.rollout?.mode === "shadow") ? "no new hits to record." : "Nothing recorded: only checks in shadow mode collect evidence (intentry check shadow <id>).");
          io.out(lines.join("\n"));
          return 0;
        }
        if (rest[0] !== "export") throw new Error("usage: intentry checks export | selftest | backtest | rollout");
        const file = resolve(v.file ?? checksFileFor(gitRoot(cwd) ?? cwd));
        const f = exportChecks(loadStore(storePath).items);
        writeChecksFile(file, f);
        io.out(`wrote ${f.checks.length} check(s) to ${file}. Commit it so CI (intentry verify) can use it.`);
        return 0;
      }
      case "record": {
        // commit records (B2): which checks a commit was held to, and the verdict, as a git note
        const root = gitRoot(cwd);
        if (v.hook) {
          // post-commit hook: attach the pre-commit result if it saw exactly this tree; never fail, never get in the way
          try {
            const head = root ? commitInfo(root, "HEAD") : undefined;
            if (root && head) {
              const pending = takePending(storePath, head.tree);
              writeNote(root, head.sha, pending ? { ...pending, commit: head.sha } : unverifiedRecord({
                commit: head.sha, tree: head.tree, at: new Date(), version: VERSION,
                note: "Intentry's pre-commit check did not run for this commit (committed with --no-verify, without the pre-commit hook, or files changed after the check).",
              }));
            }
          } catch (e) {
            // never get in the way of a commit, but say so: a silent failure looks like a commit nobody checked
            io.err(`intentry: could not attach the commit record: ${(e as Error).message.split("\n")[0]}`);
          }
          return 0;
        }
        if (!root) throw new Error("record must run inside a git repository");
        const sub = rest[0];
        if (sub === "show") {
          const c = commitInfo(root, rest[1] ?? "HEAD");
          if (!c) throw new Error(`no such commit: ${rest[1] ?? "HEAD"}`);
          const rec = readNote(root, c.sha);
          io.out(v.json ? JSON.stringify(rec ?? null, null, 2) : rec ? renderRecord(rec) : `No Intentry record for ${c.sha.slice(0, 11)}. Replay the checks to make one: intentry record ${c.sha.slice(0, 11)}`);
          return 0;
        }
        if (sub === "list") {
          const n = Math.max(1, Math.min(500, Number(v.commits ?? 20) || 20));
          const rows = listRecords(root, n);
          if (v.json) { io.out(JSON.stringify(rows, null, 2)); return 0; }
          for (const r of rows) io.out(`${r.sha.slice(0, 11)}  ${(r.record?.verdict ?? "no record").padEnd(10)}  ${(r.record ? recordSummary(r.record) : "").padEnd(18)}  ${r.subject}`);
          if (!rows.some((r) => r.record)) io.out(`\nNo records yet. Record new commits: intentry init --records. Replay an old one: intentry record <commit>. Records pushed by others: git fetch origin refs/notes/${NOTES_REF}:refs/notes/${NOTES_REF}`);
          return 0;
        }
        const c = commitInfo(root, sub ?? "HEAD");
        if (!c) throw new Error(`no such commit: ${sub}`);
        const prior = readNote(root, c.sha);
        if (prior?.gate === "pre-commit" && !v.force && !v["dry-run"]) {
          io.out(`${c.sha.slice(0, 11)} already has a record from the pre-commit hook, which saw exactly this commit's files. To replace it with a replay: intentry record ${c.sha.slice(0, 11)} --force`);
          return 1;
        }
        const repo = commitRepoView(root, c.sha);
        // git times have one-second resolution: a rule added in the commit's own second counts as in force
        const asOf = new Date(c.at.getTime() + 999);
        const events = readLedger(ledgerPathFor(storePath)).events;
        let items: Parameters<typeof runChecks>[0] = events.length ? itemsAt(events, asOf).filter((i) => i.type === "constraint" && i.check) : [];
        let source: "store" | "checks-file" = "store";
        if (!items.length) {
          const t = repo.readBase(CHECKS_FILE);
          if (t) { try { items = parseChecksFile(t); source = "checks-file"; } catch { /* not a checks file at that commit */ } }
        }
        items = withFileWaivers(items, parseWaivers(repo.readBase(WAIVERS_FILE)));
        const results = runChecks(items, repo, asOf);
        const now = new Date();
        const rec = buildRecord({ commit: c.sha, tree: c.tree, gate: "replay", at: now, asOf, version: VERSION, source, items, results,
          note: `Checks replayed on ${now.toISOString().slice(0, 10)} against the commit's own diff, with the rules as they stood at ${c.at.toISOString()}.` });
        if (!v["dry-run"]) writeNote(root, c.sha, rec);
        io.out(v.json ? JSON.stringify(rec, null, 2) : renderRecord(rec) + (v["dry-run"] ? "\n\n(dry run: no note written)" : `\n\nwritten to refs/notes/${NOTES_REF}`));
        return 0;
      }
      case "verify": {
        const root = gitRoot(cwd);
        if (!root) throw new Error("verify must run inside a git repository");
        const repo = gitRepoView(root, { base: v.base, staged: v.staged, allowCommands: !v["no-commands"] });
        const store = loadStore(storePath);
        const fromStore = store.items.filter((i) => i.type === "constraint" && i.check && isUsable(i));
        const checksFile = v["checks-file"] ? resolve(v["checks-file"]) : checksFileFor(root);
        const chosen: Parameters<typeof runChecks>[0] = fromStore.length && !v["checks-file"] ? fromStore : existsSync(checksFile) ? readChecksFile(checksFile) : fromStore;
        // waivers in intentry.waivers.json count only as they stand on the base, so a change cannot waive its own checks
        const baseWaivers = repo.readBase(WAIVERS_FILE), curWaivers = repo.readCurrent(WAIVERS_FILE);
        const items = withFileWaivers(chosen, parseWaivers(baseWaivers));
        const waiverNote = (baseWaivers ?? "") !== (curWaivers ?? "")
          ? `note: ${WAIVERS_FILE} changes in this diff. Waivers apply only as they stand on the base${v.base ? ` (${v.base})` : ""}, so commit or merge that file first; a change cannot waive its own checks.`
          : undefined;
        const results = runChecks(items, repo);
        if (v.staged && !v["no-record"]) {
          // the post-commit hook attaches this to the commit as its record (B2), if the commit has exactly this tree
          const tree = stagedTree(root);
          if (tree) savePending(storePath, buildRecord({ tree, gate: "pre-commit", at: new Date(), version: VERSION, source: chosen === fromStore ? "store" : "checks-file", items, results }));
        }
        if (!v["no-record"] && fromStore.length) {
          for (const r of results) {
            const it = store.items.find((i) => i.id === r.id);
            if (!it) continue;
            if (r.status === "warn" && it.rollout?.mode === "shadow") {
              // a shadow violation is evidence for the promotion decision, not a strike against the rule
              const { rollout, added } = addHits(it.rollout, [{ key: shadowHitKey(r.details), source: "shadow", at: new Date().toISOString(), details: r.details.filter((d) => !d.startsWith("(shadow mode")) }]);
              if (added) updateItem(store, it.id, { rollout });
            } else if (r.status !== "skipped" && r.status !== "warn") updateItem(store, it.id, verifyPatch(it, r.status));
          }
          saveStore(storePath, store);
        }
        logEvent(storePath, { channel: "cli", event: "verify", result: `${results.filter((r) => r.status === "violation").length} violations / ${results.length}` });
        if (!v["no-record"]) {
          // one outcome line per rule: which agent session it follows, and whether the rule was delivered there (#5, #6, #7, #9)
          const a = attribute(readAllLog(storePath), new Date(), process.env.INTENTRY_AGENT || undefined);
          for (const e of outcomeEntries(results, a)) logEvent(storePath, e as any);
        }
        if (v.markdown) writeFileSync(resolve(v.markdown), renderMarkdown(results, { base: v.base }) + (waiverNote ? `\n\n> ${waiverNote}` : "") + "\n");
        if (v.sarif) writeFileSync(resolve(v.sarif), renderSarif(results, VERSION) + "\n");
        if (v.annotations) for (const line of renderAnnotations(results)) io.out(line);
        io.out(v.json ? JSON.stringify(results, null, 2) : renderReport(results));
        if (waiverNote && !v.json) io.out(`\n${waiverNote}`);
        return exitCodeFor(results);
      }
      case "team": {
        // shared rules between ledgers through a committed intentry.rules.jsonl (#12, docs/TEAM-RULES.md)
        const sub = rest[0];
        const root = gitRoot(cwd) ?? cwd;
        const file = v.file ? resolve(v.file) : join(root, TEAM_FILE);
        const store = loadStore(storePath);
        if (sub === "export") {
          const existing = existsSync(file) ? parseTeamRules(readFileSync(file, "utf8")) : [];
          const ids = rest.slice(1).length ? resolveIds(store, rest.slice(1)).map((i) => i.id) : [];
          if (!ids.length && !v.all && !existing.length) throw new Error("say which rules to share: intentry team export <id...> | --all (accepted constraints and decisions only)");
          const r = exportTeam(store.items, existing, { ids, all: !!v.all });
          if (!v["dry-run"]) writeFileSync(file, renderTeamFile(r.rules));
          // without merge=union, two people adding rules at the same place get a git conflict
          const ga = join(root, ".gitattributes");
          const gaText = existsSync(ga) ? readFileSync(ga, "utf8") : "";
          if (!v["dry-run"] && !v.file && !gaText.split(/\r?\n/).some((l) => l.trim() === TEAM_GITATTRIBUTES)) {
            writeFileSync(ga, gaText + (gaText && !gaText.endsWith("\n") ? "\n" : "") + TEAM_GITATTRIBUTES + "\n");
            io.out(`added "${TEAM_GITATTRIBUTES}" to .gitattributes so concurrent additions merge cleanly; commit it too`);
          }
          io.out(`${v["dry-run"] ? "would write" : "wrote"} ${TEAM_FILE}: ${r.added.length} added, ${r.updated.length} updated, ${r.retired.length} retired, ${r.rules.filter((x) => !x.retired).length} active rule(s) in total`);
          for (const k of r.skipped) io.out(`  skipped ${short(k.id)}: ${k.why}`);
          if (!v["dry-run"] && (r.added.length || r.updated.length || r.retired.length)) io.out(`Commit ${TEAM_FILE}; teammates get it with \`intentry team sync\`.`);
          return 0;
        }
        if (sub === "sync") {
          if (!existsSync(file)) throw new Error(`no ${TEAM_FILE} here; a teammate creates it with \`intentry team export\``);
          const plan = planSync(store.items, parseTeamRules(readFileSync(file, "utf8")));
          const loose = plan.filter((a) => (a.op === "retire" || a.op === "update") && a.loosens);
          if (loose.length && !v["dry-run"]) refuseAgentLoosening(`team sync (${loose.length} change(s) switch off or alter a check)`);
          for (const a of plan) {
            const label = a.op === "add" ? "add   " : a.op === "update" ? "update" : a.op === "retire" ? "retire" : "skip  ";
            io.out(`${label} ${stripHidden(a.rule.text).slice(0, 80)}${a.op === "skip" ? `  (${a.why})` : a.op === "add" && a.hold ? `  (pending: it ${a.hold})` : ""}${(a.op === "retire" || a.op === "update") && a.loosens ? "  [changes a check]" : ""}`);
            if (v["dry-run"]) continue;
            if (a.op === "add") addItem(store, { type: a.rule.type, text: a.rule.text, source: `team:${a.rule.key}`, actor: "team", ...(a.hold ? { status: "pending" as const } : {}), ...(shareableCheck(a.rule.check) ? { check: shareableCheck(a.rule.check) } : {}) });
            else if (a.op === "update") updateItem(store, a.id, { text: a.rule.text, check: shareableCheck(a.rule.check) });
            else if (a.op === "retire") updateItem(store, a.id, { status: "stale" });
          }
          if (!v["dry-run"]) saveStore(storePath, store);
          const n = (op: string) => plan.filter((a) => a.op === op).length;
          io.out(`${v["dry-run"] ? "would sync" : "synced"}: ${n("add")} added, ${n("update")} updated, ${n("retire")} retired, ${n("skip")} skipped${plan.some((a) => a.rule.check?.kind === "command") ? ". Command checks arrive unapproved; approve each with \`intentry check add <id> --kind command --run ...\`" : ""}`);
          return 0;
        }
        throw new Error("usage: intentry team export <id...> | --all [--dry-run] [--file F]  ·  intentry team sync [--dry-run] [--file F]");
      }
      case "feedback": {
        const a = v.action as any;
        if (!["accepted", "edited", "rejected", "ignored"].includes(a)) throw new Error("--action must be accepted|edited|rejected|ignored");
        if (v.strategy && !["direct", "diagnose", "verify", "plan"].includes(v.strategy)) throw new Error("--strategy must be direct|diagnose|verify|plan");
        if (v.outcome && !["solved", "not_solved", "unknown"].includes(v.outcome)) throw new Error("--outcome must be solved|not_solved|unknown");
        const store = loadStore(storePath);
        addFeedback(store, { action: a, outcome: v.outcome as any, strategy: v.strategy as any, mode: v.mode });
        saveStore(storePath, store);
        io.out("feedback recorded");
        return 0;
      }
      case "map": {
        const budget = v.budget ? Number(v.budget) : 800;
        io.out(renderRepoMap(buildRepoMap(gitRoot(cwd) ?? cwd), { query: v.query ?? rest.join(" "), budgetTokens: budget }) || "(no source files found)");
        return 0;
      }
      case "log": {
        const n = v.tail ? Number(v.tail) : 20;
        const entries = readLog(storePath, n);
        io.out(entries.length ? entries.map((e) => (e.event === "load"
          ? `${e.at}  ${e.channel.padEnd(4)} load    ${e.files?.[0] ?? ""} (${[e.loadReason, e.memoryType, e.trigger ? `for ${e.trigger}` : ""].filter(Boolean).join(", ")})`
          : `${e.at}  ${e.channel.padEnd(4)} ${e.event.padEnd(7)} ${e.actor ?? ""} ${e.itemIds ? `${e.itemIds.length} items` : ""} ${e.chars ? `${e.chars} chars` : ""} ${e.result ?? ""}`).replace(/\s+$/, "")).join("\n") : `No log entries yet (${logPathFor(storePath)}).`);
        return 0;
      }
      case "init": {
        const distDir = dirname(fileURLToPath(import.meta.url));
        const targets: ("claude" | "cursor" | "vscode" | "codex")[] = [];
        if (v.claude || (!v.cursor && !v.vscode && !v.codex)) targets.push("claude");
        if (v.cursor) targets.push("cursor");
        if (v.vscode) targets.push("vscode");
        if (v.codex) targets.push("codex");
        const mode = v.npx ? "npx" : "node";
        const r = initProject({ cwd, distDir, targets, mode, hook: !v["no-hook"], logLoads: !!v["log-loads"], stopChecks: !!v["stop-checks"] });
        for (const c of r.changed) io.out(`updated  ${c}`);
        for (const u of r.unchanged) io.out(`ok       ${u} (already up to date)`);
        if (v["pre-commit"] || v.records) {
          const command = mode === "npx" ? "npx -y intentry" : `node "${join(distDir, "cli.js")}"`;
          const h = installPreCommit(cwd, command);
          io.out(h.status === "refused" ? `skipped  ${h.path} (an existing pre-commit hook is not Intentry's; add \`${command} verify --staged\` to it yourself)` : `${h.status === "installed" ? "updated " : "ok      "} ${h.path}`);
          if (v.records) {
            const p = installPostCommit(gitRoot(cwd)!, command);
            io.out(p.status === "refused" ? `skipped  ${p.path} (an existing post-commit hook is not Intentry's; add \`${command} record --hook\` to it yourself)` : `${p.status === "installed" ? "updated " : "ok      "} ${p.path}`);
            io.out(`\nCommit records go to git notes (refs/notes/${NOTES_REF}); they stay on this machine until you push them: git push origin refs/notes/${NOTES_REF}\nTo keep them through rebase: git config notes.rewriteRef refs/notes/${NOTES_REF}`);
          }
        }
        if (v.codex) io.out("\n" + codexInstructions({ mode, distDir }, { stopChecks: !!v["stop-checks"] }));
        try {
          // a hint only: which of the user's own rules a check could verify; init never fails because of it
          const rf = findRulesFiles(cwd);
          if (rf.length) {
            const a = auditProject(cwd, rf, storePath, checksFileFor(cwd));
            const can = a.counts.checkable + a.counts["needs-approval"] + a.counts["already-checked"];
            if (a.counts.total) io.out(`\nYour rules files have ${a.counts.total} rule${a.counts.total === 1 ? "" : "s"}; ${can} can be checked by Intentry${a.counts["already-checked"] ? ` (${a.counts["already-checked"]} already ${a.counts["already-checked"] === 1 ? "is" : "are"})` : ""}. See: intentry audit-rules`);
          }
        } catch { /* ignore */ }
        io.out("\nNext: restart your agent, then run `intentry doctor --live` to confirm it is connected.");
        return 0;
      }
      case "drift": {
        // rules files that different agents read, compared with each other (B6); a report only
        const root = gitRoot(cwd) ?? cwd;
        const files = rest.length ? rest.map((f) => resolve(f)) : findRulesFiles(root);
        if (!files.length) { io.out(NO_RULES_FILES); return 0; }
        const report = detectDrift(files.map((f) => ({ path: rel(root, f), text: readSource(f) })));
        io.out(v.json ? JSON.stringify(report, null, 2) : renderDrift(report, { all: !!v.all }));
        return v.strict && (report.conflicts.length || report.diverged.length || report.managedBlocksDiffer) ? 1 : 0;
      }
      case "audit-rules": {
        const root = gitRoot(cwd) ?? cwd;
        const files = rest.length ? rest.map((f) => resolve(f)) : findRulesFiles(root);
        if (!files.length) { io.out(NO_RULES_FILES); return 0; }
        const checksFile = v["checks-file"] ? resolve(v["checks-file"]) : checksFileFor(root);
        // --write must not touch a checks file it cannot read: fail before printing anything
        const raw = v.write ? readChecksFileRaw(checksFile) : undefined;
        const report = auditProject(root, files, storePath, checksFile, v.json ? io.err : io.out);
        let added = 0;
        if (v.write) {
          const f = raw ?? { version: 1 as const, checks: [] as any[] };
          const have = new Set(f.checks.map((c: any) => c?.id));
          const add = report.proposals.filter((p) => !have.has(p.id));
          if (add.length) {
            f.checks.push(...add.map((p) => ({ id: p.id, text: redact(p.text).text, check: p.check, rollout: p.rollout })));
            const tmp = `${checksFile}.${process.pid}.tmp`;
            writeFileSync(tmp, JSON.stringify(f, null, 2) + "\n");
            renameSync(tmp, checksFile);
            added = add.length;
          }
        }
        if (v.json) { io.out(JSON.stringify(report, null, 2)); return 0; }
        io.out(renderAudit(report, { all: !!v.all, hint: !v.write }));
        if (v.write) {
          io.out(added
            ? `\nadded ${added} check(s) to ${rel(root, checksFile)} in shadow mode: they warn, never block. Commit the file so CI and the hooks use it. When a check has proven itself, delete its "rollout" line to make it block.`
            : `\nNothing to add to ${rel(root, checksFile)}.`);
        }
        return 0;
      }
      case "scan": {
        // A4: hidden Unicode and injection-style phrases in instruction files and in stored rules
        const root = gitRoot(cwd) ?? cwd;
        const files = rest.length ? rest.map((f) => resolve(f)) : instructionFiles(root);
        for (const f of files) if (!existsSync(f)) throw new Error(`file not found: ${f}`);
        const store = loadStore(storePath);
        const items = rest.length ? [] : store.items;
        const targets = scanTargets(root, files, items);
        if (v.fix) {
          let changed = false;
          for (const t of targets) {
            if (!t.hidden.length) continue;
            if (t.kind === "file") fixFile(resolve(root, t.where));
            else {
              const item = store.items.find((i) => i.id === t.where)!;
              const clean = stripHidden(item.text).trim();
              // nothing visible left: the rule was hidden text only, so retire it rather than keep an empty rule
              updateItem(store, item.id, clean ? { text: clean } : { status: "stale" });
              changed = true;
            }
          }
          if (changed) saveStore(storePath, store);
        }
        if (v.json) io.out(JSON.stringify(targets.map((t) => ({ ...t, hidden: t.hidden.map(({ line, col, cp, kind, name }) => ({ line, col, codePoint: cp, kind, name })) })), null, 2));
        else io.out(renderScan(targets, { files: files.length, rules: items.length, reveal: !!v.reveal, fixed: !!v.fix }));
        return !v.fix && targets.some((t) => t.hidden.length) ? 1 : 0;
      }
      case "lint": {
        // B7: advice on wording, with sources; never changes a rule
        const text = rest.join(" ").trim();
        const items: ContextItem[] = text
          ? [{ id: "(draft)", type: "constraint", text, createdAt: new Date().toISOString() }]
          : loadStore(storePath).items.filter((i) => (i.type === "constraint" || i.type === "decision") && (isUsable(i) || i.status === "pending"));
        const rows = lintItems(items);
        io.out(v.json ? JSON.stringify(rows.map((r) => ({ id: r.item.id, text: r.item.text, notes: r.notes })), null, 2) : renderLint(rows, items.length));
        return 0;
      }
      case "doctor": {
        if (v.live) {
          const f = await liveDoctor(cwd, storePath);
          io.out(renderFindings(f));
          return f.some((x) => x.status === "fail") ? 1 : 0;
        }
        const checks: [string, boolean, string][] = [];
        const [major, minor] = process.versions.node.split(".").map(Number) as [number, number];
        checks.push(["node >= 22", major >= 22, `found ${process.versions.node}${major === 22 && minor < 6 ? " (study scripts need 22.6+)" : ""}`]);
        const here = dirname(fileURLToPath(import.meta.url));
        for (const f of ["mcp.js", "hook.js", "cli.js"]) checks.push([`dist/${f} present`, existsSync(join(here, f)), join(here, f)]);
        try { mkdirSync(dirname(storePath), { recursive: true }); accessSync(dirname(storePath), constants.W_OK); checks.push(["store dir writable", true, storePath]); }
        catch (e) { checks.push(["store dir writable", false, (e as Error).message]); }
        try { const p = providerFromEnv(); checks.push(["LLM provider config", true, p ? p.name : "none (template mode, fully offline)"]); }
        catch (e) { checks.push(["LLM provider config", false, (e as Error).message]); }
        try { const e = embedderFromEnv(); checks.push(["embeddings config", true, e ? `${e.name} ${e.model}` : "none (keyword search)"]); }
        catch (e) { checks.push(["embeddings config", false, (e as Error).message]); }
        const lb = readLedger(ledgerPathFor(storePath)).badLines;
        checks.push(["ledger readable", true, lb ? `${lb} unreadable line(s) skipped` : ledgerPathFor(storePath)]);
        for (const [n, ok, d] of checks) io.out(`${ok ? "PASS" : "FAIL"}  ${n}  (${d})`);
        const root = gitRoot(cwd);
        if (root) {
          const ruleFiles = trackedFiles(root).filter(isRuleFile).map((p) => ({ path: p, text: readFileSync(join(root, p), "utf8") }));
          const w = ruleFileWarnings(ruleFiles);
          io.out(`${w.length ? "WARN" : "PASS"}  rule file sizes  (${ruleFiles.length} rule file(s)${w.length ? "" : ", all within agent limits"})`);
          for (const x of w) io.out(`      ${x.file}: ${x.what}`);
        }
        // A4: hidden Unicode in what agents read
        const scanned = scanTargets(root ?? cwd, instructionFiles(root ?? cwd), loadStore(storePath).items).filter((t) => t.hidden.length);
        const nHidden = scanned.reduce((n, t) => n + t.hidden.length, 0);
        io.out(`${nHidden ? "FAIL" : "PASS"}  hidden Unicode in rules  (${nHidden ? `${nHidden} character(s) in ${scanned.map((t) => t.kind === "file" ? t.where : `rule ${short(t.where)}`).join(", ")}; see intentry scan` : "none in rules files or stored rules"})`);
        io.out("\nFor an end-to-end check with your agent's real config: intentry doctor --live");
        return checks.every((c) => c[1]) && !nHidden ? 0 : 1;
      }
      default:
        io.err(`unknown command: ${cmd}\n\n${HELP}`);
        return 64;
    }
  } catch (e) {
    io.err(`error: ${(e as Error).message}`);
    return 1;
  }
}

if (isMain(import.meta.url)) {
  run(process.argv.slice(2)).then((c) => process.exit(c));
}
