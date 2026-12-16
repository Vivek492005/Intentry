# Intentry plugin for Claude Code

Installs Intentry into Claude Code in one step:

- **Hook** (`UserPromptSubmit`): adds the project's relevant rules to each prompt.
- **MCP server**: `intentry_remember`, `intentry_list`, `intentry_verify` and the other Intentry tools.
- **`/intentry:verify`**: a skill you run yourself; the model does not start it on its own. It skips command checks (`--no-commands`); those still run in the pre-commit hook and in CI.

```bash
claude plugin marketplace add Vivek492005/Intentry
claude plugin install intentry@intentry
```

## When the hook runs

The plugin is installed for your user, so its hook sees every project. It stays silent unless the project has opted in:

- the project has a `.intentry/` folder (for example after `intentry remember`, or after the `intentry_remember` tool saved a rule), or an `intentry.checks.json`;
- the project folder is not your home folder;
- the project does not already run Intentry's hook from `.claude/settings.json` (written by `intentry init --claude`). If it does, the plugin's hook steps aside, so rules are added once.

The hook never blocks a prompt: whatever happens, it exits 0.

## How it runs

`scripts/run.mjs` starts `intentry` from the copy Claude Code installed into the plugin folder (`package.json` + `npm-shrinkwrap.json`, pinned to one npm release). It uses only that copy, and only at the pinned version. It never installs anything itself: an install takes longer than the hook timeout, and an install cut off halfway leaves npm's cache broken. If the copy is missing, the hook does nothing (with one note on stderr), and the MCP server and skill fail with a message. To fix it, run `claude plugin update intentry@intentry`, or reinstall the copy by hand:

```bash
node "<plugin folder>/scripts/run.mjs" repair
```

Everything runs in the project folder (`CLAUDE_PROJECT_DIR`) with the store pinned to `<project>/.intentry/store.json`, so the hook, the MCP server and the skill share one store even after the session moves into a subfolder.

## Releasing

- `package.json` and `npm-shrinkwrap.json` pin one published `intentry` version. `plugin.json`'s `version` is `<pin>-plugin.<n>`.
- Bump `<n>` on every change to the plugin, and reset it to `1` with a new pin. Claude Code only updates installed copies when this string changes.
- Third-party marketplaces do not auto-update by default. Users turn it on under `/plugin` > Marketplaces, or run `claude plugin update intentry@intentry`.
- `npm test` checks that the pins agree and that no plugin file is git-ignored.

## Not for the P0 study

The pre-registered P0 study pins Intentry 0.2.0 and sets it up with `init`. Do not install this plugin in a study environment.
