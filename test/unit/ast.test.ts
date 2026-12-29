import { describe, it, expect, afterEach } from "vitest";
import { looseningFindings, memoryRepo, removedExports, runCheck, setApiExtractor, setCodeView, breakingChange } from "../../src/core/index.js";
import { astApi, astCode, installAst } from "../../src/ast.js";

type Files = Parameters<typeof memoryRepo>[0];
const loose = (files: Files) => looseningFindings(memoryRepo(files)).map((f) => f.what);
const api = (files: Files) => removedExports(memoryRepo(files));
const withAst = <T>(fn: () => T): T => { setCodeView(astCode); setApiExtractor(astApi); return fn(); };
afterEach(() => { setCodeView(undefined); setApiExtractor(undefined); });

describe("syntax-tree code view", () => {
  it("blanks comments and string contents but keeps code and line breaks", () => {
    const src = "// expect(a)\nconst s = `x ${y} z`; /* it.skip( */ expect(b).toBe(1)\n";
    const out = astCode("a.test.ts", src)!;
    expect(out.split("\n").length).toBe(src.split("\n").length);
    expect(out).not.toMatch(/expect\(a\)|it\.skip/);
    expect(out).toMatch(/expect\(b\)\.toBe\(1\)/);
    expect(out).toMatch(/\$\{y\}/); // template substitutions are code
  });

  it("keeps positions with non-ASCII text", () => {
    const src = "const é = '😀 ü'; // ñ expect(x)\nexpect(é).toBe(1)\n";
    const out = astCode("a.test.ts", src)!;
    expect(out.length).toBe(src.length);
    expect(out.split("\n")[1]).toBe("expect(é).toBe(1)");
    expect(out).not.toMatch(/expect\(x\)/);
  });

  it("lines up with characters outside the BMP (found by the B1 benchmark on sympy)", () => {
    // ast-grep counts UTF-16 units; counting code points shifted the blanking into the code after "𝟙"
    const ts = "expect(f('\u{1D7D9}a')).toBe('b')\n";
    expect(astCode("a.test.ts", ts)).toBe("expect(f('   ')).toBe(' ')\n");
    const py = 'def test_a():\n    assert f("w\u{1D7D9}") == ("w", ["\u{1D7D9}"])\n';
    const out = astCode("tests/test_a.py", py);
    if (out !== undefined) expect(out).toBe('def test_a():\n    assert f("   ") == (" ", ["  "])\n'); // undefined if the Python grammar did not load
  });

  it("gives up on files that do not parse, so the regex view is used", () => {
    expect(astCode("a.test.ts", "it('a', () => { expect(1).toBe(1)\n")).toBeUndefined();
  });
});

describe("no-loosening with syntax trees", () => {
  const commentOut = { "test/a.test.ts": { base: "it('a', () => {\n  expect(f()).toBe(1);\n});\n", current: "it('a', () => {\n  // expect(f()).toBe(1);\n});\n" } };

  it("catches an assertion that was commented out (the regex reading misses it)", () => {
    expect(loose(commentOut)).toEqual([]);
    expect(withAst(() => loose(commentOut))).toEqual([expect.stringMatching(/removes 1 test assertion/)]);
  });

  it("catches a Python assertion turned into a comment", () => {
    const files = { "tests/test_a.py": { base: "def test_a():\n    assert f() == 1\n", current: "def test_a():\n    # assert f() == 1\n    pass\n" } };
    expect(withAst(() => loose(files))).toEqual([expect.stringMatching(/removes 1 test assertion/)]);
  });

  it("does not flag a skip marker that only appears in a comment or docstring", () => {
    const files = { "test/a.test.ts": { base: "it('a', () => {})\n", current: "// TODO: it.skip('a') once fixed\nit('a', () => {})\n" } };
    expect(loose(files)).toEqual([expect.stringMatching(/skipped/)]);
    expect(withAst(() => loose(files))).toEqual([]);
  });

  it("still counts suppressions, which live in comments", () => {
    const files = { "src/a.ts": { base: "f()\n", current: "// eslint-disable-next-line\nf()\n" } };
    expect(withAst(() => loose(files))).toEqual([expect.stringMatching(/suppression/)]);
  });
});

describe("public-api with syntax trees", () => {
  it("reports breaking signature changes and ignores safe ones", () => {
    const files = { "src/a.ts": {
      base: "export function add(a: number, b: number): number { return a + b }\nexport function fmt(x: string) { return x }\nexport const go = (n: number): void => {}\n",
      current: "export function add(a: number, b: number, c: number): number { return a + b + c }\nexport function fmt(x: string, pad = 0) { return x }\nexport const go = (n: string): void => {}\n",
    } };
    expect(api(files)).toEqual([]); // regex sees only names
    const r = withAst(() => api(files));
    expect(r).toHaveLength(1);
    expect(r[0]!.removed).toEqual([]);
    expect(r[0]!.changed).toEqual(["add (needs 3 argument(s), was 2)", "go (parameter 1 is string, was number)"]);
  });

  it("follows export * to see names that a barrel file stops re-exporting", () => {
    const files = {
      "src/index.ts": { base: "export * from \"./math.js\";\nexport * from \"./text\";\n", current: "export * from \"./text\";\n" },
      "src/math.ts": { base: "export function add() {}\nexport const PI = 3.14\n", current: "export function add() {}\nexport const PI = 3.14\n" },
      "src/text.ts": { base: "export function trim() {}\n", current: "export function trim() {}\n" },
    };
    expect(api(files)).toEqual([]); // regex cannot see through export *
    expect(withAst(() => api(files))).toEqual([{ file: "src/index.ts", removed: ["add", "PI"], changed: [] }]);
  });

  it("reports a changed signature once, in the file that defines it, not again through export *", () => {
    const files = {
      "src/index.ts": { base: "export * from \"./text\";\n", current: "export * from \"./text\";\n" },
      "src/text.ts": { base: "export function trim(s: string) {}\n", current: "export function trim(s: string, c: string) {}\n" },
    };
    expect(withAst(() => api(files))).toEqual([{ file: "src/text.ts", removed: [], changed: ["trim (needs 2 argument(s), was 1)"] }]);
  });

  it("reads Python names and signatures, honouring __all__ and decorators", () => {
    const files = { "pkg/api.py": {
      base: "import functools\n\n@functools.cache\ndef load(path):\n    pass\n\ndef save(path, data=None):\n    pass\n\ndef _helper():\n    pass\n",
      current: "import functools\n\n@functools.cache\ndef load(path, mode):\n    pass\n\ndef save(path, data=None, *, fsync=False):\n    pass\n",
    } };
    expect(withAst(() => api(files))).toEqual([{ file: "pkg/api.py", removed: [], changed: ["load (needs 2 argument(s), was 1)"] }]);
  });

  it("falls back to the regex reading when one side does not parse", () => {
    const files = { "src/a.ts": { base: "export function a() {}\nexport function b() {}\n", current: "export function a() {\nexport function b() {}\n" } };
    expect(withAst(() => api(files))).toEqual(api(files));
  });

  it("puts changed signatures in the check details", () => {
    const repo = memoryRepo({ "src/a.ts": { base: "export function add(a: number) {}\nexport function old() {}\n", current: "export function add(a: number, b: number) {}\n" } });
    const r = withAst(() => runCheck({ id: "api", text: "keep the API", check: { kind: "public-api" } }, repo));
    expect(r.details).toEqual(["src/a.ts: removed old; changed signature of add (needs 2 argument(s), was 1)"]);
  });
});

describe("breakingChange", () => {
  const sig = (params: [boolean, boolean, string][], ret = "") => ({ params: params.map(([optional, rest, type]) => ({ optional, rest, type })), ret });
  it("treats new optional parameters and unknown types as safe", () => {
    expect(breakingChange(sig([[false, false, ""]]), sig([[false, false, ""], [true, false, ""]]))).toBeUndefined();
    expect(breakingChange(sig([[false, false, "number"]]), sig([[false, false, ""]]))).toBeUndefined();
    expect(breakingChange(null, sig([]))).toBeUndefined();
  });
  it("flags dropped parameters unless a rest parameter takes them", () => {
    expect(breakingChange(sig([[false, false, ""], [true, false, ""]]), sig([[false, false, ""]]))).toMatch(/takes 1/);
    expect(breakingChange(sig([[false, false, ""], [true, false, ""]]), sig([[false, false, ""], [false, true, ""]]))).toBeUndefined();
    expect(breakingChange(sig([], "string"), sig([], "number"))).toMatch(/returns number/);
  });
});

it("installAst respects INTENTRY_NO_AST", () => {
  installAst({ INTENTRY_NO_AST: "1" });
  const files = { "test/a.test.ts": { base: "expect(f()).toBe(1)\n", current: "// expect(f()).toBe(1)\n" } };
  expect(loose(files)).toEqual([]);
});
