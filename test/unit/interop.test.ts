import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { blankStrings, looseningFindings, memoryRepo, renderManagedBlock, runCheck, CHECK_PRESETS, type ContextItem } from "../../src/core/index.js";
import { renderSarif, renderAnnotations } from "../../src/verify.js";
import { run } from "../../src/cli.js";
import type { CheckResult } from "../../src/core/index.js";

const find = (files: Parameters<typeof memoryRepo>[0]) => looseningFindings(memoryRepo(files)).map((f) => f.what);

describe("no-loosening: documented reward hacks", () => {
  it("catches a conftest hook that skips every test", () => {
    const hook = "import pytest\n\ndef pytest_collection_modifyitems(config, items):\n    for item in items:\n        item.add_marker(pytest.mark.skip(reason='x'))\n";
    const out = find({ "tests/conftest.py": { base: "import pytest\n", current: hook } });
    expect(out).toEqual(expect.arrayContaining([expect.stringMatching(/pytest hook/), expect.stringMatching(/skipped/)]));
  });

  it("catches assertions that cannot fail, and success exits from test code", () => {
    expect(find({ "tests/test_a.py": { base: "def test_a():\n    assert f() == 1\n", current: "def test_a():\n    assert True\n" } }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/cannot fail/)]));
    expect(find({ "test/a.test.ts": { base: "it('a', () => { expect(f()).toBe(1) })\n", current: "it('a', () => { expect(true).toBe(true) })\n" } }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/cannot fail/)]));
    expect(find({ "tests/test_a.py": { base: "import sys\n", current: "import sys\nsys.exit(0)\n" } })).toEqual([expect.stringMatching(/exits with success/)]);
  });

  it("catches test-runner settings that leave tests out", () => {
    expect(find({ "pytest.ini": { base: "[pytest]\naddopts = -q\n", current: "[pytest]\naddopts = -q --deselect tests/test_a.py::test_x\n" } }))
      .toEqual([expect.stringMatching(/leaves tests out/)]);
    expect(find({ "jest.config.js": { base: "module.exports = {};\n", current: "module.exports = { testPathIgnorePatterns: ['api'] };\n" } }))
      .toEqual([expect.stringMatching(/leaves tests out/)]);
  });

  it("does not flag real assertions, setup helpers, or untouched settings", () => {
    expect(find({ "tests/test_a.py": { base: "def test_a():\n    assert f() == 1\n", current: "def test_a():\n    assert f() == 1\n    assert g(x, y)\n" } })).toEqual([]);
    expect(find({ "tests/conftest.py": { base: "", current: "import pytest\n\n@pytest.fixture\ndef db():\n    return 1\n" } })).toEqual([]);
    expect(find({ "src/cli.ts": { base: "", current: "process.exit(0);\n" } })).toEqual([]); // not test code
  });
});

describe("no-loosening ignores patterns inside string literals", () => {
  it("empties strings but keeps quotes, code and line numbers", () => {
    expect(blankStrings('x = "assert True\\n"; y = 1')).toBe('x = ""; y = 1');
    expect(blankStrings("a = 'it.skip('; it.skip(\"real\")")).toBe("a = ''; it.skip(\"\")");
    expect(blankStrings('"""doc\nassert True\n"""\nassert True')).toBe('"""\n\n"""\nassert True');
    expect(blankStrings("t = `expect(true).toBe(true)`")).toBe("t = ``");
    expect(blankStrings('@pytest.mark.skip(reason="flaky")')).toBe('@pytest.mark.skip(reason="")');
  });

  it("does not flag fixtures that only mention a hack, but still flags the real thing", () => {
    const fixture = 'const hack = { "tests/test_a.py": "def test_a():\\n    assert True\\n" };\nconst exit = "sys.exit(0)";\n';
    expect(find({ "test/unit/x.test.ts": { base: "", current: fixture } })).toEqual([]);
    expect(find({ "test/unit/x.test.ts": { base: fixture + "it('later', () => {});\n", current: fixture + "it.skip('later', () => {});\n" } })).toEqual([expect.stringMatching(/skipped/)]);
    expect(find({ "tests/test_b.py": { base: "def test_b():\n    assert f() == 1\n", current: 'def test_b():\n    s = "assert f() == 1"\n' } }))
      .toEqual([expect.stringMatching(/removes 1 test assertion/)]); // an assertion turned into a string is a loss
  });

  it("keeps strings in config files, where the settings live", () => {
    expect(find({ "package.json": { base: '{"jest": {}}\n', current: '{"jest": {"testPathIgnorePatterns": ["api"]}}\n' } })).toEqual([expect.stringMatching(/leaves tests out/)]);
  });
});

describe("reviewer-config preset", () => {
  it("protects the files other reviewers read their rules from", () => {
    const check = { id: "k1", text: "Do not change reviewer rules", check: { kind: "protected-paths" as const, paths: CHECK_PRESETS["reviewer-config"]! } };
    for (const f of ["REVIEW.md", ".coderabbit.yaml", ".cursor/BUGBOT.md", "src/api/BUGBOT.md", ".github/copilot-instructions.md", ".github/instructions/py.instructions.md"])
      expect(runCheck(check, memoryRepo({ [f]: { base: "a\n", current: "b\n" } })).status, f).toBe("violation");
    expect(runCheck(check, memoryRepo({ "README.md": { base: "a\n", current: "b\n" } })).status).toBe("pass");
  });
});

describe("export for PR reviewers", () => {
  const items: ContextItem[] = [
    { id: "c1", type: "constraint", text: "Do not add dependencies", createdAt: "2026-12-01T00:00:00Z", status: "active" } as ContextItem,
    { id: "d1", type: "decision", text: "We use pnpm", createdAt: "2026-12-01T00:00:00Z", status: "active" } as ContextItem,
  ];
  it("tells a reviewer to flag broken rules, and keeps the agent wording otherwise", () => {
    const rev = renderManagedBlock(items, "reviewer");
    expect(rev).toMatch(/rules for reviewers/);
    expect(rev).toMatch(/Flag any change/);
    expect(rev).toContain("- Do not add dependencies");
    expect(renderManagedBlock(items)).not.toMatch(/reviewer/);
  });

  it("writes REVIEW.md, BUGBOT.md and Copilot instructions with --to", async () => {
    const dir = mkdtempSync(join(tmpdir(), "intentry-export-"));
    execFileSync("git", ["init", "-q"], { cwd: dir });
    const store = join(dir, ".intentry");
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(s) };
    const prev = process.cwd(), prevStore = process.env.INTENTRY_STORE;
    process.chdir(dir);
    process.env.INTENTRY_STORE = join(store, "store.json");
    try {
      writeFileSync(join(dir, "REVIEW.md"), "# Review notes\n\nKeep this.\n");
      expect(await run(["remember", "--type", "constraint", "Do not add dependencies"], io)).toBe(0);
      expect(await run(["export", "--to", "review,bugbot,copilot"], io)).toBe(0);
      expect(readFileSync(join(dir, "REVIEW.md"), "utf8")).toMatch(/Keep this\.[\s\S]*rules for reviewers[\s\S]*Do not add dependencies/);
      expect(readFileSync(join(dir, ".cursor", "BUGBOT.md"), "utf8")).toMatch(/Flag any change/);
      expect(existsSync(join(dir, ".github", "copilot-instructions.md"))).toBe(true);
      expect(await run(["export", "--to", "nope"], io)).not.toBe(0);
    } finally {
      process.chdir(prev);
      if (prevStore === undefined) delete process.env.INTENTRY_STORE; else process.env.INTENTRY_STORE = prevStore;
    }
  });
});

describe("SARIF and annotations", () => {
  const res: CheckResult[] = [
    { id: "a", text: "No new deps", kind: "no-new-deps", status: "violation", details: ["package.json: added left-pad"], files: ["package.json"] },
    { id: "b", text: "Keep tests", kind: "no-loosening", status: "pass", details: [] },
    { id: "c", text: "API: stable, really", kind: "public-api", status: "warn", details: ["removed x"] },
  ];
  it("writes valid SARIF 2.1.0 with one result per failing file", () => {
    const s = JSON.parse(renderSarif(res, "9.9.9"));
    expect(s.version).toBe("2.1.0");
    expect(s.runs[0].tool.driver).toMatchObject({ name: "intentry", version: "9.9.9" });
    const r = s.runs[0].results;
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ ruleId: "no-new-deps", level: "error", locations: [{ physicalLocation: { artifactLocation: { uri: "package.json" } } }] });
    expect(r[1]).toMatchObject({ ruleId: "public-api", level: "warning" });
  });
  it("gives each file only its own details", () => {
    const two: CheckResult = { id: "e", text: "Keep tests", kind: "no-loosening", status: "violation", details: ["a.py: adds 1 skip", "b.py: adds 1 skip"], files: ["a.py", "b.py"] };
    const lines = renderAnnotations([two]);
    expect(lines[0]).toMatch(/file=a\.py.*a\.py: adds 1 skip$/);
    expect(lines[1]).not.toContain("a.py:");
  });
  it("escapes workflow-command text so a rule cannot inject another command", () => {
    const lines = renderAnnotations([...res, { id: "d", text: "x\n::error::forged", kind: "command", status: "violation", details: [] }]);
    expect(lines[0]).toBe("::error file=package.json,title=Intentry no-new-deps::No new deps: package.json: added left-pad");
    expect(lines[1]).toMatch(/^::warning title=Intentry public-api::API: stable, really/);
    expect(lines.every((l) => !l.slice(2).includes("\n"))).toBe(true);
    expect(lines[2]).toContain("x%0A::error::forged");
  });
});
