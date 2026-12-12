import { describe, it, expect } from "vitest";
import { mergeLabels } from "../../research/p0-study/census.js";
import { toRows } from "../../research/p0-study/analyze.js";

const cons = [
  "constraint_id,source_type,source_ref,text,scope,label_a,label_b,label_final,check_idea,used_in_tasks",
  'K001,public-agents-md,https://x/1,"Do not add deps, ever",repo,,,,,',
  "K002,public-agents-md,https://x/2,Keep it simple,repo,,,,,",
  "K003,public-agents-md,https://x/3,Never touch src/legacy,repo,,,,,",
].join("\n");
const sheet = (rows: string[]) => ["constraint_id,text,label,note", ...rows].join("\n");

describe("census merge", () => {
  it("fills both labels, sets label_final only on agreement, lists disagreements and gaps", () => {
    const r = mergeLabels(cons, sheet(["K001,x,AUTO,", "K002,x,no,", "K003,x,auto,"]), sheet(["K001,x,auto,", "K002,x,semi,"]));
    expect(r.agreed).toBe(1);
    expect(r.disagreements).toEqual(["K002: A=no B=semi"]);
    expect(r.missing).toEqual(["K003"]);
    const rows = toRows(r.csv);
    expect(rows[0]).toMatchObject({ text: "Do not add deps, ever", label_a: "auto", label_b: "auto", label_final: "auto" });
    expect(rows[1]).toMatchObject({ label_a: "no", label_b: "semi", label_final: "" });
    expect(rows[2]).toMatchObject({ label_a: "auto", label_b: "", label_final: "" });
  });

  it("rejects labels outside auto|semi|no", () => {
    expect(() => mergeLabels(cons, sheet(["K001,x,maybe,"]), sheet([]))).toThrow(/auto\|semi\|no/);
  });

  it("never overwrites a label_final decided by discussion", () => {
    const decided = cons.replace("K002,public-agents-md,https://x/2,Keep it simple,repo,,,,,", "K002,public-agents-md,https://x/2,Keep it simple,repo,no,semi,no,,");
    const r = mergeLabels(decided, sheet(["K002,x,no,"]), sheet(["K002,x,semi,"]));
    expect(toRows(r.csv)[1]!.label_final).toBe("no");
  });
});
