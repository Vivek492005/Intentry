import * as vscode from "vscode";
import { execFile } from "node:child_process";
import { groupItems, describe, summarize, resolveCli, shortId, problemsByFile, statusText, type Item, type Group, type CheckResult } from "./model";

type Node = { kind: "group"; group: Group } | { kind: "item"; item: Item };
interface CliResult { code: number; stdout: string; stderr: string }

const out = vscode.window.createOutputChannel("Intentry");
const problems = vscode.languages.createDiagnosticCollection("intentry");
const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);

/** Put violations in the Problems panel (on the first line of each file: checks know files, not lines) and update the status bar. */
function showResults(results: CheckResult[]): void {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri;
  problems.clear();
  if (root) {
    for (const [file, list] of problemsByFile(results)) {
      problems.set(vscode.Uri.joinPath(root, ...file.split("/")), list.map((p) => {
        const d = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 0), p.message, p.severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
        d.source = "intentry";
        return d;
      }));
    }
  }
  status.text = statusText(results);
  status.tooltip = summarize(results).message + "\nClick to verify again.";
  status.show();
}

function workspace(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

/** Run the CLI without a shell: arguments go as an array, so typed text is never interpreted by a shell. */
function cli(args: string[]): Promise<CliResult> {
  const cfg = vscode.workspace.getConfiguration("intentry");
  const cwd = workspace();
  if (!cwd) return Promise.reject(new Error("Intentry: open a folder first."));
  const script = resolveCli(cfg.get<string>("cliScript", ""), cwd);
  if (!script) return Promise.reject(new Error("Intentry CLI not found. Install it in this workspace (npm i -D intentry) or set intentry.cliScript."));
  return new Promise((resolve) => {
    execFile(cfg.get<string>("nodePath", "node"), [script, ...args], { cwd, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      const exit = (err as { code?: unknown } | null)?.code;
      const code = !err ? 0 : typeof exit === "number" ? exit : -1;
      resolve({ code, stdout, stderr: stderr || (err && typeof exit !== "number" ? err.message : "") });
    });
  });
}

const firstLine = (s: string) => s.trim().split("\n")[0] ?? "";

class RulesProvider implements vscode.TreeDataProvider<Node> {
  private emitter = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private groups: Group[] = [];
  private error: string | undefined;

  async refresh(): Promise<void> {
    try {
      const r = await cli(["list", "--all", "--json"]);
      if (r.code !== 0) throw new Error(firstLine(r.stderr) || `exit ${r.code}`);
      this.groups = groupItems(JSON.parse(r.stdout) as Item[]);
      this.error = undefined;
    } catch (e) {
      this.groups = [];
      this.error = (e as Error).message;
    }
    this.emitter.fire(undefined);
  }

  getTreeItem(n: Node): vscode.TreeItem {
    if (n.kind === "group") {
      const t = new vscode.TreeItem(`${n.group.label} (${n.group.items.length})`, vscode.TreeItemCollapsibleState.Expanded);
      t.contextValue = "group";
      return t;
    }
    const i = n.item;
    const t = new vscode.TreeItem(i.text, vscode.TreeItemCollapsibleState.None);
    if (!i.id) { t.iconPath = new vscode.ThemeIcon("error"); return t; } // error row
    t.description = describe(i);
    t.tooltip = new vscode.MarkdownString(`**${i.type}** \`${shortId(i.id)}\`\n\n${i.text}`);
    t.contextValue = i.status === "pending" ? "item.pending" : "item.active";
    const icon = i.status === "pending" ? "inbox"
      : i.verify?.lastResult === "violation" ? "warning"
      : i.type === "constraint" ? "shield" : i.type === "decision" ? "milestone" : "book";
    t.iconPath = new vscode.ThemeIcon(icon);
    return t;
  }

  getChildren(n?: Node): Node[] {
    if (!n) {
      if (this.error) return [{ kind: "item", item: { id: "", type: "error", text: this.error } }];
      return this.groups.map((group) => ({ kind: "group", group }));
    }
    return n.kind === "group" ? n.group.items.map((item) => ({ kind: "item", item })) : [];
  }
}

export function activate(ctx: vscode.ExtensionContext): void {
  const rules = new RulesProvider();
  ctx.subscriptions.push(out, vscode.window.registerTreeDataProvider("intentry.rules", rules));

  const run = async (args: string[]): Promise<CliResult | undefined> => {
    try {
      const r = await cli(args);
      out.appendLine(`$ intentry ${args.join(" ")}\n${r.stdout}${r.stderr}`);
      if (r.code !== 0) void vscode.window.showErrorMessage(`Intentry: ${firstLine(r.stderr || r.stdout)}`);
      return r;
    } catch (e) {
      void vscode.window.showErrorMessage((e as Error).message);
      return undefined;
    } finally {
      await rules.refresh();
    }
  };

  const itemCommand = (name: "retire" | "accept" | "reject") =>
    vscode.commands.registerCommand(`intentry.${name}`, async (n?: Node) => {
      if (n?.kind === "item" && n.item.id) await run([name, n.item.id]);
    });

  ctx.subscriptions.push(
    vscode.commands.registerCommand("intentry.refresh", () => rules.refresh()),
    itemCommand("retire"), itemCommand("accept"), itemCommand("reject"),

    vscode.commands.registerCommand("intentry.remember", async () => {
      const type = await vscode.window.showQuickPick(["constraint", "decision", "doc"], { placeHolder: "What kind of rule?" });
      if (!type) return;
      const text = await vscode.window.showInputBox({ prompt: `New ${type}`, placeHolder: type === "constraint" ? "e.g. Do not add new dependencies" : "" });
      if (!text?.trim()) return;
      // "--" so text starting with a dash is not read as a flag.
      const r = await run(["remember", "--type", type, "--", text.trim()]);
      if (r?.code === 0) {
        const warning = r.stdout.split("\n").find((l) => l.startsWith("warning:"));
        if (warning) void vscode.window.showWarningMessage(`Intentry ${warning}`);
        else void vscode.window.showInformationMessage(`Intentry: ${firstLine(r.stdout)}`);
      }
    }),

    vscode.commands.registerCommand("intentry.verify", async () => {
      const mode = await vscode.window.showQuickPick(
        [{ label: "Working tree", args: [] as string[] }, { label: "Staged changes", args: ["--staged"] }],
        { placeHolder: "Verify which changes?" },
      );
      if (!mode) return;
      // Command checks run shell commands a human approved; keep them out of a one-click UI action.
      let r: CliResult;
      try { r = await cli(["verify", "--json", "--no-commands", ...mode.args]); }
      catch (e) { void vscode.window.showErrorMessage((e as Error).message); return; }
      let results: CheckResult[];
      try { results = JSON.parse(r.stdout) as CheckResult[]; }
      catch { void vscode.window.showErrorMessage(`Intentry: ${firstLine(r.stderr || r.stdout)}`); return; }
      showResults(results);
      out.appendLine(`$ intentry verify ${mode.args.join(" ")}`);
      for (const x of results) out.appendLine(`${x.status.toUpperCase().padEnd(9)} [${x.kind}] ${x.text}${x.details.map((d) => `\n          ${d}`).join("")}`);
      const s = summarize(results);
      const show = s.level === "error" ? vscode.window.showErrorMessage : s.level === "warning" ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
      void show(s.message, "Show details").then((choice) => { if (choice) out.show(); });
      await rules.refresh();
    }),
  );

  // Hook, MCP server and CLI all write the ledger; refresh when any of them does.
  const watcher = vscode.workspace.createFileSystemWatcher("**/.intentry/store.ledger.jsonl");
  ctx.subscriptions.push(watcher, watcher.onDidChange(() => rules.refresh()), watcher.onDidCreate(() => rules.refresh()));
  status.command = "intentry.verify";
  status.text = statusText([]);
  status.tooltip = "Intentry: verify changes against your recorded rules";
  status.show();
  ctx.subscriptions.push(problems, status);
  void rules.refresh();
}

export function deactivate(): void {}
