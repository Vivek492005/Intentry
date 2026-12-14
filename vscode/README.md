# Intentry for VS Code (experimental)

A sidebar panel for the rules Intentry gives your AI coding agents.

- **Rules view**: pending captures, constraints, decisions and docs. Shows attached checks,
  how often verify caught a violation, and which agent wrote a rule. Right-click to retire,
  accept or reject.
- **Remember…** adds a rule (with conflict warnings).
- **Verify changes** checks the working tree or staged changes. Violations show in the Problems panel
  (on the file they are in) and in the status bar; click the status bar item to verify again. Command checks are not run
  from the panel; use `intentry verify` in a terminal for those.
- Refreshes when the hook, the MCP server or the CLI writes the ledger.

The panel runs the Intentry CLI (`node <cli.js> ...`) without a shell. It uses
`node_modules/intentry` in the workspace, or the `intentry.cliScript` setting.

To use the MCP server from VS Code's own agent mode, run `intentry init --vscode`.

Not on the Marketplace yet. To try it: `npm ci && npm run build` in this folder, then press F5
from this folder in VS Code to start an Extension Development Host.
