# Intentry plugin for Claude Code

Installs Intentry into Claude Code in one step:

- **Hook** (`UserPromptSubmit`): adds the project's relevant rules to each prompt.
- **MCP server**: `intentry_remember`, `intentry_list`, `intentry_verify` and the other Intentry tools.
- **`/intentry:verify`**: a skill you run yourself; the model does not start it on its own.

```bash
claude plugin marketplace add Vivek492005/Intentry
claude plugin install intentry@intentry
```

## How it runs

`scripts/run.mjs` starts `intentry-hook` or `intentry-mcp` from the copy Claude Code installed into the plugin cache (`package.json` + `npm-shrinkwrap.json`, pinned to one npm release). If that copy is missing, it runs the same version through npx. It runs them in the project folder (`CLAUDE_PROJECT_DIR`), so the rules store is the project's `.intentry/`.

## Notes

- Do not also run `intentry init --claude` in the same project, or the rules hook runs twice.
- Third-party marketplaces do not auto-update by default in Claude Code. Turn it on under `/plugin` > Marketplaces, or run `claude plugin update intentry@intentry`.
- The version in `.claude-plugin/plugin.json` and `package.json` must match the npm release it pins. Bump both on each release.
- The pre-registered P0 study pins Intentry 0.2.0 and sets it up with `init`. Do not install this plugin in a study environment.
