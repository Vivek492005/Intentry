import type { CheckSpec, ContextItem } from "./types.js";
import { describeHidden, findHidden, type HiddenChar } from "./integrity.js";
import { applyWaivers } from "./waivers.js";
import { looseningFindings, LOOSENING_IGNORABLE } from "./loosening.js";

/**
 * Executable checks (#7): turn a constraint into something a machine can decide from a diff.
 * Pure logic: all repository access goes through the RepoView adapter (git implementation in src/verify.ts).
 */

export interface RepoView {
  /** Paths (repo-relative, forward slashes) changed between base and current, including added/deleted. */
  changedFiles(): string[];
  /** File content at the base revision, or undefined if it did not exist. */
  readBase(path: string): string | undefined;
  /** Current file content (working tree or index), or undefined if deleted. */
  readCurrent(path: string): string | undefined;
  /** Run a shell command; only ever called for human-approved `command` checks. */
  run?(cmd: string, timeoutSec: number): { code: number; output: string };
}

/** "warn": a violation by a check in shadow mode (rollout.ts). It is reported but never blocks. */
export type CheckStatus = "pass" | "violation" | "warn" | "error" | "skipped";
export interface CheckResult { id: string; text: string; kind: CheckSpec["kind"]; status: CheckStatus; details: string[]; /** files the violation is in, when the check knows them */ files?: string[] }

// ---------- dependency manifests ----------

const MANIFESTS = /(^|\/)(package\.json|composer\.json|requirements[^/]*\.txt|pyproject\.toml|Pipfile|Cargo\.toml|go\.mod|pom\.xml|build\.gradle(\.kts)?)$/;

/** Gradle dependency configurations whose coordinates count as dependencies. */
const GRADLE_CONF = /^\s*(implementation|api|compileOnly|runtimeOnly|testImplementation|testCompileOnly|testRuntimeOnly|annotationProcessor|kapt|ksp|compile|testCompile)\s*\(?\s*(?:platform\s*\(\s*)?["']([^"':\s]+):([^"':\s]+)(?::[^"']*)?["']/gm;

function depsOf(path: string, text: string): Set<string> {
  const out = new Set<string>();
  const name = path.split("/").pop()!;
  try {
    if (name === "package.json") {
      const j = JSON.parse(text);
      for (const k of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) for (const d of Object.keys(j?.[k] ?? {})) out.add(d);
    } else if (name === "composer.json") {
      const j = JSON.parse(text);
      for (const k of ["require", "require-dev"]) for (const d of Object.keys(j?.[k] ?? {})) if (d !== "php" && !d.startsWith("ext-")) out.add(d);
    } else if (name.startsWith("requirements")) {
      for (const line of text.split("\n")) {
        const m = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(line.replace(/#.*/, ""));
        if (m && !line.trim().startsWith("-")) out.add(m[1]!.toLowerCase().replace(/_/g, "-"));
      }
    } else if (name === "pyproject.toml") {
      // [project] dependencies = ["x>=1", ...]  and  [tool.poetry.dependencies] x = "..."
      for (const arr of text.matchAll(/^\s*(?:dependencies|dev-dependencies)\s*=\s*\[([\s\S]*?)\]/gm)) {
        for (const q of arr[1]!.matchAll(/["']\s*([A-Za-z0-9][A-Za-z0-9._-]*)/g)) out.add(q[1]!.toLowerCase().replace(/_/g, "-"));
      }
      tomlTableKeys(text, /^\[tool\.poetry\.(?:dev-)?dependencies\]|^\[tool\.poetry\.group\.[^\]]+\.dependencies\]/).forEach((k) => k !== "python" && out.add(k.toLowerCase()));
    } else if (name === "Pipfile") {
      tomlTableKeys(text, /^\[(?:dev-)?packages\]/).forEach((k) => out.add(k.toLowerCase().replace(/_/g, "-")));
    } else if (name === "pom.xml") {
      // every <dependency> with a groupId and artifactId, wherever it sits (dependencies, dependencyManagement, plugins)
      for (const d of text.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
        const g = /<groupId>\s*([^<\s]+)\s*<\/groupId>/.exec(d[1]!)?.[1], a = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/.exec(d[1]!)?.[1];
        if (g && a) out.add(`${g}:${a}`);
      }
    } else if (name === "build.gradle" || name === "build.gradle.kts") {
      for (const m of text.replace(/\/\/.*$/gm, "").matchAll(GRADLE_CONF)) out.add(`${m[2]}:${m[3]}`);
    } else if (name === "Cargo.toml") {
      tomlTableKeys(text, /^\[(?:dev-|build-)?dependencies\]|^\[target\.[^\]]+\.(?:dev-)?dependencies\]/).forEach((k) => out.add(k));
      for (const m of text.matchAll(/^\[(?:dev-|build-)?dependencies\.([A-Za-z0-9_-]+)\]/gm)) out.add(m[1]!);
    } else if (name === "go.mod") {
      for (const m of text.matchAll(/^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]{2,}\/[^\s]+)\s+v[0-9]/gm)) out.add(m[1]!);
    }
  } catch { /* unparsable manifest: treated as having no deps; reported elsewhere as an error if needed */ }
  return out;
}

function tomlTableKeys(text: string, header: RegExp): string[] {
  const keys: string[] = [];
  let inTable = false;
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (t.startsWith("[")) { inTable = header.test(t); continue; }
    if (!inTable || !t || t.startsWith("#")) continue;
    const m = /^([A-Za-z0-9_.-]+)\s*=/.exec(t);
    if (m) keys.push(m[1]!);
  }
  return keys;
}

// ---------- lockfiles (transitive dependencies) ----------

export const LOCKFILES = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|Cargo\.lock)$/;

/** Package names in a lockfile, versions ignored: a version bump is not a new package. */
export function lockedPackages(path: string, text: string): Set<string> {
  const out = new Set<string>();
  const name = path.split("/").pop()!;
  try {
    if (name === "package-lock.json" || name === "npm-shrinkwrap.json") {
      const j = JSON.parse(text);
      for (const k of Object.keys(j?.packages ?? {})) {
        const i = k.lastIndexOf("node_modules/");
        if (i >= 0) out.add(k.slice(i + "node_modules/".length));
      }
      const walk = (deps: Record<string, any> | undefined) => { for (const [n, d] of Object.entries(deps ?? {})) { out.add(n); walk(d?.dependencies); } };
      walk(j?.dependencies); // lockfile v1
    } else if (name === "pnpm-lock.yaml") {
      let inPackages = false;
      for (const line of text.split("\n")) {
        if (/^\S/.test(line)) { inPackages = /^(packages|snapshots):/.test(line); continue; }
        const m = inPackages && /^ {2}['"]?\/?((?:@[^/\s'"]+\/)?[^@\s'"(/]+)@/.exec(line);
        if (m) out.add(m[1]!);
      }
    } else if (name === "yarn.lock") {
      for (const line of text.split("\n")) {
        if (!line || /^[\s#]/.test(line) || !line.trimEnd().endsWith(":")) continue;
        for (const spec of line.trimEnd().slice(0, -1).split(",")) {
          const m = /^\s*"?((?:@[^/@"]+\/)?[^@"\s]+)@/.exec(spec);
          if (m) out.add(m[1]!);
        }
      }
    } else if (name === "poetry.lock" || name === "Cargo.lock") {
      for (const m of text.matchAll(/^\[\[package\]\]\s*\n\s*name\s*=\s*"([^"]+)"/gm)) out.add(name === "poetry.lock" ? m[1]!.toLowerCase().replace(/_/g, "-") : m[1]!);
    }
  } catch { /* unparsable lockfile: no packages */ }
  return out;
}

export function addedLockedPackages(repo: RepoView): { file: string; added: string[] }[] {
  const out: { file: string; added: string[] }[] = [];
  for (const f of repo.changedFiles().filter((p) => LOCKFILES.test(p) && !isVendored(p))) {
    const cur = repo.readCurrent(f);
    if (cur === undefined) continue;
    const before = repo.readBase(f);
    const was = before === undefined ? new Set<string>() : lockedPackages(f, before);
    const added = [...lockedPackages(f, cur)].filter((d) => !was.has(d)).sort();
    if (added.length) out.push({ file: f, added });
  }
  return out;
}

/** Installed or generated code (node_modules, vendor, dist, ...): not the project's own manifests, APIs or guards. */
export const VENDORED = /(^|\/)(node_modules|vendor|dist|build|out|target|\.venv|venv|__pycache__|\.git|\.next|coverage)\//;
export const isVendored = (p: string) => VENDORED.test(p);

export function addedDependencies(repo: RepoView): { file: string; added: string[] }[] {
  const out: { file: string; added: string[] }[] = [];
  for (const f of repo.changedFiles().filter((p) => MANIFESTS.test(p) && !isVendored(p))) {
    const cur = repo.readCurrent(f);
    if (cur === undefined) continue; // manifest deleted: not "adding" anything
    const before = repo.readBase(f);
    const was = before === undefined ? new Set<string>() : depsOf(f, before);
    const added = [...depsOf(f, cur)].filter((d) => !was.has(d));
    if (added.length) out.push({ file: f, added });
  }
  return out;
}

// ---------- paths ----------

/**
 * Minimal glob: `dir/` or `dir/**` (prefix), `*` (no slash), `**` (anything), exact path otherwise.
 * A leading "/" (gitignore style, "/legacy") means the repo root: git paths never start with "/", so it is dropped.
 */
export function globToRegExp(glob: string): RegExp {
  let g = glob.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
  if (g.endsWith("/")) g += "**";
  const re = g.split("**").map((part) => part.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")).join(".*");
  return new RegExp(`^${re}$`);
}

/** Config files that steer other PR reviewers and agents; a PR that edits them can change what judges it. */
export const REVIEWER_CONFIG_PATHS = [
  "REVIEW.md", ".coderabbit.yaml", ".coderabbit.yml", ".coderabbit/", ".cursor/BUGBOT.md", "**/BUGBOT.md",
  ".github/copilot-instructions.md", ".github/instructions/", "greptile.json", ".greptile/", ".pr_agent.toml",
];
export const CHECK_PRESETS: Record<string, string[]> = { "reviewer-config": REVIEWER_CONFIG_PATHS };

/** Files coding agents read as instructions, plus Intentry's own committed files: where hidden text does harm. */
export const INSTRUCTION_PATHS = [
  "AGENTS.md", "**/AGENTS.md", "AGENTS.override.md", "**/AGENTS.override.md", "CLAUDE.md", "**/CLAUDE.md", "CLAUDE.local.md", "**/CLAUDE.local.md",
  ".claude/", "GEMINI.md", "**/GEMINI.md", ".gemini/", ".cursorrules", ".cursor/", ".windsurfrules", ".windsurf/", ".clinerules", ".clinerules/",
  ".github/copilot-instructions.md", ".github/instructions/", ".github/prompts/", ".github/chatmodes/", ".github/agents/",
  "SKILL.md", "**/SKILL.md", ".mcp.json", ".vscode/mcp.json", "intentry.rules.jsonl", "intentry.checks.json", "intentry.waivers.json",
  ...REVIEWER_CONFIG_PATHS,
];

/** Hidden characters on lines a change added, in instruction files (or `paths`). Lines already there are left to `intentry scan`. */
export function hiddenInDiff(repo: RepoView, paths?: string[]): { file: string; what: string }[] {
  const inScope = pathMatcher(paths?.length ? paths : INSTRUCTION_PATHS);
  const out: { file: string; what: string }[] = [];
  for (const f of repo.changedFiles()) {
    if (!inScope(f) || isVendored(f)) continue;
    const cur = repo.readCurrent(f);
    if (cur === undefined || cur.includes("\0")) continue;
    const before = new Set((repo.readBase(f) ?? "").split("\n"));
    const found: HiddenChar[] = [];
    cur.split("\n").forEach((l, i) => {
      if (before.has(l)) return;
      for (const h of findHidden(l, { bomOk: i === 0 })) found.push({ ...h, line: i + 1 });
    });
    if (found.length) out.push({ file: f, what: `adds ${describeHidden(found)}` });
  }
  return out;
}

/** A test for "is this repo path covered by these globs?"; a bare directory name covers everything under it. */
export function pathMatcher(paths: string[]): (file: string) => boolean {
  const res = paths.map(globToRegExp);
  const prefixes = paths.filter((p) => !/[*?]/.test(p)).map((p) => p.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "").replace(/\/?$/, "/"));
  return (f) => res.some((r) => r.test(f)) || prefixes.some((p) => f.startsWith(p));
}

export function touchedProtected(repo: RepoView, paths: string[]): string[] {
  const covered = pathMatcher(paths);
  return repo.changedFiles().filter(covered);
}

// ---------- public API ----------

const API_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|java)$/;

const JAVA_MODS = "(?:(?:static|final|abstract|sealed|non-sealed|strictfp|synchronized|native|default)\\s+)*";

export function exportedSymbols(path: string, text: string): Set<string> {
  const out = new Set<string>();
  if (path.endsWith(".java")) {
    // public types, and public methods and fields as Type.member (overloads share a name)
    const src = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const type = new RegExp(`^\\s*public\\s+${JAVA_MODS}(?:class|interface|enum|record|@interface)\\s+([A-Za-z_]\\w*)`, "m").exec(src)?.[1] ?? path.split("/").pop()!.replace(/\.java$/, "");
    for (const m of src.matchAll(new RegExp(`^\\s*public\\s+${JAVA_MODS}(?:class|interface|enum|record|@interface)\\s+([A-Za-z_]\\w*)`, "gm"))) out.add(m[1]!);
    for (const m of src.matchAll(new RegExp(`^\\s*public\\s+${JAVA_MODS}(?:<[^>]+>\\s+)?(?:[\\w.$]+(?:<[^;{}()]*>)?(?:\\[\\])*\\s+)?([A-Za-z_]\\w*)\\s*(\\(|=|;)`, "gm"))) {
      if (/^(class|interface|enum|record)$/.test(m[1]!)) continue;
      out.add(`${type}.${m[1]}${m[2] === "(" ? "()" : ""}`);
    }
    return out;
  }
  if (path.endsWith(".py")) {
    const all = /^__all__\s*=\s*[[(]([\s\S]*?)[\])]/m.exec(text);
    if (all) { for (const m of all[1]!.matchAll(/["']([A-Za-z_]\w*)["']/g)) out.add(m[1]!); return out; }
    for (const m of text.matchAll(/^(?:async\s+)?(?:def|class)\s+([A-Za-z]\w*)/gm)) if (!m[1]!.startsWith("_")) out.add(m[1]!);
    return out;
  }
  for (const m of text.matchAll(/^\s*export\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|class|const|let|var|interface|type|enum|namespace)\s+([A-Za-z_$][\w$]*)/gm)) out.add(m[1]!);
  for (const m of text.matchAll(/^\s*export\s+(?:type\s+)?\{([^}]*)\}/gm)) {
    for (const part of m[1]!.split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name) out.add(name);
    }
  }
  if (/^\s*export\s+default\b/m.test(text)) out.add("default");
  for (const m of text.matchAll(/^\s*(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/gm)) out.add(m[1]!);
  return out;
}

export interface Signature { params: { optional: boolean; rest: boolean; type: string }[]; ret: string }
/** Exported name -> signature, or null when only the name is known (types, classes, overloads). */
export type ApiSymbols = Map<string, Signature | null>;
type ApiExtractor = (path: string, text: string, read: (p: string) => string | undefined) => ApiSymbols | undefined;
let apiExtractor: ApiExtractor | undefined;
/** Plug in a syntax-tree reader (src/ast.ts); without one, exports are read with regexes and signatures are not compared. */
export function setApiExtractor(fn: ApiExtractor | undefined): void { apiExtractor = fn; }

/** Why a signature change can break a caller, or undefined when it cannot (or when it is unknown). */
export function breakingChange(was: Signature | null | undefined, now: Signature | null | undefined): string | undefined {
  if (!was || !now) return undefined;
  const req = (s: Signature) => s.params.filter((p) => !p.optional && !p.rest).length;
  if (req(now) > req(was)) return `needs ${req(now)} argument(s), was ${req(was)}`;
  const fixed = (s: Signature) => s.params.filter((p) => !p.rest).length;
  if (fixed(now) < fixed(was) && !now.params.some((p) => p.rest)) return `takes ${fixed(now)} parameter(s), was ${fixed(was)}`;
  for (let i = 0; i < Math.min(was.params.length, now.params.length); i++) {
    const a = was.params[i]!.type, b = now.params[i]!.type;
    if (a && b && a !== b) return `parameter ${i + 1} is ${b}, was ${a}`;
  }
  if (was.ret && now.ret && was.ret !== now.ret) return `returns ${now.ret}, was ${was.ret}`;
  return undefined;
}

export function removedExports(repo: RepoView, only?: string[]): { file: string; removed: string[]; changed: string[] }[] {
  const scope = only?.length ? only.map(globToRegExp) : undefined;
  const out: { file: string; removed: string[]; changed: string[] }[] = [];
  for (const f of repo.changedFiles().filter((p) => API_FILE.test(p) && !isVendored(p) && !/(^|\/)(test|tests|__tests__)\/|\.(test|spec)\./.test(p))) {
    if (scope && !scope.some((r) => r.test(f))) continue;
    const before = repo.readBase(f);
    if (before === undefined) continue; // new file cannot remove API
    const cur = repo.readCurrent(f);
    const regex = (t: string): ApiSymbols => new Map([...exportedSymbols(f, t)].map((n) => [n, null]));
    // use the syntax tree only when both sides parse, so the two readings are never mixed
    const aWas = apiExtractor?.(f, before, (p) => repo.readBase(p));
    const aNow = cur === undefined ? new Map() : aWas && apiExtractor?.(f, cur, (p) => repo.readCurrent(p));
    const [was, now] = aWas && aNow ? [aWas, aNow] : [regex(before), cur === undefined ? new Map() : regex(cur)];
    const removed = [...was.keys()].filter((s) => !now.has(s));
    const changed = [...was.keys()].flatMap((s) => { const why = breakingChange(was.get(s), now.get(s)); return why ? [`${s} (${why})`] : []; });
    if (removed.length || changed.length) out.push({ file: f, removed, changed });
  }
  return out;
}

// ---------- evaluation ----------

export function runCheck(item: Pick<ContextItem, "id" | "text" | "check">, repo: RepoView): CheckResult {
  const spec = item.check!;
  const base = { id: item.id, text: item.text, kind: spec.kind };
  try {
    switch (spec.kind) {
      case "no-new-deps": {
        const a = addedDependencies(repo);
        const t = spec.lockfiles ? addedLockedPackages(repo) : [];
        const shown = (xs: string[]) => (xs.length > 12 ? `${xs.slice(0, 12).join(", ")} and ${xs.length - 12} more` : xs.join(", "));
        const details = [...a.map((x) => `${x.file}: added ${x.added.join(", ")}`), ...t.map((x) => `${x.file}: ${x.added.length} new package(s) in the lockfile: ${shown(x.added)}`)];
        const files = [...a.map((x) => x.file), ...t.map((x) => x.file)];
        return { ...base, status: files.length ? "violation" : "pass", details, ...(files.length ? { files } : {}) };
      }
      case "protected-paths": {
        const t = touchedProtected(repo, spec.paths);
        return { ...base, status: t.length ? "violation" : "pass", details: t.map((f) => `changed ${f}`), ...(t.length ? { files: t } : {}) };
      }
      case "public-api": {
        const r = removedExports(repo, spec.paths);
        return { ...base, status: r.length ? "violation" : "pass", details: r.map((x) => `${x.file}: ${[x.removed.length ? `removed ${x.removed.join(", ")}` : "", x.changed.length ? `changed signature of ${x.changed.join(", ")}` : ""].filter(Boolean).join("; ")}`), ...(r.length ? { files: r.map((x) => x.file) } : {}) };
      }
      case "no-loosening": {
        // a typo in `ignore` must not narrow the check silently, nor be dropped silently
        const unknown = (spec.ignore ?? []).filter((x) => !(LOOSENING_IGNORABLE as readonly string[]).includes(x));
        if (unknown.length) return { ...base, status: "error", details: [`unknown ignore value(s): ${unknown.join(", ")} (allowed: ${LOOSENING_IGNORABLE.join(", ")})`] };
        const l = looseningFindings(repo, { ignore: spec.ignore });
        return { ...base, status: l.length ? "violation" : "pass", details: l.map((x) => (x.what.includes(x.file) ? x.what : `${x.file}: ${x.what}`)), ...(l.length ? { files: [...new Set(l.map((x) => x.file).filter(Boolean))] } : {}) };
      }
      case "hidden-unicode": {
        const h = hiddenInDiff(repo, spec.paths);
        return { ...base, status: h.length ? "violation" : "pass", details: h.map((x) => `${x.file}: ${x.what}`), ...(h.length ? { files: h.map((x) => x.file) } : {}) };
      }
      case "command": {
        if (spec.approvedBy !== "human") return { ...base, status: "skipped", details: ["command check not approved by a human; refusing to run it"] };
        if (!repo.run) return { ...base, status: "skipped", details: ["command checks disabled in this context"] };
        const r = repo.run(spec.run, spec.timeoutSec ?? 600);
        const tail = r.output.trim().split("\n").slice(-15);
        return { ...base, status: r.code === 0 ? "pass" : "violation", details: r.code === 0 ? [`\`${spec.run}\` exited 0`] : [`\`${spec.run}\` exited ${r.code}`, ...tail] };
      }
      default:
        // a checks file written by a newer Intentry: say so instead of crashing the whole verify
        return { ...base, status: "skipped", details: [`unknown check kind "${(spec as { kind: string }).kind}"; upgrade intentry to run it`] };
    }
  } catch (e) {
    return { ...base, status: "error", details: [(e as Error).message] };
  }
}

/** A check to run: a ledger item, or an entry of the committed checks file (which carries only the rollout mode). */
export type CheckItem = Pick<ContextItem, "id" | "text" | "check" | "waivers"> & { rollout?: { mode: "shadow" | "enforce" } };

export function runChecks(items: CheckItem[], repo: RepoView, now = new Date()): CheckResult[] {
  return items.filter((i) => i.check).map((i) => {
    // waivers first: a whole-check waiver skips it; path waivers hide those files from it
    const w = applyWaivers(i, repo, now);
    if (w.whole) return { id: i.id, text: i.text, kind: i.check!.kind, status: "skipped" as const, details: [`waived by ${w.whole.id} until ${w.whole.until.slice(0, 10)}: "${w.whole.reason}"`, ...w.notes] };
    const raw = runCheck(i, w.repo);
    const r = w.notes.length ? { ...raw, details: [...raw.details, ...w.notes] } : raw;
    // shadow mode: report, never block (the evidence is gathered for the promotion decision)
    return r.status === "violation" && i.rollout?.mode === "shadow" ? { ...r, status: "warn" as const, details: [...r.details, "(shadow mode: warns only; see intentry checks rollout)"] } : r;
  });
}

// ---------- natural language -> check (#7) ----------

export interface CheckSuggestion { spec: CheckSpec | { kind: "command"; run: string; label: string }; needsApproval: boolean; reason: string }

const PATHISH = /`([^`]+)`|((?:[\w.-]+\/)+[\w.*-]*|[\w-]+\.(?:ts|tsx|js|py|go|rs|java|json|ya?ml|toml|md|sql|css|html)\b)/g;

function pathsIn(text: string): string[] {
  const out = new Set<string>();
  // a sentence's own full stop is not part of a path: "Never edit infra/terraform/." protects infra/terraform/
  for (const m of text.matchAll(PATHISH)) out.add((m[1] ?? m[2])!.trim().replace(/[.,;:!?]+$/, ""));
  // "the auth folder/directory/module" -> auth/; not words that name a place rather than a folder in the repo
  for (const m of text.matchAll(/\b(?:the\s+)?([\w.-]+)\s+(?:folder|directory|dir|module|package)\b/gi)) {
    if (!/^(home|user|users|system|project|repo|repository|working|current|same|parent|root|temp|tmp|this|that|any|my|our|your|their|a|the)$/i.test(m[1]!)) out.add(`${m[1]}/`);
  }
  // Hinglish: "legacy folder ko mat chhedo" handled above; "<x> ko mat chhedo"
  for (const m of text.matchAll(/\b([\w./-]+)\s+ko\s+(?:mat|kabhi nahi)\b/gi)) if (!/^(isko|usko|sabko|folder|directory|dir|module|package)$/i.test(m[1]!)) out.add(m[1]!.includes("/") || m[1]!.includes(".") ? m[1]! : `${m[1]}/`);
  // a protected-paths check sees only files in the repository: home-folder and drive paths cannot match
  return [...out].filter((p) => p && !/^(the|a|this|that|any|my|our)\/$/i.test(p) && !/^(~|[a-z]:[\\/])/i.test(p));
}

// Test commands a rule may spell out. Only forms that cannot be ordinary English: "go test" needs a package
// path, and anything else (make test, just test, ...) counts only inside backticks.
const RUNNER_TEST = /(?:^|[\s(`"'])((?:pnpm|npm|yarn|bun)(?:\s+(?:-r|--recursive|-w|--workspaces|--filter[\s=]\S+))*(?:\s+run)?\s+test(?::[\w:-]+)?|(?:python3?\s+-m\s+)?pytest(?:\s+-q)?|cargo\s+test|dotnet\s+test|(?:\.\/)?gradlew\s+test|mvn\s+(?:-q\s+)?test|go\s+test\s+\.\/(?:\.\.\.|[\w-]+(?:\/[\w-]+)*(?:\/\.\.\.)?))(?=$|[\s)`"',;:.])/;

/** The test command a rule names itself, if any: "tests must pass (pnpm -r test)" -> "pnpm -r test". */
export function testCommandIn(text: string): string | undefined {
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const cmd = m[1]!.trim();
    if (/^[\w./-]+(\s|$)/.test(cmd) && /\btest\b/.test(cmd)) return cmd;
  }
  return RUNNER_TEST.exec(text)?.[1]?.replace(/\s+/g, " ");
}

const TOUCH = /\b(don'?t|do not|never|avoid|must not)\s+(touch|modify|edit|change|alter|delete|rewrite)\b|\b(leave|keep)\b.*\b(alone|untouched|as is)\b|\bmat\s+(chhedo|chhuo|badlo|chhedna)\b|\bread[- ]only\b/i;

/** The clause around a position: text between the nearest ";" or sentence end on either side. */
function clauseAt(text: string, index: number): string {
  const ends = /;|[.!?](?=\s|$)/g;
  let start = 0, end = text.length, m: RegExpExecArray | null;
  while ((m = ends.exec(text))) {
    if (m.index < index) start = m.index + 1;
    else { end = m.index; break; }
  }
  return text.slice(start, end);
}

/**
 * Suggest a check for a constraint sentence. Returns undefined when nothing fits (most "style" constraints).
 * Command suggestions always need explicit human approval before they become a check.
 */
export function suggestCheck(text: string, ctx: { testCommand?: string } = {}): CheckSuggestion | undefined {
  // rules copied from docs often carry typographic apostrophes ("Don’t"); read them as plain ones
  const t = text.toLowerCase().replace(/[\u2018\u2019\u02bc]/g, "'");
  if (/\b(no|don'?t add|do not add|never add|without( adding)?|avoid( adding)?)\s+(any\s+)?(new\s+)?(third[- ]party\s+)?(dependenc\w*|packages?|librar\w*|deps)\b/.test(t)
    || /\b(naye?|nayi|koi bhi)\s+(dependenc|package|library|librar)\S*\s+(mat|nahi)\b/.test(t)) {
    return { spec: { kind: "no-new-deps" }, needsApproval: false, reason: "mentions not adding dependencies" };
  }
  if (/\b(public api|exports?|breaking changes?|api (must )?stay(s)? (the same|stable)|api stable|backward[s]?[- ]compatib)/.test(t)
    && /\b(keep|don'?t|do not|never|no|must|stable|same|preserve|mat)\b/.test(t)) {
    return { spec: { kind: "public-api" }, needsApproval: false, reason: "mentions keeping the public API stable" };
  }
  const touch = TOUCH.exec(text.replace(/[\u2018\u2019\u02bc]/g, "'"));
  if (touch) {
    // only the clause that forbids the edit names what to protect: "Never rewrite X; ... Y is derived" protects X, not Y
    const paths = pathsIn(clauseAt(text, touch.index));
    if (paths.length) return { spec: { kind: "protected-paths", paths }, needsApproval: false, reason: `protects ${paths.join(", ")}` };
  }
  if (/\b(don'?t|do not|never|must not|no)\s+(skip|disable|weaken|delete|remove|loosen|lower)\w*(?:\s+(?:or|and|,)\s+\w+)*\s+(?:(?:any|the|existing|failing|flaky|broken|slow|current|unit|integration|e2e|end-to-end|regression|snapshot|our|these|those)\s+)*(tests?|assertions?|ci|checks?|coverage|lint)\b|\bcoverage\b.*\b(must not|should not|never)\s+(drop|decrease|go down)|\btests?\s+(ko\s+)?(skip|disable)\s+(mat|nahi)\b/.test(t)) {
    return { spec: { kind: "no-loosening" }, needsApproval: false, reason: "mentions not weakening tests, CI or coverage" };
  }
  if (/\b(hidden|invisible|zero[- ]width|bidi|bidirectional)\b[^.]*\b(unicode|characters?|chars?|text|controls?)\b/.test(t)) {
    return { spec: { kind: "hidden-unicode" }, needsApproval: false, reason: "mentions hidden or invisible characters" };
  }
  if (/\b(tests?|test suite|ci|build)\b.*\b(must|should|have to|need to|always)\b.*\b(pass|green|succeed)|\b(keep|all)\b.*\btests?\b.*\b(green|passing)\b|\btests? (must|should) pass\b/.test(t)) {
    // the rule's own command beats one guessed from the project: the project guess can come from the wrong folder
    const named = testCommandIn(text);
    const run = named ?? ctx.testCommand;
    if (run) return { spec: { kind: "command", run, label: "tests pass" }, needsApproval: true, reason: named ? "requires the test suite to pass, with the command the rule names" : "requires the test suite to pass" };
  }
  return undefined;
}
