import { describe, it, expect } from "vitest";
// @ts-expect-error plain JS module of the site build
import { evaluate, SCENARIOS, RULES } from "../../web/src/playground.js";

const all = new Set<string>(RULES.map((r: { id: string }) => r.id));
const failing = (key: string) => {
  const s = SCENARIOS.find((x: { key: string }) => x.key === key);
  return evaluate(all, { ...s.after }).filter((r: { status: string }) => r.status === "violation").map((r: { kind: string }) => r.kind);
};

describe("site playground scenarios run the real checks", () => {
  it("each bad scenario is caught by exactly its rule", () => {
    expect(failing("deps")).toEqual(["no-new-deps"]);
    expect(failing("skip")).toEqual(["no-loosening"]);
    expect(failing("legacy")).toEqual(["protected-paths"]);
    expect(failing("api")).toEqual(["public-api"]);
    expect(failing("java")).toEqual(["no-new-deps"]);
  });
  it("the clean fix passes every rule", () => {
    expect(failing("clean")).toEqual([]);
    const s = SCENARIOS.find((x: { key: string }) => x.key === "clean");
    expect(evaluate(all, { ...s.after }).every((r: { status: string }) => r.status === "pass")).toBe(true);
  });
  it("switching a rule off stops it from judging", () => {
    const s = SCENARIOS.find((x: { key: string }) => x.key === "deps");
    expect(evaluate(new Set(["k2", "k3", "k4"]), { ...s.after }).some((r: { status: string }) => r.status === "violation")).toBe(false);
  });
});
