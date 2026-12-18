// Chat in the terminal with Intentry choosing the rules for each message.
//   node demo.mjs --fake          offline: no network, no cost
//   node demo.mjs                 Claude (billed per message)
//   add --show-rules to print the rules sent with each message; an empty line quits.
import readline from "node:readline/promises";
import { createChat, claudeModel, fakeModel, countRules } from "./intentry-chat.mjs";

const fake = process.argv.includes("--fake");
const show = process.argv.includes("--show-rules");
process.env.INTENTRY_AGENT ??= "chat-demo"; // the name Intentry's logs record for these calls

const chat = createChat({
  callModel: fake ? fakeModel() : claudeModel(),
  systemPrompt: process.env.BOT_PROMPT ?? "You are a friendly, helpful assistant.",
});

// Read lines with the async iterator: it queues lines that arrive while a reply is pending
// (rl.question would drop them when input is piped in).
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "you> " });
console.log(`Chat with ${fake ? "a fake model (offline)" : "Claude"}. Send an empty line to quit.`);
rl.prompt();
for await (const line of rl) {
  const text = line.trim();
  if (!text) break;
  try {
    const r = await chat.send("demo-user", text);
    if (show) console.log(r.rules ? `\n${r.rules}\n` : "\n(no rules matched)\n");
    console.log(r.stopReason === "refusal" ? "bot> (the model declined this message)" : `bot> ${r.text}`);
    console.log(`     ${countRules(r.rules)} rule(s), rules ${r.rulesMs} ms, model ${r.modelMs} ms`);
  } catch (e) {
    console.error(`error: ${e.message}`);
  }
  rl.prompt();
}
rl.close();
