import { describe, it, expect } from "vitest";
import { lockedPackages, memoryRepo, runCheck } from "../../src/core/index.js";

const deps = (lockfiles: boolean) => ({ id: "k", text: "No new deps", check: { kind: "no-new-deps" as const, ...(lockfiles ? { lockfiles: true } : {}) } });

describe("lockfile parsing (#8)", () => {
  it("reads npm v3, npm v1, pnpm, yarn v1 and berry, poetry and Cargo lockfiles", () => {
    const npm3 = JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/a": {}, "node_modules/@s/b": {}, "node_modules/a/node_modules/c": {} } });
    expect([...lockedPackages("package-lock.json", npm3)].sort()).toEqual(["@s/b", "a", "c"]);
    const npm1 = JSON.stringify({ lockfileVersion: 1, dependencies: { a: { dependencies: { c: {} } } } });
    expect([...lockedPackages("package-lock.json", npm1)].sort()).toEqual(["a", "c"]);
    const pnpm = "lockfileVersion: '9.0'\n\nimporters:\n  .:\n    dependencies:\n      x: 1\n\npackages:\n\n  '@s/b@1.0.0':\n    resolution: {}\n  a@2.1.0:\n    resolution: {}\n  /old@1.0.0:\n    resolution: {}\n";
    expect([...lockedPackages("pnpm-lock.yaml", pnpm)].sort()).toEqual(["@s/b", "a", "old"]);
    const yarn1 = '# yarn lockfile v1\n\n"@s/b@^1.0.0", "@s/b@^1.1.0":\n  version "1.1.0"\n\na@^2.0.0:\n  version "2.0.0"\n';
    expect([...lockedPackages("yarn.lock", yarn1)].sort()).toEqual(["@s/b", "a"]);
    const berry = '__metadata:\n  version: 6\n\n"a@npm:^2.0.0":\n  version: 2.0.0\n';
    expect([...lockedPackages("yarn.lock", berry)]).toEqual(["a"]);
    expect([...lockedPackages("poetry.lock", '[[package]]\nname = "Py_Yaml"\nversion = "6"\n')]).toEqual(["py-yaml"]);
    expect([...lockedPackages("Cargo.lock", '[[package]]\nname = "serde"\nversion = "1"\n')]).toEqual(["serde"]);
  });

  it("flags packages new to a lockfile only when the check opts in, and ignores version bumps", () => {
    const before = JSON.stringify({ packages: { "": {}, "node_modules/a": { version: "1.0.0" } } });
    const bumped = JSON.stringify({ packages: { "": {}, "node_modules/a": { version: "1.1.0" } } });
    const added = JSON.stringify({ packages: { "": {}, "node_modules/a": {}, "node_modules/evil": {} } });
    expect(runCheck(deps(true), memoryRepo({ "package-lock.json": { base: before, current: bumped } })).status).toBe("pass");
    const r = runCheck(deps(true), memoryRepo({ "package-lock.json": { base: before, current: added } }));
    expect(r.status).toBe("violation");
    expect(r.details).toEqual(["package-lock.json: 1 new package(s) in the lockfile: evil"]);
    expect(runCheck(deps(false), memoryRepo({ "package-lock.json": { base: before, current: added } })).status).toBe("pass");
  });

  it("shortens long lists", () => {
    const many = JSON.stringify({ packages: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`node_modules/p${String(i).padStart(2, "0")}`, {}])) });
    const r = runCheck(deps(true), memoryRepo({ "package-lock.json": { base: "{}", current: many } }));
    expect(r.details[0]).toMatch(/20 new package\(s\).*and 8 more$/);
  });
});
