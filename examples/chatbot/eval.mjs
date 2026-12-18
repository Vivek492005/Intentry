// Compare three ways of giving a chatbot its rules, with blind scoring.
//
//   node eval.mjs run prompts.json [--repeats 3] [--out chat-eval] [--fake | --yes] [--model ID] [--system "..."]
//       Without --fake or --yes it only prints the plan: a real run calls Claude and is billed.
//   Then open <out>/answers.csv and fill in `followed` and `overapplied` with y or n.
//   node eval.mjs report [--out chat-eval]
//
// Arms: none (no rules), all (every stored rule), intentry (the rules Intentry picks for the message).
// All three send their rules in the same place and format, so the only difference is which rules are sent.
// Give answers.csv to whoever scores it; keep key.jsonl (which arm wrote each answer) from them until they finish.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { randomUUID, randomInt } from "node:crypto";
import { parseArgs } from "node:util";
import { createChat, claudeModel, fakeModel, intentryRules, allRules, noRules, countRules, storePath } from "./intentry-chat.mjs";

const ARMS = { none: noRules, all: allRules, intentry: intentryRules };
const COLUMNS = ["id", "prompt", "rule_tested", "reply", "followed", "overapplied", "notes"];

const { values: v, positionals: [cmd, file] } = parseArgs({
  allowPositionals: true,
  options: {
    repeats: { type: "string", default: "3" }, out: { type: "string", default: "chat-eval" },
    fake: { type: "boolean" }, yes: { type: "boolean" }, force: { type: "boolean" },
    model: { type: "string", default: "claude-opus-5-5" }, system: { type: "string" },
  },
});

function usage() {
  console.error("usage: node eval.mjs run <prompts.json> [--repeats 3] [--out chat-eval] [--fake | --yes]\n       node eval.mjs report [--out chat-eval]");
  process.exit(2);
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// A cell that starts with = + - @ can run as a formula when a spreadsheet opens the file: prefix it with '.
const cell = (x) => { const s = String(x ?? ""); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
const toCsv = (rows) => "﻿" + [COLUMNS.join(","), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";

function parseCsv(text) {
  const rows = []; let row = [], field = "", quoted = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\r" || c === "\n") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim() !== ""));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ""])));
}

async function run() {
  if (!file) usage();
  const prompts = JSON.parse(readFileSync(file, "utf8"));
  const seen = new Set();
  for (const p of prompts) {
    if (!p.id || !p.prompt || seen.has(p.id)) throw new Error(`each prompt needs a unique id and a prompt: ${JSON.stringify(p)}`);
    seen.add(p.id);
  }
  const repeats = Number(v.repeats);
  if (!Number.isInteger(repeats) || repeats < 1) throw new Error("--repeats must be a whole number of 1 or more");
  const jobs = shuffle(prompts.flatMap((p) => Object.keys(ARMS).flatMap((arm) => Array.from({ length: repeats }, (_, r) => ({ p, arm, repeat: r + 1 })))));
  const stored = countRules(allRules());
  console.log(`${prompts.length} prompts x ${Object.keys(ARMS).length} arms x ${repeats} repeats = ${jobs.length} model calls.`);
  console.log(`${stored} rule(s) in ${storePath()}${stored ? "" : ": add rules first, or every arm is the same"}.`);
  if (!v.fake && !v.yes) {
    console.log(`Nothing sent. This calls ${v.model} ${jobs.length} times and is billed: add --yes to run it, or --fake to test offline.`);
    return;
  }
  if (existsSync(join(v.out, "key.jsonl")) && !v.force) {
    throw new Error(`${v.out}/key.jsonl exists: this would overwrite an earlier run and its scores. Use another --out, or --force.`);
  }
  mkdirSync(v.out, { recursive: true });
  process.env.INTENTRY_AGENT ??= "chat-eval";
  const callModel = v.fake ? fakeModel() : claudeModel({ model: v.model });
  const system = v.system ?? process.env.BOT_PROMPT ?? "You are a friendly, helpful assistant.";

  const answers = [], key = [];
  for (const [n, { p, arm, repeat }] of jobs.entries()) {
    const id = randomUUID().slice(0, 8);
    // a new chat for every call: each prompt is the first message of its conversation
    const chat = createChat({ callModel, systemPrompt: system, rules: ARMS[arm] });
    let reply, info;
    try {
      const r = await chat.send(`eval-${id}`, p.prompt);
      reply = r.stopReason === "refusal" ? "(the model declined)" : r.text;
      info = { rules: countRules(r.rules), inputTokens: r.inputTokens, outputTokens: r.outputTokens, rulesMs: r.rulesMs, modelMs: r.modelMs, stopReason: r.stopReason };
    } catch (e) {
      reply = `(error: ${e.message})`;
      info = { error: e.message };
    }
    answers.push({ id, prompt: p.prompt, rule_tested: p.tests ?? "", reply });
    key.push({ id, arm, promptId: p.id, repeat, ...info });
    if (process.stdout.isTTY) process.stdout.write(`\r${n + 1}/${jobs.length}`);
    else if ((n + 1) % 25 === 0 || n + 1 === jobs.length) console.log(`${n + 1}/${jobs.length}`);
  }
  writeFileSync(join(v.out, "answers.csv"), toCsv(answers));
  writeFileSync(join(v.out, "key.jsonl"), key.map((k) => JSON.stringify(k)).join("\n") + "\n");
  writeFileSync(join(v.out, "run.json"), JSON.stringify({
    at: new Date().toISOString(), model: v.fake ? "fake" : v.model, system, repeats, prompts: file, store: storePath(), rulesInStore: stored,
  }, null, 2) + "\n");
  const errors = key.filter((k) => k.error).length;
  console.log(`\nWrote ${v.out}/answers.csv (score this, blind) and ${v.out}/key.jsonl (keep it from the scorer).${errors ? ` ${errors} call(s) failed: see the replies that start with (error.` : ""}`);
}

const yn = (s) => {
  const t = String(s ?? "").trim().replace(/^'/, "").toLowerCase();
  return ["y", "yes", "1"].includes(t) ? 1 : ["n", "no", "0"].includes(t) ? 0 : undefined;
};

/** Wilson 95% interval for k out of n, as "k/n  p% [lo-hi%]". */
function rate(k, n) {
  if (!n) return "-";
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return `${k}/${n}  ${Math.round(p * 100)}% [${Math.round(Math.max(0, mid - half) * 100)}-${Math.round(Math.min(1, mid + half) * 100)}%]`;
}
const mean = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : "-");

function report() {
  const answers = parseCsv(readFileSync(join(v.out, "answers.csv"), "utf8"));
  const key = new Map(readFileSync(join(v.out, "key.jsonl"), "utf8").trim().split(/\r?\n/).map((l) => JSON.parse(l)).map((k) => [k.id, k]));
  const rows = answers.map((a) => ({ ...a, k: key.get(a.id.replace(/^'/, "")) })).filter((r) => r.k);
  if (rows.length < answers.length) console.log(`warning: ${answers.length - rows.length} row(s) in answers.csv have no match in key.jsonl and are left out.`);

  console.log("arm       follows the rule it tests   applies a rule where none fits   rules sent  input tokens  model ms  unscored");
  for (const arm of Object.keys(ARMS)) {
    const mine = rows.filter((r) => r.k.arm === arm);
    const tests = mine.filter((r) => r.rule_tested.trim()).map((r) => yn(r.followed));
    const normal = mine.filter((r) => !r.rule_tested.trim()).map((r) => yn(r.overapplied));
    const scored = (xs) => xs.filter((x) => x !== undefined);
    const unscored = tests.length + normal.length - scored(tests).length - scored(normal).length;
    const ok = mine.filter((r) => !r.k.error);
    console.log([
      arm.padEnd(9),
      rate(scored(tests).filter((x) => x === 1).length, scored(tests).length).padEnd(28),
      rate(scored(normal).filter((x) => x === 1).length, scored(normal).length).padEnd(33),
      String(mean(ok.map((r) => r.k.rules))).padEnd(11),
      String(mean(ok.map((r) => r.k.inputTokens))).padEnd(13),
      String(mean(ok.map((r) => r.k.modelMs))).padEnd(9),
      String(unscored),
    ].join(" "));
  }

  const ids = [...new Set(rows.filter((r) => r.rule_tested.trim()).map((r) => r.k.promptId))].sort();
  if (ids.length) {
    console.log("\nfollowed, per prompt (y out of scored):");
    console.log("prompt  " + Object.keys(ARMS).map((a) => a.padEnd(10)).join(""));
    for (const id of ids) {
      const cells = Object.keys(ARMS).map((arm) => {
        const xs = rows.filter((r) => r.k.promptId === id && r.k.arm === arm).map((r) => yn(r.followed)).filter((x) => x !== undefined);
        return (xs.length ? `${xs.filter((x) => x === 1).length}/${xs.length}` : "-").padEnd(10);
      });
      console.log(id.padEnd(8) + cells.join(""));
    }
  }
  const failed = rows.filter((r) => r.k.error).length, declined = rows.filter((r) => r.k.stopReason === "refusal").length;
  if (failed || declined) console.log(`\n${failed} call(s) failed and ${declined} were declined; they are in the counts above only if you scored them.`);
  console.log("\nRanges are 95% Wilson intervals that treat every answer as independent. Repeats of one prompt are not,");
  console.log("so the real uncertainty is wider. Ranges that overlap a lot are not evidence either way: add prompts, not just repeats.");
}

try {
  if (cmd === "run") await run();
  else if (cmd === "report") report();
  else usage();
} catch (e) {
  console.error(`error: ${e.message}`);
  process.exit(1);
}
