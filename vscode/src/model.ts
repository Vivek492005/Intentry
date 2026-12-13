// Pure logic for the panel: no `vscode` import, so it can be unit-tested from the main repo.
import { existsSync } from "node:fs";
import { join } from "node:path";

export interface Item {
  id: string;
  type: string;
  text: string;
  status?: string;
  actor?: string;
  scope?: string;
  expiresAt?: string;
  check?: { kind: string };
  verify?: { passes: number; violations: number; lastResult?: string };
}
export interface Group { key: string; label: string; items: Item[] }
export interface CheckResult { id: string; text: string; kind: string; status: "pass" | "violation" | "warn" | "error" | "skipped"; details: string[] }

const ORDER: [string, string][] = [["pending", "Waiting for review"], ["constraint", "Constraints"], ["decision", "Decisions"], ["doc", "Docs"]];

/** Group for display. Retired (stale) and expired task-scoped items are hidden. */
export function groupItems(items: Item[], now = new Date()): Group[] {
  const live = items.filter((i) => i.status !== "stale" && !(i.expiresAt && Date.parse(i.expiresAt) <= now.getTime()));
  return ORDER
    .map(([key, label]) => ({ key, label, items: live.filter((i) => (key === "pending" ? i.status === "pending" : i.status !== "pending" && i.type === key)) }))
    .filter((g) => g.items.length > 0);
}

export const shortId = (id: string) => id.slice(0, 11);

export function describe(i: Item): string {
  const bits: string[] = [];
  if (i.check) bits.push(`check: ${i.check.kind}`);
  if (i.verify?.violations) bits.push(`violated ${i.verify.violations}x`);
  if (i.scope === "task") bits.push("this task");
  if (i.actor && i.actor !== "human") bits.push(`by ${i.actor}`);
  return bits.join(" · ");
}

export function summarize(results: CheckResult[]): { level: "info" | "warning" | "error"; message: string } {
  if (!results.length) return { level: "info", message: "Intentry: no checks to run. Attach one with `intentry check add`." };
  const n = (s: CheckResult["status"]) => results.filter((r) => r.status === s).length;
  const v = n("violation"), e = n("error"), w = n("warn");
  if (v) return { level: "error", message: `Intentry: ${v} constraint${v > 1 ? "s" : ""} violated (${n("pass")} passed).` };
  if (e) return { level: "warning", message: `Intentry: ${e} check${e > 1 ? "s" : ""} could not run (${n("pass")} passed).` };
  if (w) return { level: "warning", message: `Intentry: ${n("pass")} passed, ${w} shadow-mode warning${w > 1 ? "s" : ""} (not blocking).` };
  return { level: "info", message: `Intentry: all ${n("pass")} checks passed.` };
}

/** Where the CLI is: the explicit setting, else the workspace's own install. Never a PATH or shell lookup. */
export function resolveCli(setting: string, workspace: string | undefined, exists: (p: string) => boolean = existsSync): string | undefined {
  if (setting.trim()) return setting.trim();
  if (!workspace) return undefined;
  const local = join(workspace, "node_modules", "intentry", "dist", "cli.js");
  return exists(local) ? local : undefined;
}
