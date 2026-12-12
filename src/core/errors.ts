import type { ErrorFrame, ParsedError } from "./types.js";

const MAX_FRAMES = 8;

function parsePython(text: string): ParsedError | null {
  if (!/Traceback \(most recent call last\):/.test(text)) return null;
  const frames: ErrorFrame[] = [];
  const re = /File "([^"]+)", line (\d+)(?:, in ([^\n]+))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) frames.push({ file: m[1], line: Number(m[2]), fn: m[3]?.trim() });
  const lines = text.trimEnd().split("\n");
  let last = "";
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]!.trim();
    if (/^[A-Za-z_][\w.]*(Error|Exception|Warning|Exit|Interrupt)\b.*$/.test(l) || /^[A-Za-z_][\w.]*: /.test(l)) { last = l; break; }
  }
  const mm = /^([A-Za-z_][\w.]*)(?::\s*(.*))?$/.exec(last);
  return {
    language: "python",
    errorType: mm?.[1] ?? "Error",
    message: mm?.[2] ?? last,
    frames: frames.slice(-MAX_FRAMES).reverse(),
    raw: text,
  };
}

function parseJava(text: string): ParsedError | null {
  const head = /(?:Exception in thread "[^"]+" )?((?:[a-z_][\w]*\.)+[A-Z]\w*(?:Exception|Error))(?::\s*([^\n]*))?/.exec(text);
  if (!head || !/\n\s*at [\w$.<>]+\(/.test(text)) return null;
  const frames: ErrorFrame[] = [];
  const re = /\n\s*at ([\w$.<>]+)\(([^:)]+)(?::(\d+))?\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && frames.length < MAX_FRAMES) frames.push({ fn: m[1], file: m[2], line: m[3] ? Number(m[3]) : undefined });
  return { language: "java", errorType: head[1]!, message: head[2] ?? "", frames, raw: text };
}

function parseNode(text: string): ParsedError | null {
  if (!/\n\s+at .+\(?.*:\d+:\d+\)?/.test(text)) return null;
  const head = /^\s*(?:Uncaught\s+)?((?:[A-Z]\w*)?(?:Error|Exception)|AssertionError)(?:\s*\[[^\]]*\])?:\s*([^\n]*)/m.exec(text);
  if (!head) return null;
  const frames: ErrorFrame[] = [];
  const re = /\n\s+at (?:(.+?) \()?((?:file:\/\/)?[^\s()]+?):(\d+):(\d+)\)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && frames.length < MAX_FRAMES) frames.push({ fn: m[1], file: m[2], line: Number(m[3]), col: Number(m[4]) });
  return { language: "javascript", errorType: head[1]!, message: head[2] ?? "", frames, raw: text };
}

function parseTypeScript(text: string): ParsedError | null {
  const re = /([^\s()]+\.tsx?)\((\d+),(\d+)\): error (TS\d+): ([^\n]+)/g;
  const frames: ErrorFrame[] = [];
  let first: RegExpExecArray | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && frames.length < MAX_FRAMES) {
    first ??= m;
    frames.push({ file: m[1], line: Number(m[2]), col: Number(m[3]) });
  }
  if (!first) return null;
  return { language: "typescript", errorType: first[4]!, message: first[5]!, frames, raw: text };
}

function parseRust(text: string): ParsedError | null {
  const head = /^error(?:\[(E\d+)\])?: ([^\n]+)/m.exec(text);
  const loc = /-->\s+([^\s:]+):(\d+):(\d+)/.exec(text);
  if (!head || !loc) return null;
  return {
    language: "rust",
    errorType: head[1] ?? "error",
    message: head[2]!,
    frames: [{ file: loc[1], line: Number(loc[2]), col: Number(loc[3]) }],
    raw: text,
  };
}

function parseGo(text: string): ParsedError | null {
  const panic = /^panic: ([^\n]+)/m.exec(text);
  if (panic) {
    const frames: ErrorFrame[] = [];
    const re = /\n\s+([^\s:]+\.go):(\d+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) && frames.length < MAX_FRAMES) frames.push({ file: m[1], line: Number(m[2]) });
    return { language: "go", errorType: "panic", message: panic[1]!, frames, raw: text };
  }
  const cm = /^([^\s:]+\.go):(\d+):(\d+): ([^\n]+)/m.exec(text);
  if (cm) return { language: "go", errorType: "compile", message: cm[4]!, frames: [{ file: cm[1], line: Number(cm[2]), col: Number(cm[3]) }], raw: text };
  return null;
}

function parseC(text: string): ParsedError | null {
  const m = /^([^\s:]+\.(?:c|cc|cpp|cxx|h|hpp)):(\d+):(\d+): (?:fatal )?error: ([^\n]+)/m.exec(text);
  if (!m) return null;
  return { language: "c/c++", errorType: "compile", message: m[4]!, frames: [{ file: m[1], line: Number(m[2]), col: Number(m[3]) }], raw: text };
}

function parseNpm(text: string): ParsedError | null {
  const code = /npm (?:ERR!|error) code (\w+)/.exec(text);
  if (!code) return null;
  const msg = /npm (?:ERR!|error) ([^\n]*(?:peer|resolve|ENOENT|EACCES|ETARGET|ERESOLVE)[^\n]*)/i.exec(text);
  return { language: "npm", errorType: code[1]!, message: msg?.[1]?.trim() ?? "npm failure", frames: [], raw: text };
}

function parsePip(text: string): ParsedError | null {
  const m = /^ERROR: ([^\n]+)/m.exec(text);
  if (!m || !/pip|requirement|No matching distribution|Could not find a version/i.test(text)) return null;
  return { language: "pip", errorType: "ERROR", message: m[1]!, frames: [], raw: text };
}

function parseSql(text: string): ParsedError | null {
  const m = /(ERROR \d{4} \(\w+\)[^\n]*|ORA-\d{5}[^\n]*|SQLSTATE\[\w+\][^\n]*|psql: error[^\n]*|ERROR:\s+(?:relation|column|syntax)[^\n]*)/i.exec(text);
  if (!m) return null;
  return { language: "sql", errorType: m[1]!.split(/[ :(]/)[0]!, message: m[1]!, frames: [], raw: text };
}

const PARSERS = [parsePython, parseTypeScript, parseJava, parseNode, parseRust, parseGo, parseC, parseNpm, parsePip, parseSql];

/** Returns the first parser match. Order matters: most specific first. */
export function parseError(text: string): ParsedError | null {
  if (!text || text.length > 200_000) return null;
  for (const p of PARSERS) {
    try {
      const r = p(text);
      if (r) return r;
    } catch { /* a bad regex run must never crash the pipeline */ }
  }
  return null;
}

/** Cheap detector for "does this text look like an error/stack trace?" */
export function looksLikeError(text: string): boolean {
  return parseError(text) !== null;
}
