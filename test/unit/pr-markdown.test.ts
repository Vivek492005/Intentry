import { describe, it, expect } from "vitest";
import { renderMarkdown, PR_COMMENT_MARK } from "../../src/verify.js";
import type { CheckResult } from "../../src/core/index.js";

const r = (status: CheckResult["status"], text: string, details: string[] = []): CheckResult => ({ id: text, text, kind: "no-new-deps", status, details });

describe("verify as markdown (PR comment / job summary)", () => {
  it("starts with the hidden marker and puts violations first", () => {
    const md = renderMarkdown([r("pass", "Keep the API"), r("violation", "No new deps", ["package.json: added left-pad"])], { base: "origin/main" });
    expect(md.startsWith(PR_COMMENT_MARK)).toBe(true);
    expect(md).toMatch(/### Intentry verify: 1 rule violated/);
    const rows = md.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| |"));
    expect(rows[0]).toMatch(/fail.*No new deps.*left-pad/);
    expect(rows[1]).toMatch(/pass.*Keep the API/);
    expect(md).toMatch(/against `origin\/main`/);
  });

  it("escapes pipes, newlines and HTML so a rule cannot break the table or inject markup", () => {
    const md = renderMarkdown([r("violation", "a | b\n<img src=x>", ["x|y"])]);
    const row = md.split("\n").find((l) => l.includes("a \\| b"))!;
    expect(row).toContain("&lt;img");
    expect(row).toContain("x\\|y");
    expect(row.split(/(?<!\\)\|/).length).toBe(6); // 4 cells + the two outer bars
  });

  it.skip("caps long detail lists", () => {
    const md = renderMarkdown([r("violation", "x", ["1", "2", "3", "4", "5", "6", "7"])]);
    expect(md).toMatch(/5<br>… and 2 more/);
  });

  it("says so when everything passed or nothing ran", () => {
    expect(renderMarkdown([r("pass", "a"), r("pass", "b")])).toMatch(/all 2 checks passed/);
    expect(renderMarkdown([])).toMatch(/no checks to run/);
  });
});
