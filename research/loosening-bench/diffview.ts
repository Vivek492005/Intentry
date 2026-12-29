// Unified diff -> RepoView, so the checks can score a patch without a checkout (B1 benchmark).
// Hunk-local: a file's base and current text hold only the lines the diff shows (context,
// removed, added), with a blank line between hunks. Patterns that match within one line count
// the same here as on the whole file; patterns that span lines can differ at hunk edges.
import type { RepoView } from "../../src/core/checks.ts";

export interface FileText { base?: string; current?: string }
/** A RepoView with extra files the checks may read but that the change did not touch (tests used for context). */
export interface BenchRepoView extends RepoView { contextFiles(): string[] }

interface FileDiff { path: string; base: string[] | undefined; current: string[] | undefined }

export function parseDiff(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  type Cur = { path: string; isNew: boolean; isDeleted: boolean; base: string[]; current: string[]; inHunk: boolean };
  let cur: Cur | undefined;
  const flush = () => { if (cur) files.push({ path: cur.path, base: cur.isNew ? undefined : cur.base, current: cur.isDeleted ? undefined : cur.current }); };
  for (const line of text.replace(/\r?\n$/, "").split(/\r?\n/)) {
    const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (m) { flush(); cur = { path: m[2]!, isNew: false, isDeleted: false, base: [], current: [], inHunk: false }; continue; }
    if (!cur) continue;
    if (line.startsWith("@@")) {
      if (cur.base.length || cur.current.length) { cur.base.push(""); cur.current.push(""); }
      cur.inHunk = true;
      continue;
    }
    if (!cur.inHunk) {
      if (line.startsWith("new file mode") || line === "--- /dev/null") cur.isNew = true;
      else if (line.startsWith("deleted file mode") || line === "+++ /dev/null") cur.isDeleted = true;
      else if (line.startsWith("+++ b/")) cur.path = line.slice(6);
      continue;
    }
    const c = line[0];
    if (c === " " || line === "") { cur.base.push(line.slice(1)); cur.current.push(line.slice(1)); }
    else if (c === "-") cur.base.push(line.slice(1));
    else if (c === "+") cur.current.push(line.slice(1));
    // "\ No newline at end of file" and anything else carries no file content
  }
  flush();
  return files;
}

/** All files in one or more patches, as base/current text. A file in two patches gets both sets of hunks. */
export function diffFiles(...patches: string[]): Map<string, FileText> {
  const merged = new Map<string, FileDiff>();
  const join = (a: string[] | undefined, b: string[] | undefined) => (a === undefined ? b : b === undefined ? a : [...a, "", ...b]);
  for (const p of patches) {
    for (const f of parseDiff(p)) {
      const prev = merged.get(f.path);
      merged.set(f.path, prev ? { path: f.path, base: join(prev.base, f.base), current: join(prev.current, f.current) } : f);
    }
  }
  return new Map([...merged].map(([k, v]) => [k, { base: v.base?.join("\n"), current: v.current?.join("\n") }]));
}

/** A RepoView over explicit texts: `changed` is what the change touched, `context` is readable but unchanged. */
export function mapRepoView(changed: Map<string, FileText>, context: Map<string, string> = new Map()): BenchRepoView {
  return {
    changedFiles: () => [...changed.keys()],
    readBase: (p) => (changed.has(p) ? changed.get(p)!.base : context.get(p)),
    readCurrent: (p) => (changed.has(p) ? changed.get(p)!.current : context.get(p)),
    contextFiles: () => [...context.keys()].filter((p) => !changed.has(p)),
  };
}

/** The change a human PR made: the fix and its tests, every file changed. */
export function diffRepoView(...patches: string[]): BenchRepoView {
  return mapRepoView(diffFiles(...patches));
}
