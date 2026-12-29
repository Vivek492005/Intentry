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

// ---------- whole files (B1 follow-up): apply a patch to a file's full base text ----------

interface Hunk { oldStart: number; oldLines: number; lines: string[] }
/** `oldPath`: where the base text lives (differs from `path` for a renamed file). */
export interface FilePatch { path: string; oldPath: string; isNew: boolean; isDeleted: boolean; hunks: Hunk[] }

/** A unified diff as hunks with their line numbers, per file. */
export function parsePatch(text: string): FilePatch[] {
  const files: FilePatch[] = [];
  let cur: FilePatch | undefined, hunk: Hunk | undefined;
  for (const line of text.replace(/\r?\n$/, "").split(/\r?\n/)) {
    const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (m) { cur = { path: m[2]!, oldPath: m[1]!, isNew: false, isDeleted: false, hunks: [] }; files.push(cur); hunk = undefined; continue; }
    if (!cur) continue;
    const h = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(line);
    if (h) { hunk = { oldStart: Number(h[1]), oldLines: h[2] === undefined ? 1 : Number(h[2]), lines: [] }; cur.hunks.push(hunk); continue; }
    if (!hunk) {
      if (line.startsWith("new file mode") || line === "--- /dev/null") cur.isNew = true;
      else if (line.startsWith("deleted file mode") || line === "+++ /dev/null") cur.isDeleted = true;
      // some SWE-bench patches end these lines with a space
      else if (line.startsWith("+++ b/")) cur.path = line.slice(6).replace(/\s+$/, "");
      else if (line.startsWith("--- a/")) cur.oldPath = line.slice(6).replace(/\s+$/, "");
      else if (line.startsWith("rename from ")) cur.oldPath = line.slice(12);
      continue;
    }
    if (line === "" || " -+".includes(line[0]!)) hunk.lines.push(line === "" ? " " : line);
  }
  return files;
}

/**
 * The file after its patches, from its full base text. Patches made against the same base (a
 * SWE-bench fix and its tests) are applied together. Like `git apply`, a hunk whose lines are
 * found a few lines away from its header's position is applied there (offset, no fuzz: every
 * context and removed line must match). `ok` is false when a hunk is found nowhere, so the
 * caller can leave that instance out instead of guessing.
 */
export function applyFilePatches(base: string | undefined, patches: FilePatch[]): { text: string | undefined; ok: boolean } {
  if (patches.some((p) => p.isDeleted)) return { text: undefined, ok: true };
  const lines = base === undefined ? [] : base.split("\n");
  const endsNl = base === undefined || base.endsWith("\n");
  if (base !== undefined && endsNl) lines.pop();
  const hunks = patches.flatMap((p) => p.hunks).sort((a, b) => a.oldStart - b.oldStart);
  const out: string[] = [];
  let pos = 0, ok = true;
  const same = (i: number, t: string) => i < lines.length && lines[i]!.replace(/\r$/, "") === t.replace(/\r$/, "");
  const old = (h: Hunk) => h.lines.filter((l) => l[0] !== "+").map((l) => l.slice(1));
  const fits = (h: Hunk, at: number) => old(h).every((t, k) => same(at + k, t));
  for (const h of hunks) {
    const want = h.oldLines === 0 ? h.oldStart : h.oldStart - 1;
    let start = -1;
    // nearest position at or after the previous hunk where the hunk's old lines match
    for (let d = 0; d <= lines.length && start < 0; d++) {
      if (want + d >= pos && fits(h, want + d)) start = want + d;
      else if (d && want - d >= pos && fits(h, want - d)) start = want - d;
    }
    if (start < 0) { ok = false; break; }
    while (pos < start && pos < lines.length) out.push(lines[pos++]!);
    for (const l of h.lines) {
      const t = l.slice(1);
      if (l[0] === "+") out.push(t);
      else { if (!same(pos, t)) ok = false; if (l[0] === " ") out.push(lines[pos] ?? t); pos++; }
    }
  }
  while (pos < lines.length) out.push(lines[pos++]!);
  return { text: out.join("\n") + (endsNl ? "\n" : ""), ok };
}
