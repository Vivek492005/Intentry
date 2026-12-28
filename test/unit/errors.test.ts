import { describe, it, expect } from "vitest";
import { parseError } from "../../src/core/index.js";

const py = `Traceback (most recent call last):
  File "app/main.py", line 42, in <module>
    run()
  File "app/service.py", line 10, in run
    return data["user"]["name"]
KeyError: 'name'`;
const node = `TypeError: Cannot read properties of undefined (reading 'map')
    at renderList (/app/src/list.js:21:15)
    at Object.<anonymous> (/app/src/index.js:5:1)`;
const java = `Exception in thread "main" java.lang.NullPointerException: Cannot invoke "String.length()" because "s" is null
\tat com.acme.Util.len(Util.java:12)
\tat com.acme.Main.main(Main.java:5)`;
const ts = `src/app.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.`;
const rust = `error[E0382]: borrow of moved value: \`v\`
 --> src/main.rs:4:20
  |`;
const go = `panic: runtime error: index out of range [3] with length 3

goroutine 1 [running]:
main.main()
\t/app/main.go:9 +0x1d`;
const c = `main.c:7:5: error: 'x' undeclared (first use in this function)`;
const npm = `npm ERR! code ERESOLVE
npm ERR! ERESOLVE unable to resolve dependency tree`;
const sql = `ERROR 1146 (42S02): Table 'shop.orders' doesn't exist`;

describe("parseError", () => {
  it("python", () => {
    const e = parseError(py)!;
    expect(e.language).toBe("python");
    expect(e.errorType).toBe("KeyError");
    expect(e.message).toBe("'name'");
    expect(e.frames[0]).toMatchObject({ file: "app/service.py", line: 10 });
  });
  it("node", () => {
    const e = parseError(node)!;
    expect(e.language).toBe("javascript");
    expect(e.errorType).toBe("TypeError");
    expect(e.frames[0]).toMatchObject({ file: "/app/src/list.js", line: 21, col: 15 });
  });
  it("java", () => {
    const e = parseError(java)!;
    expect(e.language).toBe("java");
    expect(e.errorType).toBe("java.lang.NullPointerException");
    expect(e.frames[0]).toMatchObject({ file: "Util.java", line: 12 });
  });
  it("typescript", () => {
    const e = parseError(ts)!;
    expect(e).toMatchObject({ language: "typescript", errorType: "TS2322" });
    expect(e.frames[0]).toMatchObject({ file: "src/app.ts", line: 12, col: 5 });
  });
  it("rust", () => expect(parseError(rust)).toMatchObject({ language: "rust", errorType: "E0382" }));
  it("go panic", () => expect(parseError(go)).toMatchObject({ language: "go", errorType: "panic" }));
  it("c compile", () => expect(parseError(c)).toMatchObject({ language: "c/c++", frames: [{ file: "main.c", line: 7, col: 5 }] }));
  it("npm", () => expect(parseError(npm)).toMatchObject({ language: "npm", errorType: "ERESOLVE" }));
  it("sql", () => expect(parseError(sql)).toMatchObject({ language: "sql" }));
  it("returns null for normal prose and empty", () => {
    expect(parseError("Please help me write a function that sorts a list.")).toBeNull();
    expect(parseError("")).toBeNull();
  });
  describe("single-line errors (regression: \"No recognizable error format.\")", () => {
    it("errno code", () => expect(parseError("ECONNRESET: socket hang up")).toMatchObject({ language: "system", errorType: "ECONNRESET", message: "socket hang up" }));
    it("JS error with an inline location", () =>
      expect(parseError("TypeError: Cannot read properties of undefined (reading 'map') at Cart.render (src/cart.js:42:17)")).toMatchObject({
        language: "javascript", errorType: "TypeError", message: "Cannot read properties of undefined (reading 'map')",
        frames: [{ fn: "Cart.render", file: "src/cart.js", line: 42, col: 17 }],
      }));
    it("git fatal", () => expect(parseError("fatal: not a git repository (or any of the parent directories): .git")).toMatchObject({ language: "git", errorType: "fatal" }));
    it("python error name", () => expect(parseError("ModuleNotFoundError: No module named 'requests'")).toMatchObject({ language: "python", errorType: "ModuleNotFoundError" }));
    it("rust error code", () => expect(parseError("error[E0425]: cannot find value `x` in this scope")).toMatchObject({ language: "rust", errorType: "E0425" }));
    it("an error line inside a short prompt", () => expect(parseError("fix this please\nReferenceError: user is not defined")).toMatchObject({ language: "javascript", errorType: "ReferenceError", message: "user is not defined" }));
    it("still returns null for prose that only mentions errors", () => {
      for (const t of ["The TypeError happens when I click save", "Error handling: add retries to the fetch wrapper", "Note: ENOENT is not the issue here", "Use a TypeError when the input is wrong"]) expect(parseError(t), t).toBeNull();
      expect(parseError("one\ntwo\nthree\nTypeError: too far down in a long message")).toBeNull();
    });
    it("multi-line traces still go to the specific parsers", () => {
      expect(parseError(node)).toMatchObject({ language: "javascript", frames: [{ fn: "renderList" }, { fn: "Object.<anonymous>" }] });
    });
  });
  it("never throws on garbage / huge input", () => {
    expect(() => parseError("\u0000\u0001".repeat(1000))).not.toThrow();
    expect(parseError("x".repeat(300_000))).toBeNull();
  });
});
