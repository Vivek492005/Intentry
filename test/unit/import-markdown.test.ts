import { describe, it, expect } from "vitest";
import { extractFacts, stripInlineMarkdown } from "../../src/core/extract.js";
import { sentences } from "../../src/core/patterns.js";

// Found by dogfooding: `intentry import` on this repo's own AGENTS.md (2026-12-14).
const AGENTS = `# AGENTS.md

## Hard invariants (never break)
1. **Hook must never block, throw, or print anything but one JSON object.** Always exit 0. It may only ADD context.
2. **No telemetry, no network calls** except the configured endpoints.
3. Only a human creates one (refused when \`INTENTRY_AGENT\` is set).
4. **Never edit files in the user's home folder** (e.g. \`~/.codex/config.toml\`): print instructions instead.
5. A long item that goes on
   over a second, indented line.

Should we use Bun?

## Backlog (the study decides the order)
1. **Better public-api check**: use the compiler API.
   *AC:* fixture tests for re-exports; no false positives.
2. Never ship this before the study.
`;

describe("import from a rules file (dogfooding regressions)", () => {
  const facts = extractFacts(AGENTS);
  const texts = facts.map((f) => f.text);

  it("keeps a list item whole, so later sentences keep their subject", () => {
    expect(texts).toContain("Hook must never block, throw, or print anything but one JSON object. Always exit 0. It may only ADD context.");
    expect(texts.some((t) => t.startsWith("It may only"))).toBe(false);
  });

  it("does not split on e.g. and keeps underscores inside names", () => {
    expect(texts).toContain("Never edit files in the user's home folder (e.g. ~/.codex/config.toml): print instructions instead.");
    expect(texts.find((t) => t.includes("INTENTRY_AGENT"))).toBe("Only a human creates one (refused when INTENTRY_AGENT is set).");
    expect(texts.every((t) => !/[`*]/.test(t))).toBe(true);
  });

  it("treats items under a rules heading as constraints even without must/never", () => {
    expect(facts.find((f) => f.text.startsWith("No telemetry"))?.type).toBe("constraint");
  });

  it("joins indented continuation lines and skips questions", () => {
    expect(texts).toContain("A long item that goes on over a second, indented line.");
    expect(texts.some((t) => /Bun/.test(t))).toBe(false);
  });

  it("skips backlog sections and acceptance criteria", () => {
    expect(texts.some((t) => /public-api|AC|ship this/.test(t))).toBe(false);
  });
});

describe("markdown and sentence helpers", () => {
  it("strips emphasis and code but not snake_case", () => {
    expect(stripInlineMarkdown("**Bold** and *it* and `code_x` and snake_case_name and __u__ and [link](http://x)")).toBe("Bold and it and code_x and snake_case_name and u and link");
  });
  it("does not end a sentence at common abbreviations", () => {
    expect(sentences("Use a tool, e.g. vitest. Then stop.", 3)).toEqual(["Use a tool, e.g. vitest.", "Then stop."]);
  });
});
