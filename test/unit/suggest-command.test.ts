import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suggestCheck, testCommandIn } from "../../src/core/checks.js";

describe("test command named in the rule", () => {
  it("takes package-manager commands written in the rule", () => {
    expect(testCommandIn("Before a pull request, the tests and the typecheck must pass across the workspace (pnpm -r test, pnpm -r typecheck).")).toBe("pnpm -r test");
    expect(testCommandIn("All tests must pass: yarn run test:unit")).toBe("yarn run test:unit");
    expect(testCommandIn("Run python -m pytest -q before pushing; tests must pass.")).toBe("python -m pytest -q");
    expect(testCommandIn("go test ./... must stay green.")).toBe("go test ./...");
  });

  it("takes any test command inside backticks", () => {
    expect(testCommandIn("Tests must pass (`make test`).")).toBe("make test");
  });

  it("does not read ordinary English as a command", () => {
    expect(testCommandIn("Always go test the change on a phone before merging.")).toBeUndefined();
    expect(testCommandIn("Make test cases for every bug fix.")).toBeUndefined();
    expect(testCommandIn("Run `npm run verify` before every commit.")).toBeUndefined();
  });
});

describe("suggestCheck command choice", () => {
  const sunday = "Before a pull request, the tests and the typecheck must pass across the workspace (pnpm -r test, pnpm -r typecheck).";

  it("prefers the rule's own command over the project guess (regression: suggested npm test for a pnpm rule)", () => {
    const s = suggestCheck(sunday, { testCommand: "npm test" });
    expect(s?.needsApproval).toBe(true);
    expect((s?.spec as { run: string }).run).toBe("pnpm -r test");
    expect(s?.reason).toMatch(/the rule names/);
  });

  it("falls back to the project guess when the rule names no command", () => {
    const s = suggestCheck("All tests must pass before merging.", { testCommand: "npm test" });
    expect((s?.spec as { run: string }).run).toBe("npm test");
  });

  it("the CLI guesses from the store's project, not from the folder it runs in", async () => {
    const { run } = await import("../../src/cli.js");
    // a pnpm project; the test process itself runs in Intentry's own (npm) repository
    const proj = mkdtempSync(join(tmpdir(), "intentry-pnpm-"));
    writeFileSync(join(proj, "package.json"), JSON.stringify({ name: "p", scripts: { test: "vitest run" } }));
    writeFileSync(join(proj, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
    const prev = { store: process.env.INTENTRY_STORE, agent: process.env.INTENTRY_AGENT, log: process.env.INTENTRY_LOG };
    process.env.INTENTRY_STORE = join(proj, ".intentry", "store.json");
    process.env.INTENTRY_LOG = "0";
    delete process.env.INTENTRY_AGENT;
    const out: string[] = [];
    try {
      expect(await run(["remember", "--type", "constraint", "All tests must pass before merging."], { out: (s) => out.push(s), err: () => {} })).toBe(0);
    } finally {
      for (const [k, v] of [["INTENTRY_STORE", prev.store], ["INTENTRY_AGENT", prev.agent], ["INTENTRY_LOG", prev.log]] as const) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
    expect(out.join("\n")).toContain("`pnpm test`");
    expect(out.join("\n")).not.toContain("`npm test`");
  });
});
