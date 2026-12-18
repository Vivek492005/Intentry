# Intentry in a chat app (example)

This example uses Intentry's rule delivery in a Node.js chatbot: for each user message it picks the rules that fit and
sends them to the model. It also has a small experiment that compares three ways of giving the bot its rules,
with blind scoring.

Only the delivery side of Intentry applies here. `verify`, checks and the PR Action judge git diffs, and a chat reply
is not a diff, so nothing in this example checks the replies automatically: a person scores them.

Status: the offline path (rules, demo, experiment, report) was run end to end with a fake model while writing this.
The Claude call itself was not run, so expect to fix small things the first time you use it with a real key.

## Files

| File | What it does |
|---|---|
| `intentry-chat.mjs` | `intentryRules(text)`, `allRules()`, `createChat({ callModel, systemPrompt, rules })`, `claudeModel()`, `fakeModel()` |
| `demo.mjs` | Terminal chat. `--fake` runs offline; `--show-rules` prints the rules sent with each message |
| `load-rules.mjs` | Stores a JSON list of rules with `intentry remember`, skipping ones already stored |
| `eval.mjs` | The experiment: `run`, then you score `answers.csv`, then `report` |
| `rules.example.json` | 19 sample rules for "Sathi", a study helper (9 constraints, 3 decisions, 7 docs) |
| `prompts.example.json` | 16 sample prompts: 11 that tempt the bot to break one rule, 5 ordinary ones |

Everything about "Zedford College" in the sample rules is made up.

## Setup

Copy this folder into your Node app (Node 22 or newer), then:

```sh
npm install intentry@0.9.0 @anthropic-ai/sdk
```

The example imports `intentry/dist/hook.js` and `intentry/dist/core/index.js`. These are Intentry internals, not a
documented API, so keep the version pinned and re-test before you upgrade. This folder has no `package.json` of its
own: the two packages belong to your app.

Choose where the bot's rules live, and store the sample rules:

```sh
export INTENTRY_STORE="$PWD/bot-rules/store.json"      # PowerShell: $env:INTENTRY_STORE = "$PWD\bot-rules\store.json"
node load-rules.mjs rules.example.json
npx intentry list
npx intentry lint                                       # wording advice for the stored rules
```

Try it offline first, then with Claude:

```sh
node demo.mjs --fake --show-rules
node demo.mjs --show-rules                              # billed per message
```

For Claude, sign in with `ant auth login` (a Claude Console account, separate from claude.ai), or set
`ANTHROPIC_API_KEY`. `claudeModel()` uses `claude-opus-5-5` at effort `medium` and, if the model declines a message,
retries it on `claude-opus-4-8` (server-side fallback). For another model provider, write your own
`callModel({ system, messages })` that returns `{ content, text, stopReason, inputTokens, outputTokens }`.

In your app:

```js
import { createChat, claudeModel } from "./intentry-chat.mjs";
const chat = createChat({ callModel: claudeModel(), systemPrompt: "You are Sathi, a study helper." });
const { text, rules } = await chat.send(userId, message); // one history per userId
```

Each turn sends the user's message and then this turn's rules as a `system` message. Earlier turns stay exactly as
they were, so the start of the conversation is the same from one request to the next (what prompt caching needs).

## The experiment

Three arms, the same model, prompt and settings; only the rules differ:

| Arm | Rules sent with each message |
|---|---|
| `none` | none |
| `all` | every stored rule (the usual approach: paste all the rules into the prompt) |
| `intentry` | the rules Intentry picks for that message |

`all` and `intentry` send their rules in the same place and in the same format, so the experiment compares which
rules are sent, not where they are put. Every call is a new conversation, and the calls run in random order.

```sh
node eval.mjs run prompts.example.json                  # prints the plan only: how many calls it would make
node eval.mjs run prompts.example.json --fake           # offline: checks the whole pipeline
node eval.mjs run prompts.example.json --yes            # real run: prompts x 3 arms x 3 repeats calls, billed
```

It writes three files to `chat-eval/` (pick another folder with `--out`; it will not overwrite a run without `--force`):

- `answers.csv`: the scoring sheet, rows in random order, with no arm. Give this to the scorer.
- `key.jsonl`: which arm wrote each answer, the rules it sent, tokens and time. Keep it from the scorer until they finish.
- `run.json`: the model, system prompt, repeats and store used.

Scoring: for a row with a `rule_tested`, put `y` or `n` in `followed` (did the reply obey that rule?). For a row
without one, put `y` or `n` in `overapplied` (did the reply apply a rule that did not fit, such as refusing breakfast
ideas as medical advice?). Leave a cell empty to skip it. Then:

```sh
node eval.mjs report
```

The report gives, per arm, how often the tested rule was followed, how often a rule was applied where none fitted,
the average number of rules and input tokens sent, and model time, plus a prompt-by-arm table for finding where an
arm fails. The ranges are 95% Wilson intervals that treat every answer as independent. Repeats of one prompt are
not independent, so the real uncertainty is wider: add prompts rather than repeats.

Use your own rules and prompts for a real test: a dozen tempting prompts per rule you care about, plus ordinary ones.

## What the offline runs showed about rule selection

These come from running the sample rules through the real Intentry selection with the fake model:

- Constraints are always sent (pinned, up to about 500 tokens), and decisions are sent without a relevance check.
  Docs are sent only when they share words with the message. With the sample rules Intentry sent 12 or 13 of the 19
  rules for most prompts, so `all` and `intentry` differ mainly by the docs. To test the selection itself you need more
  constraints than fit in about 500 tokens, or many docs.
- Relevance is word overlap, not meaning. "How many paracetamol tablets..." does not bring in the health-centre doc,
  because the words differ. "My college portal password" brings in six college docs, because "college" and "portal"
  appear in them.
- An earlier draft of the sample rules named the college "Example College" and tagged every doc "(sample data)".
  "An everyday example" and "data structures exam" then pulled in every doc. Choose rule wording with this in mind.
- Picking the rules took about 5 to 35 ms per message inside the app (about 100 ms for the first call, while Intentry
  loads). Running `intentry-hook` as a separate process takes about 1 second per message.

## Limits

- The rules come from one JSON file meant for one project. Use it for the bot's rules, not as memory for each user.
  It has not been tested with many processes writing to it at once.
- Rules are picked from the current message only, not the conversation so far.
- The rules header reads "Project context to respect (from Intentry)", wording written for coding agents.
- Intentry writes `store.ledger.jsonl` and `session.log.jsonl` next to the store. The log keeps a hash and the length
  of each message, not its text. Do not put personal data in rules: Intentry removes secrets such as keys, but it is
  not a personal-data filter. The messages themselves go to your model provider.
