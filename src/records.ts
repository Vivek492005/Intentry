import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { parseRecord, type CommitRecord } from "./core/index.js";

/**
 * Commit records (B2) on disk and in git: the pre-commit result waiting for its commit, and git notes under
 * refs/notes/intentry. Notes change no commit hash and stay local until pushed.
 */

export const NOTES_REF = "intentry";
const PENDING = "last-staged-verify.json";
/** A pre-commit result older than this is not trusted for a later commit, even with the same tree. */
const PENDING_TTL_MS = 24 * 3_600_000;
const POST_MARK = "# intentry post-commit";

const git = (root: string, args: string[], input?: string, env?: NodeJS.ProcessEnv) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", input, env, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).trim();

/** The tree the index would commit (writes tree objects git would write on commit anyway). */
export function stagedTree(root: string): string | undefined {
  try { return git(root, ["write-tree"]); } catch { return undefined; }
}

export function commitInfo(root: string, rev: string): { sha: string; tree: string; at: Date; subject: string } | undefined {
  if (rev.startsWith("-")) return undefined; // never let a revision become a git option
  try {
    const [sha, tree, at, subject] = git(root, ["show", "-s", "--format=%H%x1f%T%x1f%cI%x1f%s", rev, "--"]).split("\x1f");
    return sha && tree && at ? { sha, tree, at: new Date(at), subject: subject ?? "" } : undefined;
  } catch { return undefined; }
}

export function readNote(root: string, sha: string): CommitRecord | undefined {
  try { return parseRecord(git(root, ["notes", "--ref", NOTES_REF, "show", sha])); } catch { return undefined; }
}

/**
 * A note is stored as a commit on refs/notes/intentry, so git wants a committer. Where none is configured (CI
 * runners, fresh containers) that commit is made as "Intentry"; who made the code commit is git's own record.
 */
function noteEnv(root: string): NodeJS.ProcessEnv | undefined {
  try { git(root, ["var", "GIT_COMMITTER_IDENT"]); return undefined; } catch { /* no identity */ }
  const name = "Intentry", email = "intentry@localhost";
  return { ...process.env, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email };
}

export function writeNote(root: string, sha: string, rec: CommitRecord): void {
  git(root, ["notes", "--ref", NOTES_REF, "add", "-f", "-F", "-", sha], JSON.stringify(rec, null, 2) + "\n", noteEnv(root));
}

/** Recent commits with their records (one git call). */
export function listRecords(root: string, n: number): { sha: string; subject: string; record?: CommitRecord }[] {
  let out = "";
  try { out = git(root, ["log", "-n", String(n), `--notes=${NOTES_REF}`, "--format=%H%x1f%s%x1f%N%x1e"]); } catch { return []; }
  return out.split("\x1e").map((r) => r.replace(/^\s+/, "")).filter(Boolean).map((r) => {
    const [sha, subject, note] = r.split("\x1f");
    return { sha: sha!.trim(), subject: subject ?? "", record: note?.trim() ? parseRecord(note.trim()) : undefined };
  });
}

const pendingPath = (storePath: string) => join(dirname(storePath), PENDING);

/** Keep the pre-commit result for the post-commit hook. Never throws: a record is a by-product of verify. */
export function savePending(storePath: string, rec: CommitRecord): void {
  try {
    const p = pendingPath(storePath);
    mkdirSync(dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(rec) + "\n", { mode: 0o600 });
    renameSync(tmp, p);
  } catch { /* ignore */ }
}

/** The saved pre-commit result if it was for this tree and is recent; it is removed either way, so it is used once. */
export function takePending(storePath: string, tree: string, now = new Date()): CommitRecord | undefined {
  const p = pendingPath(storePath);
  if (!existsSync(p)) return undefined;
  let rec: CommitRecord | undefined;
  try { rec = parseRecord(readFileSync(p, "utf8")); } catch { rec = undefined; }
  try { unlinkSync(p); } catch { /* ignore */ }
  if (!rec || rec.tree !== tree || now.getTime() - Date.parse(rec.at) > PENDING_TTL_MS) return undefined;
  return rec;
}

/** Install the post-commit hook that attaches the record. Never overwrites a hook Intentry did not write. */
export function installPostCommit(root: string, command: string): { path: string; status: "installed" | "unchanged" | "refused" } {
  let hooksDir = git(root, ["rev-parse", "--git-path", "hooks"]);
  if (!isAbsolute(hooksDir)) hooksDir = resolve(root, hooksDir);
  const path = join(hooksDir, "post-commit");
  const script = `#!/bin/sh\n${POST_MARK}\n# Attaches Intentry's record (the checks this commit was held to, and the verdict) as a git note. Never blocks.\n${command} record --hook || true\n`;
  if (existsSync(path)) {
    const cur = readFileSync(path, "utf8");
    if (cur === script) return { path, status: "unchanged" };
    if (!cur.includes(POST_MARK)) return { path, status: "refused" };
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, script);
  try { chmodSync(path, 0o755); } catch { /* Windows */ }
  return { path, status: "installed" };
}
