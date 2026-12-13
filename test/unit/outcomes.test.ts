import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  attribute, outcomeEntries, agentReport, renderAgentReport, promptPathHints, riskBriefing, renderRisk, loadStore, saveStore, addItem,
  type LogLike, type CheckResult,
} from "../../src/core/index.js";
import { buildHookOutput } from "../../src/hook.js";
import { readAllLog } from "../../src/sessionlog.js";

const now = new Date("2026-12-13T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const res = (id: string, status: CheckResult["status"], files?: string[]): CheckResult => ({ id, text: id, kind: "protected-paths", status, details: [], ...(files ? { files } : {}) });

describe("outcome attribution", () => {
  const log: LogLike[] = [
    { at: ago(10), event: "inject", actor: "cursor", session: "s0", itemIds: ["k1"] },
    { at: ago(2), event: "inject", actor: "claude-code", session: "s1", itemIds: ["k1"], withheld: ["k2"] },
    { at: ago(1), event: "inject", actor: "claude-code", session: "s1", itemIds: ["k3"] },
  ];

  it("uses INTENTRY_AGENT when set, else the latest session in the window, else none", () => {
    expect(attribute(log, now, "cursor")).toMatchObject({ agent: "cursor", attribution: "env" });
    const a = attribute(log, now);
    expect(a).toMatchObject({ agent: "claude-code", attribution: "recent-inject", session: "s1" });
    expect([...a.delivered].sort()).toEqual(["k1", "k3"]); // all prompts of that session
    expect([...a.withheld]).toEqual(["k2"]);
    expect(attribute(log, new Date(now.getTime() + 10 * 3_600_000))).toMatchObject({ agent: "unattributed", attribution: "none" });
  });

  it("writes one outcome per decided result, with files and delivery", () => {
    const e = outcomeEntries([res("k1", "violation", ["db/a.sql"]), res("k2", "pass"), res("k9", "skipped"), res("k3", "warn")], attribute(log, now));
    expect(e.map((x) => `${x.item}:${x.status}:${x.delivered}:${x.withheldThisSession}`)).toEqual(["k1:violation:true:false", "k2:pass:false:true"]);
    expect(e[0]!.files).toEqual(["db/a.sql"]);
  });
});

describe("per-agent compliance report (#6)", () => {
  it("tabulates rule x agent and always carries the caution", () => {
    const log: LogLike[] = [
      ...Array.from({ length: 3 }, (_, i) => ({ at: ago(i + 1), event: "outcome", item: "k1", status: "pass", agent: "claude-code" })),
      { at: ago(5), event: "outcome", item: "k1", status: "violation", agent: "claude-code" },
      { at: ago(6), event: "outcome", item: "k1", status: "violation", agent: "cursor" },
      { at: ago(24 * 200), event: "outcome", item: "k1", status: "violation", agent: "cursor" }, // outside the window
    ];
    const rows = agentReport(log, [{ id: "k1", text: "Never edit migrations" }], { days: 90, now });
    expect(rows.map((r) => [r.agent, r.passes, r.violations])).toEqual([["claude-code", 3, 1], ["cursor", 0, 1]]);
    const out = renderAgentReport(rows, { days: 90 });
    expect(out).toMatch(/claude-code\s+75% compliant\s+\(3\/4 runs\)/);
    expect(out).toMatch(/not which agent is better/);
    expect(out).toMatch(/few runs/);
    expect(renderAgentReport([])).toMatch(/No outcomes/);
  });
});

describe("pre-task risk briefing (#5)", () => {
  const items = [
    { id: "k1", text: "Never edit migrations by hand", type: "constraint" as const, status: "active" as const },
    { id: "k2", text: "Retired rule", type: "constraint" as const, status: "stale" as const },
  ];
  const log: LogLike[] = [
    { at: ago(5), event: "outcome", item: "k1", status: "violation", files: ["db/migrations/003.sql"] },
    { at: ago(30), event: "outcome", item: "k1", status: "violation", files: ["db/migrations/004.sql"] },
    { at: ago(31), event: "outcome", item: "k1", status: "pass" },
    { at: ago(24 * 60), event: "outcome", item: "k1", status: "violation", files: ["db/migrations/001.sql"] }, // too old
    { at: ago(3), event: "outcome", item: "k2", status: "violation", files: ["db/migrations/005.sql"] }, // retired rule
    { at: ago(3), event: "outcome", item: "k1", status: "violation", files: ["src/app.ts"] }, // elsewhere
  ];

  it("extracts path hints from a prompt", () => {
    expect(promptPathHints("fix the bug in db/migrations/ and utils.ts, see https://x.dev/a e.g. version 1.2.3")).toEqual(["db/migrations/", "utils.ts"]);
  });

  it("names recent violations of live rules in the files the prompt points at, and nothing else", () => {
    const r = riskBriefing(log, items, ["db/migrations/"], { now });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ item: "k1", count: 2, files: ["db/migrations/003.sql", "db/migrations/004.sql"], area: "db/migrations/" });
    expect(renderRisk(r[0]!)).toMatch(/^Risk: "Never edit migrations by hand" was broken 2 time\(s\) in the last 30 days in db\/migrations\//);
    expect(riskBriefing(log, items, ["003.sql"], { now })[0]!.count).toBe(1); // a bare file name
    expect(riskBriefing(log, items, ["docs/"], { now })).toEqual([]);
    expect(riskBriefing(log, items, [], { now })).toEqual([]);
  });

  it("is delivered by the hook and recorded as delivered", () => {
    const dir = mkdtempSync(join(tmpdir(), "intentry-risk-"));
    const sp = join(dir, ".intentry", "store.json");
    const store = loadStore(sp);
    const item = addItem(store, { type: "constraint", text: "Never edit migrations by hand", source: "cli" });
    saveStore(sp, store);
    mkdirSync(join(dir, ".intentry"), { recursive: true });
    const recent = new Date(Date.now() - 3_600_000).toISOString();
    writeFileSync(join(dir, ".intentry", "session.log.jsonl"), JSON.stringify({ at: recent, event: "outcome", item: item.id, status: "violation", files: ["db/migrations/003.sql"] }) + "\n");
    const out = JSON.parse(buildHookOutput({ prompt: "add a column in db/migrations/ please", session_id: "abc" }, { INTENTRY_STORE: sp } as any));
    expect(out.hookSpecificOutput.additionalContext).toMatch(/Risk: "Never edit migrations by hand" was broken 1 time/);
    const inject = readAllLog(sp).filter((e) => e.event === "inject").at(-1)!;
    expect(inject).toMatchObject({ session: "abc" });
    expect(inject.itemIds).toContain(item.id);
  });
});
