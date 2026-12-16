---
name: verify
description: Run Intentry's checks on the current changes and explain any rule they break.
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs" cli verify --no-record --no-commands)
---

Run Intentry's deterministic checks on the working tree with the copy of Intentry this plugin pins, and report the result.

1. Run exactly this command from the project folder:

   `node "${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs" cli verify --no-record --no-commands`

   `--no-commands` skips checks that run shell commands; those still run in the pre-commit hook and in CI. If the command says the pinned copy is not installed, tell the user to run `claude plugin update intentry@intentry` and stop.
2. If every check passes, say so in one line.
3. If a check fails, list each failed rule with its id and the files it names, then explain what in the diff broke it. Do not weaken, skip or remove a check, a test or a waiver to make it pass. Waivers are for a human to grant.
