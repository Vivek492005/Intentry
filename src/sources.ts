import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { RULES_FILES } from "./core/index.js";

/** Rules files present in a project (for `intentry import`), including .cursor/rules/*.mdc. */
export function findRulesFiles(root: string): string[] {
  const out = RULES_FILES.map((f) => join(root, f)).filter((p) => existsSync(p) && statSync(p).isFile());
  const cursorDir = join(root, ".cursor", "rules");
  if (existsSync(cursorDir)) {
    for (const f of readdirSync(cursorDir)) if (/\.(mdc|md)$/.test(f)) out.push(join(cursorDir, f));
  }
  return out;
}

export function readSource(path: string): string {
  const st = statSync(path);
  if (st.size > 2_000_000) throw new Error(`${path} is larger than 2 MB; refusing to read it`);
  return readFileSync(path, "utf8");
}

export const rel = (root: string, p: string) => relative(root, p).replace(/\\/g, "/") || p;

/** Commit subjects and bodies since a date, for `intentry capture --git`. */
export function gitCommitText(cwd: string, since = "60 days ago", max = 300): { hash: string; text: string }[] {
  const raw = execFileSync("git", ["log", `--since=${since}`, `-n`, String(max), "--format=%h%x1f%s%n%b%x1e"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 32 * 1024 * 1024 });
  return raw.split("\x1e").map((r) => r.trim()).filter(Boolean).map((r) => {
    const [hash, text] = r.split("\x1f");
    return { hash: hash!.trim(), text: (text ?? "").trim() };
  });
}
