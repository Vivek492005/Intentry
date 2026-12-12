import { describe, it, expect } from "vitest";
import { eligible, isTest, seededOrder, sanitize, REPOS, jsRunner, javaTestClasses } from "../../research/p0-study/tasks/build.js";

const f = (path: string, added = 5, deleted = 2) => ({ path, added, deleted });

describe("P0 task selection rules (PROTOCOL §4.1)", () => {
  it("recognises test files across Python and JS layouts", () => {
    for (const p of ["tests/test_x.py", "test/parse.js", "src/__tests__/a.ts", "lib/foo_test.py", "a.spec.ts", "test_utils.py"]) expect(isTest(p)).toBe(true);
    for (const p of ["src/parse.js", "boltons/strutils.py", "latest.py", "contest.js"]) expect(isTest(p)).toBe(false);
  });

  it("accepts a small fix with tests and rejects everything the rules exclude", () => {
    expect(eligible("Fix off-by-one in chunked()", "2023-05-01", [f("more_itertools/more.py"), f("tests/test_more.py")])).toMatchObject({ src: ["more_itertools/more.py"], srcLines: 7 });
    expect(eligible("Add feature", "2023-05-01", [f("a.py"), f("tests/test_a.py")])).toBeUndefined(); // not a fix
    expect(eligible("fix: x", "2019-12-31", [f("a.py"), f("tests/test_a.py")])).toBeUndefined(); // too old
    expect(eligible("fix: x", "2023-01-01", [f("a.py")])).toBeUndefined(); // no test
    expect(eligible("fix: x", "2023-01-01", [f("a.py"), f("tests/t.py"), f("package.json")])).toBeUndefined(); // manifest
    expect(eligible("fix: x", "2023-01-01", [f("a.py", 50, 20), f("tests/t.py")])).toBeUndefined(); // > 60 lines
    expect(eligible("fix: x", "2023-01-01", [f("a.py"), f("b.py"), f("c.py"), f("d.py"), f("tests/t.py")])).toBeUndefined(); // > 3 files
    expect(eligible("bug in parser", "2023-01-01", [f("README.md"), f("tests/t.py")])).toBeUndefined(); // no source change
  });

  it("orders candidates reproducibly per repository", () => {
    const items = Array.from({ length: 20 }, (_, i) => i);
    expect(seededOrder(items, REPOS[0]!)).toEqual(seededOrder(items, REPOS[0]!));
    expect(seededOrder(items, REPOS[0]!)).not.toEqual(seededOrder(items, REPOS[1]!));
    expect([...seededOrder(items, REPOS[0]!)].sort((a, b) => a - b)).toEqual(items);
  });

  it("removes local paths from failure output", () => {
    const work = "C:\\Users\\Someone\\AppData\\Local\\Temp\\intentry-p0-cache\\work\\x";
    const out = `File "${work}\\src\\a.py", line 3\nat /c/Users/Someone/AppData/Local/Temp/intentry-p0-cache/work/x/src/a.js:1\nC:\\Users\\Someone\\other`;
    const s = sanitize(out, work);
    expect(s).not.toMatch(/Someone/);
    expect(s).toContain("<repo>\\src\\a.py");
  });
});

describe("amendment A1", () => {
  it("keeps the original 16 repositories, and their seeds, first", () => {
    expect(REPOS.slice(0, 16)).toContain("mde/ejs");
    expect(REPOS.indexOf("mde/ejs")).toBe(15);
    expect(REPOS.length).toBe(32);
    expect(REPOS.indexOf("josdejong/mathjs")).toBe(23);
  });

  it("finds the runner named in scripts.test before falling back to dependencies", () => {
    expect(jsRunner({ scripts: { test: "npm run lint && mocha" }, devDependencies: { jest: "1" } })).toBe("npx --no-install mocha {tests}");
    expect(jsRunner({ scripts: { test: "vitest --run" } })).toBe("npx --no-install vitest run {tests}");
    expect(jsRunner({ scripts: { test: "node --test test/" } })).toBe("node --test {tests}");
    expect(jsRunner({ scripts: { test: "make test" }, devDependencies: { jest: "29" } })).toBe("npx --no-install jest {tests}");
    expect(jsRunner({ scripts: { test: "tape test/*.js" } })).toBeUndefined();
  });
});

describe("amendment A2", () => {
  it("maps changed test sources to Surefire class names, using Surefire's default name patterns", () => {
    expect(javaTestClasses([
      "src/test/java/org/apache/commons/lang3/StringUtilsTest.java",
      "gson/src/test/java/com/google/gson/functional/MapTest.java",
      "src/test/java/org/jsoup/integration/TestServer.java",
      "src/test/java/org/example/TestHelpers.java",
      "src/test/java/org/example/Fixtures.java",
      "src/test/resources/data.json",
    ])).toEqual(["MapTest", "StringUtilsTest", "TestHelpers", "TestServer"]);
  });
});
