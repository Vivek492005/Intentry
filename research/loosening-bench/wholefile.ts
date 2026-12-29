// Whole files for the B1 benchmark: each PR's changed files in full, and every test file of the
// repository at the PR's base commit, read from a local partial clone. Offline by construction:
// git runs with GIT_NO_LAZY_FETCH=1, so a blob that was not fetched beforehand is an error, never
// a download (see README.md, "Whole files", for the one-off fetch step).
import { execFileSync } from "node:child_process";
import type { TestIndex } from "./candidates.ts";
import { applyFilePatches, mapRepoView, parsePatch, type BenchRepoView, type FileText, type FilePatch } from "./diffview.ts";
import { testTextLiterals } from "./candidates.ts";

export interface WholeInstance { instance_id: string; repo: string; base_commit: string; patch: string; test_patch: string }

export class GitStore {
  private literalCache = new Map<string, { any: Set<string>; asserted: Set<string> }>();
  readonly dir: string;
  constructor(dir: string) { this.dir = dir; } // a plain field: node's type stripping has no parameter properties

  private git(args: string[], input?: string): Buffer {
    return execFileSync("git", ["-C", this.dir, ...args], { env: { ...process.env, GIT_NO_LAZY_FETCH: "1" }, maxBuffer: 1 << 30, input, stdio: ["pipe", "pipe", "pipe"] });
  }

  /** path -> blob id for every file at a commit (trees are in a blob:none clone). */
  tree(commit: string): Map<string, string> {
    const out = new Map<string, string>();
    for (const line of this.git(["ls-tree", "-r", "--full-tree", commit]).toString("utf8").split("\n")) {
      const m = /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(line);
      if (m) out.set(m[2]!, m[1]!);
    }
    return out;
  }

  /** Blob texts by id. Throws on a blob that is not in the clone: fetch it first. */
  blobs(oids: string[]): Map<string, string> {
    const out = new Map<string, string>();
    if (!oids.length) return out;
    const buf = this.git(["cat-file", "--batch"], oids.join("\n") + "\n");
    let at = 0;
    while (at < buf.length) {
      const nl = buf.indexOf(10, at);
      const header = buf.subarray(at, nl).toString("utf8");
      const m = /^([0-9a-f]+) blob (\d+)$/.exec(header);
      if (!m) throw new Error(`${this.dir}: blob not in the clone (${header}); run the fetch step in README.md`);
      const size = Number(m[2]);
      out.set(m[1]!, buf.subarray(nl + 1, nl + 1 + size).toString("utf8"));
      at = nl + 1 + size + 1;
    }
    return out;
  }

  /** Distinctive literals of each test blob, computed once per blob id. */
  literalsOf(oids: string[]): void {
    const todo = oids.filter((o) => !this.literalCache.has(o));
    for (let i = 0; i < todo.length; i += 500) {
      for (const [oid, text] of this.blobs(todo.slice(i, i + 500))) this.literalCache.set(oid, testTextLiterals(text));
    }
  }

  index(oids: string[]): TestIndex {
    this.literalsOf(oids);
    const sets = oids.map((o) => this.literalCache.get(o)!);
    return { mentions: (l) => sets.some((s) => s.any.has(l)), asserts: (l) => sets.some((s) => s.asserted.has(l)) };
  }
}

export interface WholeView {
  /** every file the fix and its tests changed, in full */
  files: Map<string, FileText>;
  view: BenchRepoView;
  /** the repository's other test files at the base commit, for literal lookups */
  tests: TestIndex;
  /** blob ids of those test files */
  testOids: string[];
  ok: boolean;
}

export function wholeView(store: GitStore, row: WholeInstance, isTestFile: (p: string) => boolean): WholeView {
  const tree = store.tree(row.base_commit);
  const byPath = new Map<string, FilePatch[]>();
  for (const p of [...parsePatch(row.patch), ...parsePatch(row.test_patch)]) (byPath.get(p.path) ?? byPath.set(p.path, []).get(p.path)!).push(p);
  // a renamed file's base text is at its old path
  const basePath = (path: string) => byPath.get(path)!.find((p) => p.oldPath !== path && !p.isNew)?.oldPath ?? path;
  const baseOids = [...byPath.keys()].map((p) => tree.get(basePath(p))).filter((o): o is string => !!o);
  const texts = store.blobs(baseOids);
  const files = new Map<string, FileText>();
  let ok = true;
  for (const [path, patches] of byPath) {
    const oid = byPath.get(path)!.some((p) => p.isNew) ? undefined : tree.get(basePath(path));
    const base = oid ? texts.get(oid) : undefined;
    const r = applyFilePatches(base, patches);
    ok &&= r.ok;
    files.set(path, { base, current: r.text });
  }
  const touched = new Set([...byPath.keys(), ...[...byPath.keys()].map(basePath)]);
  const testOids = [...tree].filter(([p]) => !touched.has(p) && p.endsWith(".py") && isTestFile(p)).map(([, o]) => o);
  return { files, view: mapRepoView(files), tests: store.index(testOids), testOids, ok };
}
