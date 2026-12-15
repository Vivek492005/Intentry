import { describe, it, expect } from "vitest";
import { addedDependencies, removedExports, exportedSymbols, type RepoView } from "../../src/core/index.js";
import { looseningFindings } from "../../src/core/loosening.js";

function repo(base: Record<string, string>, cur: Record<string, string | undefined>): RepoView {
  const files = [...new Set([...Object.keys(base), ...Object.keys(cur)])].filter((f) => base[f] !== cur[f]);
  return { changedFiles: () => files, readBase: (p) => base[p], readCurrent: (p) => (p in cur ? cur[p] : base[p]) };
}

const pom = (deps: string) => `<project><modelVersion>4.0.0</modelVersion>
  <!-- <dependency><groupId>commented</groupId><artifactId>out</artifactId></dependency> -->
  <dependencies>${deps}</dependencies></project>`;
const dep = (g: string, a: string) => `<dependency>\n  <groupId>${g}</groupId>\n  <artifactId>${a}</artifactId>\n  <version>1.0</version>\n</dependency>`;

describe("no-new-deps for Java and Python manifests", () => {
  it("reads Maven coordinates and ignores commented-out ones", () => {
    const r = repo({ "pom.xml": pom(dep("org.slf4j", "slf4j-api")) }, { "pom.xml": pom(dep("org.slf4j", "slf4j-api") + dep("com.google.guava", "guava")) });
    expect(addedDependencies(r)).toEqual([{ file: "pom.xml", added: ["com.google.guava:guava"] }]);
  });

  it("does not flag a version bump in Maven", () => {
    const r = repo({ "pom.xml": pom(dep("junit", "junit")) }, { "pom.xml": pom(dep("junit", "junit").replace("1.0", "2.0")) });
    expect(addedDependencies(r)).toEqual([]);
  });

  it("reads Gradle (Groovy and Kotlin DSL) and skips comments", () => {
    const before = `dependencies {\n  implementation 'org.slf4j:slf4j-api:2.0.9'\n}\n`;
    const after = `dependencies {\n  implementation 'org.slf4j:slf4j-api:2.0.13'\n  // implementation 'x:commented:1'\n  testImplementation("org.junit.jupiter:junit-jupiter:5.10.0")\n  api(platform("com.fasterxml.jackson:jackson-bom:2.17.0"))\n}\n`;
    const r = repo({ "app/build.gradle.kts": before }, { "app/build.gradle.kts": after });
    expect(addedDependencies(r)[0]!.added.sort()).toEqual(["com.fasterxml.jackson:jackson-bom", "org.junit.jupiter:junit-jupiter"]);
  });

  it("reads Pipfile packages and dev-packages", () => {
    const r = repo({ Pipfile: "[packages]\nrequests = \"*\"\n" }, { Pipfile: "[packages]\nrequests = \"*\"\nFlask_Login = \"*\"\n\n[dev-packages]\npytest = \"*\"\n\n[requires]\npython_version = \"3.12\"\n" });
    expect(addedDependencies(r)[0]!.added.sort()).toEqual(["flask-login", "pytest"]);
  });
});

describe("public-api for Java", () => {
  const before = `package a;
/** Docs mention public void ghost() */
public final class Money {
  public static final Money ZERO = new Money(0);
  private long cents;
  public Money(long cents) { this.cents = cents; }
  public Money plus(Money o) { return new Money(cents + o.cents); }
  public <T extends Number> List<T> split(int n) { return null; }
  void internal() {}
}`;

  it("lists public types, constructors, methods and fields, not comments or package-private members", () => {
    expect([...exportedSymbols("src/main/java/a/Money.java", before)].sort()).toEqual(["Money", "Money.Money()", "Money.ZERO", "Money.plus()", "Money.split()"]);
  });

  it("flags a removed public method, but not a removed private one or a test file", () => {
    const after = before.replace(/  public Money plus[^\n]*\n/, "").replace(/  void internal\(\) \{\}\n/, "");
    const r = repo({ "src/main/java/a/Money.java": before, "src/test/java/a/MoneyTest.java": "public class MoneyTest { public void t() {} }" },
      { "src/main/java/a/Money.java": after, "src/test/java/a/MoneyTest.java": "public class MoneyTest {}" });
    expect(removedExports(r)).toEqual([{ file: "src/main/java/a/Money.java", removed: ["Money.plus()"], changed: [] }]);
  });
});

describe("no-loosening for JUnit", () => {
  it("counts lost assertions and new @Disabled in Java tests", () => {
    const b = "class T {\n @Test void a() { assertEquals(1, f()); assertThat(g()).isTrue(); }\n}";
    const a = "class T {\n @Disabled @Test void a() { assertEquals(1, f()); }\n}";
    const f = looseningFindings(repo({ "src/test/java/a/FooTest.java": b }, { "src/test/java/a/FooTest.java": a }));
    expect(f.map((x) => x.what).join(" | ")).toMatch(/removes 1 test assertion.*\| adds 1 skipped/);
  });
});
