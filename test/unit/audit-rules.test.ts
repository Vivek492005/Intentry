import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { auditRules, renderAudit, suggestCheck } from "../../src/core/index.js";
import { run } from "../../src/cli.js";

// A hand-written rules file the way people write them: a rules section, a roadmap that is not in force,
// and a block Intentry manages itself.
const CLAUDE_MD = `# Project rules

- Use pnpm, not npm.
- Do not add new dependencies without asking first.
- Never touch the \`migrations/\` folder.
- Keep the public API stable: no breaking changes to exports.
- Don’t skip or disable failing tests.
- Tests must pass before you finish (\`pnpm test\`).
- Prefer small, focused functions.
- Always write clear commit messages.
- Never commit secrets or .env files.

## Roadmap
- Never ship on Fridays.

<!-- intentry:start -->
- Never edit generated/ files.
<!-- intentry:end -->
`;

describe("suggestCheck on hand-written rules (A5)", () => {
  it("reads curly apostrophes and adjectives before 'tests'", () => {
    expect(suggestCheck("Don’t skip or disable failing tests.")?.spec.kind).toBe("no-loosening");
    expect(suggestCheck("Never delete flaky tests; fix them.")?.spec.kind).toBe("no-loosening");
    expect(suggestCheck("Do not skip the existing unit tests")?.spec.kind).toBe("no-loosening");
    expect(suggestCheck("Don’t add new dependencies")?.spec.kind).toBe("no-new-deps");
    expect(suggestCheck("Don’t touch `db/migrations/`")?.spec).toEqual({ kind: "protected-paths", paths: ["db/migrations/"] });
    // the extractor drops backticks, so a sentence's full stop can follow a path directly
    expect(suggestCheck("Never edit anything in infra/terraform/.")?.spec).toEqual({ kind: "protected-paths", paths: ["infra/terraform/"] });
    expect(suggestCheck("Never modify config.json, ever.")?.spec).toEqual({ kind: "protected-paths", paths: ["config.json"] });
    expect(suggestCheck("Never touch src/*.")?.spec).toEqual({ kind: "protected-paths", paths: ["src/*"] });
  });

  it("still leaves ordinary sentences alone", () => {
    expect(suggestCheck("Write tests for failing cases first")).toBeUndefined();
    expect(suggestCheck("Skip the intro in explanations")).toBeUndefined();
  });
});

describe("auditRules", () => {
  it("sorts each rule into checkable, needs approval or advisory, and skips roadmap and managed text", () => {
    const r = auditRules([{ path: "CLAUDE.md", text: CLAUDE_MD }], { testCommand: "npm test" });
    const by = (s: string) => r.rules.filter((x) => x.status === s).map((x) => x.text);
    expect(by("checkable")).toEqual([
      "Do not add new dependencies without asking first.",
      "Never touch the migrations/ folder.",
      "Keep the public API stable: no breaking changes to exports.",
      "Don’t skip or disable failing tests.",
    ]);
    // the rule names its own command, which beats the one guessed from the project
    expect(r.rules.find((x) => x.status === "needs-approval")).toMatchObject({ text: "Tests must pass before you finish (pnpm test).", check: { kind: "command", run: "pnpm test" } });
    expect(by("advisory")).toEqual(["Use pnpm, not npm.", "Prefer small, focused functions.", "Always write clear commit messages.", "Never commit secrets or .env files."]);
    expect(r.rules.some((x) => /Fridays|generated/.test(x.text))).toBe(false);
    expect(r.counts).toEqual({ total: 9, checkable: 4, "needs-approval": 1, "already-checked": 0, advisory: 4 });
  });

  it("proposes one shadow check per distinct check, never a command check, with stable ids", () => {
    const md = "## Rules\n- Do not add dependencies.\n- Never add new packages without asking.\n- Never touch `src/legacy/`.\n- Never edit anything in `infra/terraform/`.\n- Tests must pass (`npm test`).\n";
    const r = auditRules([{ path: "AGENTS.md", text: md }]);
    expect(r.proposals.map((p) => p.check.kind)).toEqual(["no-new-deps", "protected-paths", "protected-paths"]);
    expect(r.proposals.every((p) => p.rollout.mode === "shadow")).toBe(true);
    expect(r.proposals[0]).toMatchObject({ id: "audit-no-new-deps", text: "Do not add dependencies." });
    // both dependency rules point at the same proposal
    expect(r.rules.filter((x) => x.proposedId === "audit-no-new-deps")).toHaveLength(2);
    expect(r.proposals[1]!.id).toMatch(/^audit-protected-paths-[0-9a-f]{8}$/);
    expect(r.proposals[1]!.id).not.toBe(r.proposals[2]!.id);
    expect(r.proposals.slice(1).map((p) => (p.check as { paths: string[] }).paths)).toEqual([["src/legacy/"], ["infra/terraform/"]]);
    expect(auditRules([{ path: "AGENTS.md", text: md }]).proposals.map((p) => p.id)).toEqual(r.proposals.map((p) => p.id));
  });

  it("marks rules an existing check already covers", () => {
    const r = auditRules([{ path: "CLAUDE.md", text: CLAUDE_MD }], {
      existing: [
        { id: "deps-1", check: { kind: "no-new-deps" } },
        { id: "paths-1", check: { kind: "protected-paths", paths: ["migrations/", "db/"] } },
        { id: "api-sub", check: { kind: "public-api", paths: ["src/sub/"] } }, // covers only part of the API
      ],
    });
    expect(r.rules.find((x) => x.text.startsWith("Do not add"))).toMatchObject({ status: "already-checked", coveredBy: "deps-1" });
    expect(r.rules.find((x) => x.text.startsWith("Never touch"))).toMatchObject({ status: "already-checked", coveredBy: "paths-1" });
    expect(r.rules.find((x) => x.text.startsWith("Keep the public API"))!.status).toBe("checkable");
    expect(r.proposals.map((p) => p.check.kind)).toEqual(["public-api", "no-loosening"]);
  });

  it("counts a rule repeated in two files once", () => {
    const r = auditRules([
      { path: "CLAUDE.md", text: "## Rules\n- Do not add new dependencies.\n" },
      { path: "AGENTS.md", text: "## Rules\n- Do not add new dependencies.\n- Prefer early returns.\n" },
    ]);
    expect(r.counts.total).toBe(2);
    expect(r.rules[0]).toMatchObject({ file: "CLAUDE.md", alsoIn: ["AGENTS.md"] });
  });

  it("renders a summary that says what is verified and what is only text", () => {
    const out = renderAudit(auditRules([{ path: "CLAUDE.md", text: CLAUDE_MD }]));
    expect(out).toContain("9 rules found in CLAUDE.md. 5 can be checked by Intentry");
    expect(out).toContain("4 are advisory");
    expect(out).toContain("intentry audit-rules --write");
    expect(out).toContain('--kind command --run "pnpm test"');
    expect(renderAudit(auditRules([]))).toMatch(/No rules found/);
  });
});

describe("intentry audit-rules (CLI)", () => {
  async function inRepo(fn: (dir: string, out: string[]) => Promise<void>) {
    const dir = mkdtempSync(join(tmpdir(), "intentry-audit-"));
    execFileSync("git", ["init", "-q"], { cwd: dir });
    const prev = process.cwd(), prevStore = process.env.INTENTRY_STORE;
    process.chdir(dir);
    process.env.INTENTRY_STORE = join(dir, ".intentry", "store.json");
    const out: string[] = [];
    try { await fn(dir, out); } finally {
      process.chdir(prev);
      if (prevStore === undefined) delete process.env.INTENTRY_STORE; else process.env.INTENTRY_STORE = prevStore;
    }
  }
  const io = (out: string[]) => ({ out: (s: string) => out.push(s), err: (s: string) => out.push(s) });

  it("reports, writes shadow checks once, keeps existing entries, and then counts them as checked", async () => {
    await inRepo(async (dir, out) => {
      writeFileSync(join(dir, "CLAUDE.md"), CLAUDE_MD);
      const file = join(dir, "intentry.checks.json");
      writeFileSync(file, JSON.stringify({ version: 1, checks: [{ id: "mine", text: "Keep instruction files clean", check: { kind: "hidden-unicode" } }] }, null, 2) + "\n");

      expect(await run(["audit-rules"], io(out))).toBe(0);
      expect(out.join("\n")).toContain("9 rules found in CLAUDE.md");
      expect(JSON.parse(readFileSync(file, "utf8")).checks).toHaveLength(1); // a report alone writes nothing

      out.length = 0;
      expect(await run(["audit-rules", "--write"], io(out))).toBe(0);
      const checks = JSON.parse(readFileSync(file, "utf8")).checks;
      expect(checks.map((c: any) => c.id)).toEqual(["mine", "audit-no-new-deps", expect.stringMatching(/^audit-protected-paths-/), "audit-public-api", "audit-no-loosening"]);
      expect(checks.slice(1).every((c: any) => c.rollout?.mode === "shadow")).toBe(true);
      expect(checks.some((c: any) => c.check.kind === "command")).toBe(false);
      expect(out.join("\n")).toContain("added 4 check(s) to intentry.checks.json in shadow mode");

      out.length = 0;
      const before = readFileSync(file, "utf8");
      expect(await run(["audit-rules", "--write"], io(out))).toBe(0);
      expect(readFileSync(file, "utf8")).toBe(before);
      expect(out.join("\n")).toContain("4 already checked");

      out.length = 0;
      expect(await run(["audit-rules", "--json"], io(out))).toBe(0);
      const j = JSON.parse(out.join("\n"));
      expect(j.counts).toMatchObject({ total: 9, "already-checked": 4, "needs-approval": 1, advisory: 4 });
    });
  });

  it("refuses to overwrite a checks file that is not valid JSON", async () => {
    await inRepo(async (dir, out) => {
      writeFileSync(join(dir, "AGENTS.md"), "## Rules\n- Do not add new dependencies.\n");
      writeFileSync(join(dir, "intentry.checks.json"), "{ not json");
      expect(await run(["audit-rules", "--write"], io(out))).not.toBe(0);
      expect(readFileSync(join(dir, "intentry.checks.json"), "utf8")).toBe("{ not json");
    });
  });

  it("says where it looked when there are no rules files", async () => {
    await inRepo(async (_dir, out) => {
      expect(await run(["audit-rules"], io(out))).toBe(0);
      expect(out.join("\n")).toMatch(/No rules files found/);
    });
  });

  it("init prints a one-line audit summary when rules files exist", async () => {
    await inRepo(async (dir, out) => {
      writeFileSync(join(dir, "CLAUDE.md"), CLAUDE_MD);
      mkdirSync(join(dir, ".cursor", "rules"), { recursive: true });
      writeFileSync(join(dir, ".cursor", "rules", "style.mdc"), "## Rules\n- Never touch `vendor/`.\n");
      expect(await run(["init", "--no-hook"], io(out))).toBe(0);
      expect(out.join("\n")).toContain("Your rules files have 10 rules; 6 can be checked by Intentry. See: intentry audit-rules");
      expect(existsSync(join(dir, "intentry.checks.json"))).toBe(false);
    });
  });
});
