// Syntax-tree views of source files for the deterministic checks (Node only).
// The browser playground keeps the regex versions in src/core; this module plugs
// AST versions in through setCodeView and setApiExtractor, and falls back to the
// regex code whenever a parser cannot load or a file does not parse.
import { createRequire } from "node:module";
import { posix } from "node:path";
import { setCodeView } from "./core/loosening.js";
import { setApiExtractor, type ApiSymbols, type Signature } from "./core/checks.js";

const require = createRequire(import.meta.url);

type TS = typeof import("typescript");
let tsMod: TS | null | undefined;
function ts(): TS | null {
  if (tsMod === undefined) {
    try { tsMod = require("typescript") as TS; } catch { tsMod = null; }
  }
  return tsMod;
}

type Napi = typeof import("@ast-grep/napi");
let grep: { napi: Napi; python: boolean } | null | undefined;
function astGrep(): { napi: Napi; python: boolean } | null {
  if (grep === undefined) {
    try {
      const napi = require("@ast-grep/napi") as Napi;
      let python = false;
      try {
        napi.registerDynamicLanguage({ python: require("@ast-grep/lang-python") });
        napi.parse("python", "x = 1\n"); // the grammar is a native library that npm may not have set up
        python = true;
      } catch { /* JS and TS still work */ }
      grep = { napi, python };
    } catch { grep = null; }
  }
  return grep;
}

function langOf(path: string): string | undefined {
  if (/\.(tsx)$/.test(path)) return "Tsx";
  if (/\.(ts|mts|cts)$/.test(path)) return "TypeScript";
  if (/\.(js|jsx|mjs|cjs)$/.test(path)) return "Tsx"; // the TSX grammar also reads JSX
  if (path.endsWith(".py")) return "python";
  return undefined;
}

/** The text with every comment and the inside of every string replaced by spaces; line breaks are kept. */
export function astCode(path: string, text: string): string | undefined {
  const lang = langOf(path);
  const g = astGrep();
  if (!lang || !g || (lang === "python" && !g.python)) return undefined;
  try {
    const root = g.napi.parse(lang === "python" ? "python" : g.napi.Lang[lang as "Tsx" | "TypeScript"], text).root();
    if (root.find({ rule: { kind: "ERROR" } })) return undefined; // half-parsed: trust the regex view instead
    const kinds = lang === "python" ? ["comment", "string_content"] : ["comment", "string_fragment", "regex_pattern"];
    const nodes = root.findAll({ rule: { any: kinds.map((kind) => ({ kind })) } });
    // ast-grep positions count UTF-16 code units (JS string indexes), not code points: indexing by
    // code point shifted the blanking after any character outside the BMP (emoji, math letters).
    const units = text.split("");
    for (const n of nodes) {
      const { start, end } = n.range();
      for (let i = start.index; i < end.index; i++) if (units[i] !== "\n" && units[i] !== "\r") units[i] = " ";
    }
    return units.join("");
  } catch {
    return undefined;
  }
}

// ---------- public API ----------

const norm = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

function tsSymbols(path: string, text: string, read: (p: string) => string | undefined, seen: Set<string>): ApiSymbols | undefined {
  const t = ts();
  if (!t) return undefined;
  const sf = t.createSourceFile(path, text, t.ScriptTarget.Latest, true, path.endsWith("x") ? t.ScriptKind.TSX : /\.(c|m)?js$/.test(path) ? t.ScriptKind.JS : t.ScriptKind.TS);
  const out: ApiSymbols = new Map();
  const has = (n: import("typescript").Node, k: import("typescript").SyntaxKind) => !!t.canHaveModifiers(n) && !!t.getModifiers(n)?.some((m) => m.kind === k);
  const sigOf = (fn: import("typescript").SignatureDeclarationBase): Signature => ({
    params: fn.parameters.map((p) => ({ optional: !!p.questionToken || !!p.initializer, rest: !!p.dotDotDotToken, type: norm(p.type?.getText(sf)) })),
    ret: norm(fn.type?.getText(sf)),
  });
  const put = (name: string, sig: Signature | null) => {
    // overloads: one name, several signatures; compare names only
    out.set(name, out.has(name) ? null : sig);
  };
  for (const st of sf.statements) {
    const exported = has(st, t.SyntaxKind.ExportKeyword);
    const dflt = has(st, t.SyntaxKind.DefaultKeyword);
    if (t.isFunctionDeclaration(st) && exported) put(dflt ? "default" : st.name?.text ?? "default", sigOf(st));
    else if ((t.isClassDeclaration(st) || t.isInterfaceDeclaration(st) || t.isTypeAliasDeclaration(st) || t.isEnumDeclaration(st) || t.isModuleDeclaration(st)) && exported) {
      put(dflt ? "default" : (st.name && t.isIdentifier(st.name) ? st.name.text : "default"), null);
    } else if (t.isVariableStatement(st) && exported) {
      for (const d of st.declarationList.declarations) {
        if (!t.isIdentifier(d.name)) continue;
        const init = d.initializer;
        put(d.name.text, init && (t.isArrowFunction(init) || t.isFunctionExpression(init)) ? sigOf(init) : null);
      }
    } else if (t.isExportAssignment(st)) put("default", null);
    else if (t.isExportDeclaration(st)) {
      const from = st.moduleSpecifier && t.isStringLiteral(st.moduleSpecifier) ? st.moduleSpecifier.text : undefined;
      if (st.exportClause && t.isNamedExports(st.exportClause)) for (const e of st.exportClause.elements) put(e.name.text, null);
      else if (st.exportClause && t.isNamespaceExport(st.exportClause)) put(st.exportClause.name.text, null);
      else if (from?.startsWith(".")) {
        // export * from "./x": the names of that module, except its default
        const target = resolveModule(path, from, read);
        if (target && !seen.has(target.path) && seen.size < 8) {
          seen.add(target.path);
          const inner = tsSymbols(target.path, target.text, read, seen);
          // names only: a signature change is reported by the file that defines it
          if (inner) for (const k of inner.keys()) if (k !== "default") put(k, null);
        }
      }
    } else if (t.isExpressionStatement(st) && t.isBinaryExpression(st.expression) && st.expression.operatorToken.kind === t.SyntaxKind.EqualsToken) {
      // CommonJS: exports.x = ..., module.exports.x = ...
      const left = st.expression.left;
      if (t.isPropertyAccessExpression(left)) {
        const obj = left.expression.getText(sf);
        if (obj === "exports" || obj === "module.exports") {
          const r = st.expression.right;
          put(left.name.text, t.isArrowFunction(r) || t.isFunctionExpression(r) ? sigOf(r) : null);
        }
      }
    }
  }
  return out;
}

const EXTS = [".ts", ".tsx", ".mts", ".d.ts", ".js", ".jsx", ".mjs"];
function resolveModule(from: string, spec: string, read: (p: string) => string | undefined): { path: string; text: string } | undefined {
  const base = posix.normalize(posix.join(posix.dirname(from), spec));
  const stem = base.replace(/\.(m|c)?js$/, "");
  const tries = [base, ...EXTS.map((e) => stem + e), ...EXTS.map((e) => `${base}/index${e}`)];
  for (const p of tries) {
    const text = read(p);
    if (text !== undefined) return { path: p, text };
  }
  return undefined;
}

function pySymbols(text: string): ApiSymbols | undefined {
  const g = astGrep();
  if (!g?.python) return undefined;
  try {
    const root = g.napi.parse("python", text).root();
    if (root.find({ rule: { kind: "ERROR" } })) return undefined;
    const out: ApiSymbols = new Map();
    let all: string[] | undefined;
    for (const top of root.children()) {
      const def = top.kind() === "decorated_definition" ? top.field("definition") : top;
      if (!def) continue;
      if (def.kind() === "function_definition" || def.kind() === "class_definition") {
        const name = def.field("name")?.text();
        if (!name || name.startsWith("_")) continue;
        out.set(name, def.kind() === "function_definition" ? pySig(def) : null);
      } else if (top.kind() === "expression_statement") {
        const a = top.child(0);
        if (a?.kind() === "assignment" && a.field("left")?.text() === "__all__") {
          all = a.field("right")?.findAll({ rule: { kind: "string_content" } }).map((s) => s.text());
        }
      }
    }
    if (all) return new Map(all.map((n) => [n, out.get(n) ?? null]));
    return out;
  } catch {
    return undefined;
  }
}

type SgNode = ReturnType<ReturnType<Napi["parse"]>["root"]>;
function pySig(def: SgNode): Signature {
  const params = (def.field("parameters")?.children() ?? []).filter((p) => !["(", ")", ","].includes(String(p.kind())));
  return {
    params: params
      .filter((p) => !(String(p.kind()) === "identifier" && (p.text() === "self" || p.text() === "cls")) && String(p.kind()) !== "positional_separator" && String(p.kind()) !== "keyword_separator")
      .map((p) => ({
        optional: String(p.kind()) === "default_parameter" || String(p.kind()) === "typed_default_parameter",
        rest: String(p.kind()) === "list_splat_pattern" || String(p.kind()) === "dictionary_splat_pattern" || (String(p.kind()) === "typed_parameter" && /^\*/.test(p.text())),
        type: norm(p.field("type")?.text()),
      })),
    ret: norm(def.field("return_type")?.text()),
  };
}

/** Exported names and signatures from a syntax tree, or undefined to use the regex reading. */
export function astApi(path: string, text: string, read: (p: string) => string | undefined): ApiSymbols | undefined {
  try {
    if (path.endsWith(".py")) return pySymbols(text);
    if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(path)) return tsSymbols(path, text, read, new Set([path]));
  } catch { /* fall back */ }
  return undefined;
}

let installed = false;
/** Use syntax trees in the checks unless INTENTRY_NO_AST is set. Safe to call more than once. */
export function installAst(env: NodeJS.ProcessEnv = process.env): void {
  if (installed || env.INTENTRY_NO_AST) return;
  installed = true;
  setCodeView(astCode);
  setApiExtractor(astApi);
}
