// Store a list of rules with `intentry remember`, skipping ones already stored.
//   node load-rules.mjs rules.example.json
// The file is a JSON array of { "type": "constraint" | "decision" | "doc", "text": "..." }.
// Each rule goes through Intentry's own CLI, so it gets the same checks as a rule you type by hand
// (hidden characters are refused; suspicious wording and unclear phrasing are flagged).
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadStore } from "intentry/dist/core/index.js";
import { storePath } from "./intentry-chat.mjs";

const file = process.argv[2];
if (!file) {
  console.error("usage: node load-rules.mjs <rules.json>");
  process.exit(2);
}
const rules = JSON.parse(readFileSync(file, "utf8"));
const cli = fileURLToPath(import.meta.resolve("intentry/dist/cli.js"));
const known = new Set(loadStore(storePath()).items.map((i) => i.text.trim()));

let added = 0, skipped = 0, failed = 0;
for (const { type, text } of rules) {
  if (!["constraint", "decision", "doc"].includes(type) || typeof text !== "string" || !text.trim()) {
    console.error(`skipped (needs type constraint|decision|doc and text): ${JSON.stringify({ type, text })}`);
    failed++;
    continue;
  }
  if (known.has(text.trim())) { skipped++; continue; }
  const r = spawnSync(process.execPath, [cli, "remember", "--type", type, text], { encoding: "utf8" });
  if (r.status === 0) { added++; process.stdout.write(r.stdout); }
  else { failed++; console.error(`not stored: ${text}\n  ${(r.stderr || r.stdout).trim()}`); }
}
console.log(`\n${added} added, ${skipped} already stored, ${failed} not stored. Store: ${storePath()}`);
process.exit(failed ? 1 : 0);
