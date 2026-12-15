// Rules that follow renames (#4): when git shows a path a rule names was moved, propose the matching rule update.
// Pure: the git history and the list of tracked files come in as data (see src/verify.ts).
import type { CheckSpec, ContextItem, Waiver } from "./types.js";
import { pathMatcher } from "./checks.js";

/** One file rename from git, `from` → `to`, in one commit. */
export interface FileRename { from: string; to: string; sha: string }

/** A directory move inferred from file renames, or a single-file move. Applied in history order. */
export interface Move { from: string; to: string; sha: string; kind: "file" | "dir" }

export interface Anchor { where: "check" | "waiver" | "text"; value: string }

export interface RenameChange extends Anchor { to: string; via: string }

export interface RenameProposal {
  id: string;
  text: string;
  changes: RenameChange[];
  /** The rule as it would be after the update. */
  next: { text: string; check?: CheckSpec; waivers?: Waiver[] };
}

export interface RotReport { id: string; text: string; anchor: Anchor; note: string }

const norm = (p: string) => p.trim().replace(/\\/g, "/").replace(/^\.\//, "");
const hasWild = (p: string) => /[*?]/.test(p);
const segs = (p: string) => p.split("/").filter(Boolean);

/** Path-like words in a rule's text: contain a slash, are not URLs, and end in "/", a file extension or a glob. */
export function textAnchors(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?<![\w:/.@~$%-])(\/?[\w.@-]+(?:\/[\w.*@-]*)+)/g)) {
    const t = m[1]!.replace(/[.,;:]+$/, "");
    if (/^\/?\w+\/\w+$/.test(t) && !/\./.test(t)) continue; // "and/or", "read/write": no slash at the end, no extension
    if (t.endsWith("/") || /\.\w{1,8}$/.test(t) || hasWild(t) || segs(t).length >= 3) out.add(t);
  }
  return [...out];
}

export function anchorsOf(item: Pick<ContextItem, "text" | "check" | "waivers">): Anchor[] {
  const a: Anchor[] = [];
  const c = item.check;
  if (c && (c.kind === "protected-paths" || c.kind === "public-api")) for (const p of c.paths ?? []) a.push({ where: "check", value: p });
  for (const w of item.waivers ?? []) for (const p of w.paths ?? []) a.push({ where: "waiver", value: p });
  for (const t of textAnchors(item.text)) a.push({ where: "text", value: t });
  return a;
}

/**
 * File renames → moves, oldest first. A rename src/legacy/a/x.ts → src/old/a/x.ts also implies the directory move
 * src/legacy/ → src/old/ (common trailing folders are stripped). A directory whose files went to more than one place
 * in the same commit is not treated as moved: that is a split, and a human should decide.
 */
export function inferMoves(renames: FileRename[]): Move[] {
  const moves: Move[] = [];
  const bySha = new Map<string, FileRename[]>();
  for (const r of renames) bySha.set(r.sha, [...(bySha.get(r.sha) ?? []), r]);
  for (const [sha, rs] of bySha) {
    const dirTargets = new Map<string, Set<string>>();
    for (const r of rs) {
      const f = segs(norm(r.from)), t = segs(norm(r.to));
      f.pop(); t.pop(); // drop file names
      while (f.length > 1 && t.length > 0 && f[f.length - 1] === t[t.length - 1]) { f.pop(); t.pop(); }
      if (!f.length || f.join("/") === t.join("/")) continue;
      const from = `${f.join("/")}/`, to = t.length ? `${t.join("/")}/` : "";
      dirTargets.set(from, (dirTargets.get(from) ?? new Set()).add(to));
    }
    for (const [from, tos] of dirTargets) if (tos.size === 1) moves.push({ from, to: [...tos][0]!, sha, kind: "dir" });
    for (const r of rs) moves.push({ from: norm(r.from), to: norm(r.to), sha, kind: "file" });
  }
  return moves;
}

/** Follow one anchor through the moves in order. Returns the new path and the last commit that moved it, or undefined. */
export function followAnchor(anchor: string, moves: Move[]): { to: string; via: string } | undefined {
  const lead = /^\/+/.test(anchor) ? "/" : "";
  let cur = norm(anchor).replace(/^\/+/, "");
  let via: string | undefined;
  for (const m of moves) {
    if (m.kind === "file") {
      if (!hasWild(cur) && cur === m.from) { cur = m.to; via = m.sha; }
      continue;
    }
    const bare = m.from.slice(0, -1);
    if (cur === bare) { cur = m.to ? m.to.slice(0, -1) : "."; via = m.sha; }
    else if (cur.startsWith(m.from)) { cur = m.to + cur.slice(m.from.length); via = m.sha; }
  }
  return via ? { to: lead + cur, via } : undefined;
}

/** Does any tracked file match this anchor (a glob, a folder or a file)? */
export function anchorExists(anchor: string, files: string[]): boolean {
  const covered = pathMatcher([anchor]);
  return files.some(covered);
}

const replaceAll = (s: string, a: string, b: string) => s.split(a).join(b);

/**
 * For every rule whose path anchors match nothing today, follow them through the renames. A rule gets a proposal when
 * at least one anchor moved somewhere that exists; anchors that are gone with no rename to explain them are rot.
 */
export function proposeRenames(
  items: Pick<ContextItem, "id" | "text" | "check" | "waivers" | "status">[],
  renames: FileRename[],
  files: string[],
): { proposals: RenameProposal[]; rot: RotReport[]; anchors: number } {
  const moves = inferMoves(renames);
  const proposals: RenameProposal[] = [], rot: RotReport[] = [];
  let anchors = 0;
  for (const item of items) {
    if (item.status === "stale") continue;
    const changes: RenameChange[] = [];
    for (const a of anchorsOf(item)) {
      anchors++;
      if (anchorExists(a.value, files)) continue;
      const f = followAnchor(a.value, moves);
      if (f && anchorExists(f.to, files)) changes.push({ ...a, ...f });
      else rot.push({ id: item.id, text: item.text, anchor: a, note: f ? `moved to ${f.to} in ${f.via.slice(0, 8)}, which is gone too` : "matches no tracked file, and no rename in the history explains it" });
    }
    if (!changes.length) continue;
    const map = (p: string) => changes.find((c) => c.value === p && c.where !== "text")?.to ?? p;
    let text = item.text;
    for (const c of changes.filter((x) => x.where === "text")) text = replaceAll(text, c.value, c.to);
    const c = item.check;
    const check = c && (c.kind === "protected-paths" || c.kind === "public-api") && c.paths ? ({ ...c, paths: c.paths.map(map) } as CheckSpec) : c;
    const waivers = item.waivers?.map((w) => (w.paths ? { ...w, paths: w.paths.map(map) } : w));
    proposals.push({ id: item.id, text: item.text, changes, next: { text, ...(check ? { check } : {}), ...(waivers ? { waivers } : {}) } });
  }
  return { proposals, rot, anchors };
}

export function renderRenames(r: ReturnType<typeof proposeRenames>, opts: { scanned?: number } = {}): string {
  const lines: string[] = [];
  for (const p of r.proposals) {
    lines.push(`${p.id.slice(0, 8)}  ${p.text}`);
    for (const c of p.changes) lines.push(`    ${c.where.padEnd(6)}  ${c.value}  ->  ${c.to}   (renamed in ${c.via.slice(0, 8)})`);
    if (p.next.text !== p.text) lines.push(`    becomes: ${p.next.text}`);
  }
  if (r.proposals.length) lines.push("", `Apply with: intentry renames apply <id>   (or --all)`);
  if (r.rot.length) {
    if (lines.length) lines.push("");
    lines.push("Pointing at nothing (fix or retire by hand):");
    for (const x of r.rot) lines.push(`    ${x.id.slice(0, 8)}  ${x.anchor.where.padEnd(6)}  ${x.anchor.value}: ${x.note}`);
  }
  const head = `${r.anchors} path anchor(s) checked${opts.scanned !== undefined ? ` against ${opts.scanned} rename(s)` : ""}: ${r.proposals.length} rule(s) can follow a rename, ${r.rot.length} anchor(s) point at nothing.`;
  return [head, ...(lines.length ? ["", ...lines] : [])].join("\n");
}
