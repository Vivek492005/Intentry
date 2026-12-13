// Outcomes: joining what was delivered (hook log) with what verify found afterwards.
// Feeds the per-agent report (#6), the risk briefing (#5), the PR receipt (#7) and the A/B test (#9).
// Pure: the log comes in as data (src/sessionlog.ts reads it).
import type { CheckResult } from "./checks.js";
import type { ContextItem } from "./types.js";

/** The fields of a session-log line this module reads. */
export interface LogLike {
  at: string;
  channel?: string;
  event: string;
  actor?: string;
  session?: string;
  itemIds?: string[];
  withheld?: string[];
  item?: string;
  status?: string;
  files?: string[];
  agent?: string;
  attribution?: "env" | "recent-inject" | "none";
  delivered?: boolean;
  withheldThisSession?: boolean;
}

/** An outcome is attributed to the most recent agent session within this window. */
export const ATTRIBUTION_WINDOW_HOURS = 4;

export interface Attribution {
  agent: string;
  attribution: "env" | "recent-inject" | "none";
  session?: string;
  delivered: Set<string>;
  withheld: Set<string>;
}

/**
 * Who a verify run belongs to. INTENTRY_AGENT, when set, names the agent directly; otherwise the latest hook
 * injection within the window is assumed to be the session whose work is being verified. That is a guess, and the
 * attribution field says which it was.
 */
export function attribute(log: LogLike[], now: Date, envAgent?: string, windowHours = ATTRIBUTION_WINDOW_HOURS): Attribution {
  const since = now.getTime() - windowHours * 3_600_000;
  const injects = log.filter((e) => e.event === "inject" && Date.parse(e.at) >= since && Date.parse(e.at) <= now.getTime());
  const latest = (envAgent ? injects.filter((e) => e.actor === envAgent) : injects).at(-1);
  const session = latest?.session;
  const same = latest ? injects.filter((e) => (session ? e.session === session : e === latest)) : [];
  const delivered = new Set(same.flatMap((e) => e.itemIds ?? []));
  const withheld = new Set(same.flatMap((e) => e.withheld ?? []));
  if (envAgent) return { agent: envAgent, attribution: "env", session, delivered, withheld };
  if (latest) return { agent: latest.actor ?? "unknown", attribution: "recent-inject", session, delivered, withheld };
  return { agent: "unattributed", attribution: "none", delivered, withheld };
}

/** One outcome line per decided check result (pass or violation). */
export function outcomeEntries(results: CheckResult[], a: Attribution): Omit<LogLike, "at">[] {
  return results
    .filter((r) => r.status === "pass" || r.status === "violation")
    .map((r) => ({
      channel: "cli", event: "outcome", item: r.id, status: r.status, agent: a.agent, attribution: a.attribution,
      ...(a.session ? { session: a.session } : {}),
      ...(r.files?.length ? { files: r.files } : {}),
      delivered: a.delivered.has(r.id), withheldThisSession: a.withheld.has(r.id),
    }));
}

export const outcomesOf = (log: LogLike[], opts: { days?: number; now?: Date } = {}) => {
  const now = opts.now ?? new Date();
  const since = opts.days ? now.getTime() - opts.days * 86_400_000 : -Infinity;
  return log.filter((e) => e.event === "outcome" && e.item && Date.parse(e.at) >= since);
};

export interface AgentRow { item: string; text: string; agent: string; passes: number; violations: number; rate: number }

export function agentReport(log: LogLike[], items: Pick<ContextItem, "id" | "text">[], opts: { days?: number; now?: Date } = {}): AgentRow[] {
  const text = new Map(items.map((i) => [i.id, i.text]));
  const rows = new Map<string, AgentRow>();
  for (const e of outcomesOf(log, opts)) {
    const key = `${e.item}\u0000${e.agent ?? "unattributed"}`;
    const r = rows.get(key) ?? { item: e.item!, text: text.get(e.item!) ?? "(removed rule)", agent: e.agent ?? "unattributed", passes: 0, violations: 0, rate: 0 };
    if (e.status === "violation") r.violations++; else r.passes++;
    r.rate = r.passes / (r.passes + r.violations);
    rows.set(key, r);
  }
  return [...rows.values()].sort((a, b) => a.text.localeCompare(b.text) || a.agent.localeCompare(b.agent));
}

export function renderAgentReport(rows: AgentRow[], opts: { days?: number } = {}): string {
  if (!rows.length) return "No outcomes recorded yet. They are written by `intentry verify` (not with --no-record).";
  const lines = [`Rule compliance by agent${opts.days ? `, last ${opts.days} days` : ""} (verify runs on this repo):`, ""];
  let last = "";
  for (const r of rows) {
    if (r.item !== last) { lines.push(`${r.item.slice(0, 8)}  ${r.text}`); last = r.item; }
    const n = r.passes + r.violations;
    lines.push(`    ${r.agent.padEnd(16)} ${String(Math.round(r.rate * 100)).padStart(3)}% compliant  (${r.passes}/${n} runs)${n < 10 ? "  few runs: do not read much into this" : ""}`);
  }
  lines.push("", "Caution: tasks were not assigned to agents at random, and runs are attributed to the latest agent session within", `${ATTRIBUTION_WINDOW_HOURS} hours unless INTENTRY_AGENT was set. This shows association on your own work, not which agent is better.`);
  return lines.join("\n");
}

// ---------- pre-task risk briefing (#5) ----------

/** Paths a prompt mentions: anything with a slash or a file extension (error stack frames are added by the caller). */
export function promptPathHints(prompt: string): string[] {
  const out = new Set<string>();
  for (const m of prompt.matchAll(/(?<![\w:/.@-])(\.?\/?[\w.@-]+(?:\/[\w.@-]*)+|[\w@-]+\.[A-Za-z]{1,6})(?![\w/])/g)) {
    const t = m[1]!.replace(/^\.\//, "").replace(/^\/+/, "").replace(/[.,;:]+$/, "");
    if (t && !/^\d+(\.\d+)+$/.test(t) && !/^(e\.g|i\.e|etc)$/i.test(t)) out.add(t);
  }
  return [...out];
}

function touches(file: string, hint: string): boolean {
  const h = hint.replace(/\/+$/, "");
  if (!h) return false;
  if (file === h || file.startsWith(`${h}/`) || file.endsWith(`/${h}`)) return true;
  const base = (p: string) => p.split("/").pop()!;
  return !h.includes("/") && base(file) === base(h);
}

function commonDir(files: string[]): string {
  const parts = files.map((f) => f.split("/").slice(0, -1));
  const first = parts[0] ?? [];
  let n = 0;
  while (n < first.length && parts.every((p) => p[n] === first[n])) n++;
  return n ? `${first.slice(0, n).join("/")}/` : "the repo root";
}

export interface Risk { item: string; text: string; count: number; files: string[]; area: string }

/**
 * Rules broken recently in the files a task is likely to touch. Only rules that are still in force count, and only
 * violations in files the prompt points at: a general "this rule is often broken" note is emphasis()'s job.
 */
export function riskBriefing(log: LogLike[], items: Pick<ContextItem, "id" | "text" | "type" | "status">[], hints: string[], opts: { days?: number; now?: Date; max?: number } = {}): Risk[] {
  if (!hints.length) return [];
  const days = opts.days ?? 30;
  const live = new Map(items.filter((i) => i.type === "constraint" && i.status !== "stale" && i.status !== "pending").map((i) => [i.id, i.text]));
  const by = new Map<string, { count: number; files: Set<string> }>();
  for (const e of outcomesOf(log, { days, now: opts.now })) {
    if (e.status !== "violation" || !live.has(e.item!)) continue;
    const hit = (e.files ?? []).filter((f) => hints.some((h) => touches(f, h)));
    if (!hit.length) continue;
    const r = by.get(e.item!) ?? { count: 0, files: new Set<string>() };
    r.count++;
    hit.forEach((f) => r.files.add(f));
    by.set(e.item!, r);
  }
  return [...by.entries()]
    .map(([item, r]) => ({ item, text: live.get(item)!, count: r.count, files: [...r.files].sort(), area: commonDir([...r.files]) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, opts.max ?? 2);
}

export function renderRisk(r: Risk, days = 30): string {
  const shown = r.files.slice(0, 3).join(", ") + (r.files.length > 3 ? ", ..." : "");
  return `Risk: "${r.text}" was broken ${r.count} time(s) in the last ${days} days in ${r.area} (${shown}). Check it before editing there.`;
}
