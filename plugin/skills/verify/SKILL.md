---
name: verify
description: Run Intentry's checks on the current changes and explain any rule they break.
disable-model-invocation: true
allowed-tools: Bash(npx intentry verify:*), Bash(intentry verify:*)
---

Run Intentry's deterministic checks on the working tree and report the result.

1. Run `npx --no-install intentry verify --no-record` from the project root. If that fails because Intentry is not installed in the project, run `npx -y intentry@0.8.0 verify --no-record` instead.
2. If every check passes, say so in one line.
3. If a check fails, list each failed rule with its id and the files it names, then explain what in the diff broke it. Do not weaken, skip or remove a check, a test or a waiver to make it pass. Waivers are for a human to grant.
