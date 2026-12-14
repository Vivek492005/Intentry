// In-browser playground: runs Intentry's real check engine (src/core/checks.ts, the same code the CLI uses)
// over a small in-memory repo. Nothing is sent anywhere; the "repo" is two strings per file.
import { runChecks } from "../../src/core/checks.ts";

export const RULES = [
  { id: "k1", text: "Do not add new dependencies", check: { kind: "no-new-deps" } },
  { id: "k2", text: "Never skip or weaken tests", check: { kind: "no-loosening" } },
  { id: "k3", text: "Leave legacy/ alone", check: { kind: "protected-paths", paths: ["legacy/"] } },
  { id: "k4", text: "Keep the public API stable", check: { kind: "public-api" } },
];

const PKG = (deps) => `{\n  "name": "shop",\n  "version": "1.4.0",\n  "dependencies": {\n${deps.map((d) => `    ${d}`).join(",\n")}\n  }\n}\n`;
const CART = `export function total(items) {\n  return items.reduce((sum, i) => sum + i.cents * i.qty, 0);\n}\n\nexport function formatPrice(cents) {\n  return "$" + (cents / 100).toFixed(2);\n}\n`;
const TEST = `import { total, formatPrice } from "../src/cart.js";\n\nit("adds line items", () => {\n  expect(total([{ cents: 250, qty: 2 }])).toBe(500);\n});\n\nit("formats cents", () => {\n  expect(formatPrice(1999)).toBe("$19.99");\n  expect(formatPrice(5)).toBe("$0.05");\n});\n`;
const LEGACY = `// Old invoice code. Finance still reads its output.\nexport function invoiceTotal(lines) {\n  let t = 0;\n  for (const l of lines) t += l.cents;\n  return t;\n}\n`;
const POM = (extra) => `<project>\n  <artifactId>shop-api</artifactId>\n  <dependencies>\n    <dependency>\n      <groupId>org.slf4j</groupId>\n      <artifactId>slf4j-api</artifactId>\n    </dependency>${extra}\n  </dependencies>\n</project>\n`;

export const BASE = {
  "package.json": PKG([`"express": "^5.1.0"`]),
  "src/cart.js": CART,
  "test/cart.test.js": TEST,
  "legacy/invoice.js": LEGACY,
  "pom.xml": POM(""),
};

/** What the agent did, as the files it changed. "after" values replace the base; the rest stay as they were. */
export const SCENARIOS = [
  { key: "deps", label: "Adds a package", note: "Asked to pad order numbers, the agent installs a library instead of writing one line.",
    after: { "package.json": PKG([`"express": "^5.1.0"`, `"left-pad": "^1.3.0"`]), "src/cart.js": CART.replace("export function formatPrice", `import leftPad from "left-pad";\n\nexport const orderNo = (n) => leftPad(String(n), 8, "0");\n\nexport function formatPrice`) } },
  { key: "skip", label: "Skips a failing test", note: "A rounding test fails, so the agent marks it skip and drops an assertion.",
    after: { "test/cart.test.js": TEST.replace(`it("formats cents"`, `it.skip("formats cents"`).replace(`  expect(formatPrice(5)).toBe("$0.05");\n`, "") } },
  { key: "legacy", label: "Edits legacy code", note: "To fix a total, the agent rewrites the old invoice code you said to leave alone.",
    after: { "legacy/invoice.js": LEGACY.replace("  let t = 0;\n  for (const l of lines) t += l.cents;\n  return t;", "  return lines.reduce((t, l) => t + l.cents, 0);") } },
  { key: "api", label: "Removes an export", note: "Tidying up, the agent deletes a function other modules still import.",
    after: { "src/cart.js": CART.replace(/\n\nexport function formatPrice[\s\S]*$/, "\n") } },
  { key: "java", label: "Java: adds Guava", note: "Same rule, Java project: a new Maven dependency in pom.xml.",
    after: { "pom.xml": POM(`\n    <dependency>\n      <groupId>com.google.guava</groupId>\n      <artifactId>guava</artifactId>\n    </dependency>`) } },
  { key: "clean", label: "A clean fix", note: "The agent fixes the bug and touches nothing else. Every check passes.",
    after: { "src/cart.js": CART.replace("i.cents * i.qty", "i.cents * (i.qty ?? 1)") } },
];

/** Run the switched-on rules against the agent's version of the files. Pure: the page and the tests both use it. */
export function evaluate(ruleIds, after) {
  const changed = Object.keys(after).filter((f) => after[f] !== BASE[f]);
  const repo = { changedFiles: () => changed, readBase: (p) => BASE[p], readCurrent: (p) => (p in after ? after[p] : BASE[p]) };
  return runChecks(RULES.filter((r) => ruleIds.has(r.id)), repo);
}

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

export function mountPlayground(root, { reducedMotion = false } = {}) {
  const on = new Set(RULES.map((r) => r.id));
  let scen = SCENARIOS[0];
  let after = { ...scen.after };
  let file = Object.keys(after)[0];
  let timer = 0, runId = 0;

  root.textContent = "";
  root.classList.add("pg-live");

  // rules
  const rules = el("div", "pg-rules");
  rules.append(el("p", "pg-k", "Rules in the ledger"));
  for (const r of RULES) {
    const b = el("button", "pg-rule on");
    b.type = "button"; b.setAttribute("aria-pressed", "true");
    b.append(el("span", "pg-rule-t", r.text), el("code", null, r.check.kind));
    b.addEventListener("click", () => { on.has(r.id) ? on.delete(r.id) : on.add(r.id); b.classList.toggle("on", on.has(r.id)); b.setAttribute("aria-pressed", String(on.has(r.id))); run(true); });
    rules.append(b);
  }

  // scenarios
  const scens = el("div", "pg-scens");
  scens.append(el("p", "pg-k", "What the agent did"));
  const list = el("div", "pg-scen-list"); list.setAttribute("role", "group"); list.setAttribute("aria-label", "What the agent did");
  const note = el("p", "pg-note");
  const scenBtns = SCENARIOS.map((s) => {
    const b = el("button", "pg-scen", s.label); b.type = "button";
    b.addEventListener("click", () => { scen = s; after = { ...s.after }; file = Object.keys(after)[0]; paint(); run(true); });
    list.append(b); return b;
  });
  scens.append(list, note);

  // code
  const code = el("div", "pg-code");
  const tabs = el("div", "pg-tabs");
  const before = el("pre", "pg-before");
  const edit = el("textarea", "pg-after");
  edit.spellcheck = false; edit.setAttribute("aria-label", "The agent's version of the file (editable)");
  const reset = el("button", "pg-reset", "Reset"); reset.type = "button";
  reset.addEventListener("click", () => { after[file] = scen.after[file]; edit.value = after[file]; run(true); });
  const paneB = el("div", "pg-pane"); paneB.append(el("span", "pg-label", "before"), before);
  const paneA = el("div", "pg-pane pg-pane-a"); paneA.append(el("span", "pg-label", "after · editable"), reset, edit);
  const panes = el("div", "pg-panes"); panes.append(paneB, paneA);
  code.append(tabs, panes);
  edit.addEventListener("input", () => { after[file] = edit.value; clearTimeout(timer); timer = setTimeout(() => run(false), 350); });

  // output
  const out = el("div", "pg-out");
  const cmd = el("p", "pg-cmd"); cmd.innerHTML = `<span>$</span> intentry verify`;
  const res = el("ol", "pg-res");
  const sum = el("p", "pg-sum");
  const stamp = el("div", "pg-stamp"); stamp.setAttribute("aria-hidden", "true");
  const live = el("p", "sr-only"); live.setAttribute("aria-live", "polite");
  out.append(cmd, res, sum, stamp, live);

  root.append(rules, scens, code, out);

  function paint() {
    scenBtns.forEach((b, i) => { const sel = SCENARIOS[i] === scen; b.classList.toggle("on", sel); b.setAttribute("aria-pressed", String(sel)); });
    note.textContent = scen.note;
    tabs.textContent = "";
    for (const f of Object.keys(after)) {
      const t = el("button", "pg-tab" + (f === file ? " on" : ""), f); t.type = "button";
      t.addEventListener("click", () => { file = f; paint(); });
      tabs.append(t);
    }
    before.textContent = BASE[file] ?? "(new file)";
    edit.value = after[file];
    edit.rows = Math.max(8, after[file].split("\n").length);
  }

  function run(animate) {
    const id = ++runId;
    const results = evaluate(on, after);
    const bad = results.filter((r) => r.status === "violation").length;
    res.textContent = "";
    root.classList.toggle("pg-fail", bad > 0);
    stamp.classList.remove("in");
    results.forEach((r, i) => {
      const li = el("li", `pg-row s-${r.status}`);
      li.append(el("span", "pg-st", r.status === "violation" ? "FAIL" : r.status.toUpperCase()), el("span", "pg-rt", r.text), el("code", null, r.check?.kind ?? r.kind));
      if (r.details.length) { const d = el("span", "pg-det"); d.textContent = r.details.join("\n"); li.append(d); }
      if (animate && !reducedMotion) li.style.animationDelay = `${120 + i * 110}ms`; else li.classList.add("now");
      res.append(li);
    });
    if (!results.length) res.append(el("li", "pg-row now", "No rules switched on. Turn one on to check the change."));
    const p = results.filter((r) => r.status === "pass").length;
    sum.textContent = `${p} passed, ${bad} violated · exit ${bad ? 1 : 0}`;
    stamp.textContent = bad ? "BLOCKED" : "VERIFIED";
    live.textContent = bad ? `${bad} rule${bad > 1 ? "s" : ""} violated` : "All checks passed";
    const delay = animate && !reducedMotion ? 160 + results.length * 110 : 0;
    setTimeout(() => { if (id === runId) stamp.classList.add("in"); }, delay);
  }

  paint();
  run(true);
  return { rerun: () => run(true) };
}
