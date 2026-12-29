import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { detectDrift, renderDrift, extractFacts } from "../../src/core/index.js";
import { run } from "../../src/cli.js";

const AGENTS = `# Rules
- Use npm for package management.
- Never touch the migrations/ folder.
- Do not add new dependencies without asking first.
- Prefer small, focused functions.
- Run the linter before committing.
`;
const CLAUDE = `# Rules
- Use pnpm for package management.
- Never touch the db/migrations/ folder.
- Do not add dependencies without asking.
- Keep functions small and focused.
- Use the TodoWrite tool for multi-step work.
`;
const CURSOR = `---
description: style
alwaysApply: true
---
- Do not use default exports.
`;
const files = [
  { path: "AGENTS.md", text: AGENTS },
  { path: "CLAUDE.md", text: CLAUDE },
  { path: ".cursor/rules/style.mdc", text: CURSOR },
];

describe("drift between rules files (B6)", () => {
  it("finds contradictions, rules changed in one file only, and rules some files lack", () => {
    const r = detectDrift(files);
    expect(r.groups.map((g) => g.label)).toEqual(["AGENTS.md", "CLAUDE.md", "Cursor rules"]);
    expect(r.conflicts).toEqual([{
      a: { file: "AGENTS.md", text: "Use npm for package management." },
      b: { file: "CLAUDE.md", text: "Use pnpm for package management." },
      reason: expect.stringContaining("package manager"),
    }]);
    expect(r.diverged).toEqual([{ a: { file: "AGENTS.md", text: "Never touch the migrations/ folder." }, b: { file: "CLAUDE.md", text: "Never touch the db/migrations/ folder." } }]);
    // reworded rules count as the same rule; rules already flagged above are not listed again
    expect(r.partial.map((p) => [p.text, p.in.map((l) => l.file), p.missingFrom])).toEqual([
      ["Do not add new dependencies without asking first.", ["AGENTS.md", "CLAUDE.md"], ["Cursor rules"]],
      ["Prefer small, focused functions.", ["AGENTS.md", "CLAUDE.md"], ["Cursor rules"]],
      ["Run the linter before committing.", ["AGENTS.md"], ["CLAUDE.md", "Cursor rules"]],
      ["Use the TodoWrite tool for multi-step work.", ["CLAUDE.md"], ["AGENTS.md", "Cursor rules"]],
      ["Do not use default exports.", [".cursor/rules/style.mdc"], ["AGENTS.md", "CLAUDE.md"]],
    ]);
  });

  it("reads Cursor .mdc rules without their frontmatter", () => {
    expect(extractFacts(CURSOR).map((f) => f.text)).toEqual(["Do not use default exports."]);
    expect(extractFacts("---\nglobs: src/**\nalwaysApply: false\n---\n# Rules\n- Never touch vendor/.\n").map((f) => f.text)).toEqual(["Never touch vendor/."]);
  });

  it("treats a file that imports another (@AGENTS.md) as having its rules", () => {
    const r = detectDrift([
      { path: "AGENTS.md", text: "# Rules\n- Run the linter before committing.\n- Never touch the migrations/ folder.\n" },
      { path: "CLAUDE.md", text: "@AGENTS.md\n\n## Claude-only rules\n- Use the TodoWrite tool for multi-step work.\n" },
    ]);
    expect(r.includes).toEqual([{ file: "CLAUDE.md", includes: "AGENTS.md" }]);
    expect(r.partial.map((p) => [p.text, p.missingFrom])).toEqual([["Use the TodoWrite tool for multi-step work.", ["AGENTS.md"]]]);
  });

  it("says when files are identical copies, and reports nothing else for them", () => {
    const r = detectDrift([{ path: "AGENTS.md", text: AGENTS }, { path: "CLAUDE.md", text: AGENTS }]);
    expect(r.identical).toEqual([{ file: "CLAUDE.md", sameAs: "AGENTS.md" }]);
    expect(r.conflicts.length + r.diverged.length + r.partial.length).toBe(0);
  });

  it("notices Intentry's managed blocks that no longer match each other", () => {
    const block = (s: string) => `\n<!-- intentry:start -->\n${s}\n<!-- intentry:end -->\n`;
    const differ = detectDrift([
      { path: "AGENTS.md", text: "# Rules\n- Run the linter.\n" + block("- Never edit generated/ files.") },
      { path: "CLAUDE.md", text: "# Rules\n- Run the linter.\n" + block("- Never edit generated/ files.\n- Use pnpm.") },
    ]);
    expect(differ.managedBlocksDiffer).toEqual(["AGENTS.md", "CLAUDE.md"]);
    const same = detectDrift([
      { path: "AGENTS.md", text: "x\n" + block("- Never edit generated/ files.") },
      { path: "CLAUDE.md", text: "y\n" + block("-   Never edit generated/ files.") },
    ]);
    expect(same.managedBlocksDiffer).toBeUndefined();
  });

  it("renders a report a person can act on", () => {
    const out = renderDrift(detectDrift(files));
    expect(out).toContain("Compared AGENTS.md, CLAUDE.md, Cursor rules (.cursor/rules/style.mdc).");
    expect(out).toContain("1 contradiction, 1 rule that differs, 5 rules found in only some files.");
    expect(out).toContain('AGENTS.md: "Use npm for package management."');
    expect(out).toContain('CLAUDE.md: "Use pnpm for package management."');
    expect(out).toMatch(/"Run the linter before committing\." \s+only in AGENTS\.md; not in CLAUDE\.md, Cursor rules/);
    expect(renderDrift(detectDrift([{ path: "AGENTS.md", text: AGENTS }]))).toMatch(/Only one rules file/);
  });

  it("intentry drift: report, --json, and --strict fails on contradictions", async () => {
    const dir = mkdtempSync(join(tmpdir(), "intentry-drift-"));
    execFileSync("git", ["init", "-q"], { cwd: dir });
    writeFileSync(join(dir, "AGENTS.md"), AGENTS);
    writeFileSync(join(dir, "CLAUDE.md"), CLAUDE);
    mkdirSync(join(dir, ".cursor", "rules"), { recursive: true });
    writeFileSync(join(dir, ".cursor", "rules", "style.mdc"), CURSOR);
    const prev = process.cwd();
    process.chdir(dir);
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(s) };
    try {
      expect(await run(["drift"], io)).toBe(0);
      expect(out.join("\n")).toContain("1 contradiction");
      out.length = 0;
      expect(await run(["drift", "--json"], io)).toBe(0);
      expect(JSON.parse(out.join("\n")).conflicts).toHaveLength(1);
      expect(await run(["drift", "--strict"], io)).toBe(1);
      expect(await run(["drift", "--strict", "AGENTS.md"], io)).toBe(0); // one file: nothing to compare
    } finally { process.chdir(prev); }
  });
});
