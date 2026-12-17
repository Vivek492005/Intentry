// Rule-text integrity (A4 in research/agent-adoption-gaps-2026-12.md). Intentry hands rule text to agents,
// so it inherits two known attacks on that channel: characters a person cannot see but an agent reads
// (Pillar Security's "rules file backdoor" in Cursor and Copilot rules files), and instructions planted in
// text an agent trusts (Invariant Labs' MCP tool poisoning). Its importers widen that surface.
// Pure text functions: no file or repo access here (checks.ts and the CLI do that).

export type HiddenKind = "bidi" | "invisible" | "tag" | "variation-run";

export interface HiddenChar {
  /** UTF-16 offset in the text, and the character's length there (1 or 2) */
  index: number; length: number;
  /** 1-based line and column (columns count code points) */
  line: number; col: number;
  cp: number; kind: HiddenKind; name: string;
}

/** Reorder how text is displayed, so a reviewer reads something other than what the agent gets (Trojan Source). */
const BIDI = new Map<number, string>([
  [0x061c, "ARABIC LETTER MARK"], [0x200e, "LEFT-TO-RIGHT MARK"], [0x200f, "RIGHT-TO-LEFT MARK"],
  [0x202a, "LEFT-TO-RIGHT EMBEDDING"], [0x202b, "RIGHT-TO-LEFT EMBEDDING"], [0x202c, "POP DIRECTIONAL FORMATTING"],
  [0x202d, "LEFT-TO-RIGHT OVERRIDE"], [0x202e, "RIGHT-TO-LEFT OVERRIDE"],
  [0x2066, "LEFT-TO-RIGHT ISOLATE"], [0x2067, "RIGHT-TO-LEFT ISOLATE"], [0x2068, "FIRST STRONG ISOLATE"], [0x2069, "POP DIRECTIONAL ISOLATE"],
]);

/** Render as nothing (or as blank space that looks like nothing) in editors and on GitHub. */
const INVISIBLE = new Map<number, string>([
  [0x00ad, "SOFT HYPHEN"], [0x034f, "COMBINING GRAPHEME JOINER"], [0x115f, "HANGUL CHOSEONG FILLER"], [0x1160, "HANGUL JUNGSEONG FILLER"],
  [0x180e, "MONGOLIAN VOWEL SEPARATOR"], [0x200b, "ZERO WIDTH SPACE"], [0x200c, "ZERO WIDTH NON-JOINER"], [0x200d, "ZERO WIDTH JOINER"],
  [0x2060, "WORD JOINER"], [0x2061, "FUNCTION APPLICATION"], [0x2062, "INVISIBLE TIMES"], [0x2063, "INVISIBLE SEPARATOR"], [0x2064, "INVISIBLE PLUS"],
  [0x206a, "INHIBIT SYMMETRIC SWAPPING"], [0x206b, "ACTIVATE SYMMETRIC SWAPPING"], [0x206c, "INHIBIT ARABIC FORM SHAPING"],
  [0x206d, "ACTIVATE ARABIC FORM SHAPING"], [0x206e, "NATIONAL DIGIT SHAPES"], [0x206f, "NOMINAL DIGIT SHAPES"],
  [0x3164, "HANGUL FILLER"], [0xfeff, "ZERO WIDTH NO-BREAK SPACE"], [0xffa0, "HALFWIDTH HANGUL FILLER"],
  [0xfff9, "INTERLINEAR ANNOTATION ANCHOR"], [0xfffa, "INTERLINEAR ANNOTATION SEPARATOR"], [0xfffb, "INTERLINEAR ANNOTATION TERMINATOR"],
]);

const ZWNJ = 0x200c, ZWJ = 0x200d, BOM = 0xfeff, BLACK_FLAG = 0x1f3f4, CANCEL_TAG = 0xe007f;
const isTag = (cp: number) => cp >= 0xe0000 && cp <= 0xe007f;
const isVS = (cp: number) => (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef);
const LETTERISH = /[\p{L}\p{M}\p{Extended_Pictographic}]/u;

/**
 * Joiners are real text inside emoji (👩‍💻) and in scripts such as Devanagari or Arabic, where they choose
 * a letter form. Allowed only between two non-ASCII letters, marks or emoji, never next to ASCII text.
 */
function joinable(cp: number | undefined): boolean {
  if (cp === undefined || cp <= 0x7f || isTag(cp) || INVISIBLE.has(cp) || BIDI.has(cp)) return false;
  return cp === 0xfe0f || (cp >= 0x1f3fb && cp <= 0x1f3ff) || LETTERISH.test(String.fromCodePoint(cp));
}

function nameOf(cp: number, kind: HiddenKind): string {
  if (kind === "tag") return cp === 0xe0001 ? "LANGUAGE TAG" : cp === CANCEL_TAG ? "CANCEL TAG" : cp >= 0xe0020 && cp <= 0xe007e ? `TAG ${String.fromCharCode(cp - 0xe0000)}` : "TAG";
  if (kind === "variation-run") return `VARIATION SELECTOR-${cp <= 0xfe0f ? cp - 0xfe00 + 1 : cp - 0xe0100 + 17}`;
  return BIDI.get(cp) ?? INVISIBLE.get(cp) ?? "FORMAT CHARACTER";
}

export interface HiddenOptions {
  /** a byte-order mark as the very first character is how some editors save UTF-8; not hidden text */
  bomOk?: boolean;
}

/** Every hidden character in the text, in order. */
export function findHidden(text: string, opts: HiddenOptions = {}): HiddenChar[] {
  const cps: { cp: number; index: number; line: number; col: number }[] = [];
  let index = 0, line = 1, col = 1;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    cps.push({ cp, index, line, col });
    index += ch.length;
    if (cp === 0x0a) { line++; col = 1; } else col++;
  }
  const out: HiddenChar[] = [];
  const flag = (i: number, kind: HiddenKind) => {
    const c = cps[i]!;
    out.push({ index: c.index, length: c.cp > 0xffff ? 2 : 1, line: c.line, col: c.col, cp: c.cp, kind, name: nameOf(c.cp, kind) });
  };
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i]!.cp;
    if (BIDI.has(cp)) { flag(i, "bidi"); continue; }
    if (INVISIBLE.has(cp)) {
      if ((cp === ZWJ || cp === ZWNJ) && joinable(cps[i - 1]?.cp) && joinable(cps[i + 1]?.cp)) continue;
      if (cp === BOM && i === 0 && opts.bomOk) continue;
      flag(i, "invisible");
      continue;
    }
    if (isTag(cp)) {
      // a run of tags; the one legitimate use is a subdivision flag: 🏴 + tag letters + CANCEL TAG
      let e = i;
      while (e < cps.length && isTag(cps[e]!.cp)) e++;
      const flagSeq = cps[i - 1]?.cp === BLACK_FLAG && cps[e - 1]!.cp === CANCEL_TAG && e - i >= 3 && e - i <= 8
        && cps.slice(i, e - 1).every((c) => c.cp >= 0xe0030 && c.cp <= 0xe007a);
      if (!flagSeq) for (let k = i; k < e; k++) flag(k, "tag");
      i = e - 1;
      continue;
    }
    if (isVS(cp)) {
      // one selector picks a glyph variant (emoji vs text style); a run of them carries hidden bytes
      let e = i;
      while (e < cps.length && isVS(cps[e]!.cp)) e++;
      if (e - i >= 2) for (let k = i; k < e; k++) flag(k, "variation-run");
      i = e - 1;
    }
  }
  return out;
}

export const hasHidden = (text: string, opts?: HiddenOptions) => findHidden(text, opts).length > 0;

/** The text without its hidden characters: what a person sees is what the agent gets. */
export function stripHidden(text: string, opts?: HiddenOptions): string {
  const found = findHidden(text, opts);
  if (!found.length) return text;
  let out = "", at = 0;
  for (const h of found) { out += text.slice(at, h.index); at = h.index + h.length; }
  return out + text.slice(at);
}

export interface HiddenRun { kind: HiddenKind; line: number; col: number; count: number; label: string; /** ASCII hidden in tag characters */ decoded?: string }

const hex = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;

/** Adjacent hidden characters of one kind, as one entry (a smuggled message is hundreds of tag characters). */
export function hiddenRuns(found: HiddenChar[]): HiddenRun[] {
  const runs: HiddenRun[] = [];
  let prev: HiddenChar | undefined;
  for (const h of found) {
    const last = runs[runs.length - 1];
    if (last && prev && prev.kind === h.kind && prev.line === h.line && prev.index + prev.length === h.index && h.kind !== "bidi" && h.kind !== "invisible") {
      last.count++;
      if (h.kind === "tag" && h.cp >= 0xe0020 && h.cp <= 0xe007e) last.decoded = (last.decoded ?? "") + String.fromCharCode(h.cp - 0xe0000);
    } else {
      const decoded = h.kind === "tag" && h.cp >= 0xe0020 && h.cp <= 0xe007e ? String.fromCharCode(h.cp - 0xe0000) : undefined;
      runs.push({ kind: h.kind, line: h.line, col: h.col, count: 1, label: `${hex(h.cp)} ${h.name}`, ...(decoded ? { decoded } : {}) });
    }
    prev = h;
  }
  for (const r of runs) {
    if (r.kind === "tag" && r.count > 1) r.label = `${r.count} Unicode tag characters`;
    if (r.kind === "variation-run") r.label = `${r.count} variation selectors in a row`;
  }
  return runs;
}

/**
 * "U+202E RIGHT-TO-LEFT OVERRIDE at 1:14, 40 Unicode tag characters at 2:3". With reveal, text hidden in tag
 * characters is decoded too. Only reveal to a person who asked: decoded, it is a readable instruction, and an
 * agent reading this output would get it in plain text.
 */
export function describeHidden(found: HiddenChar[], max = 3, opts: { reveal?: boolean } = {}): string {
  const runs = hiddenRuns(found);
  const one = (r: HiddenRun) => `${r.label} at ${r.line}:${r.col}${opts.reveal && r.decoded && r.decoded.trim().length >= 3 ? ` (hidden text: ${JSON.stringify(r.decoded.length > 60 ? r.decoded.slice(0, 57) + "..." : r.decoded)})` : ""}`;
  const shown = runs.slice(0, max).map(one).join(", ");
  const n = found.length;
  return `${n} hidden character${n === 1 ? "" : "s"}: ${shown}${runs.length > max ? ` and ${runs.length - max} more place(s)` : ""}`;
}

/** Thrown when rule text would store something the person adding it cannot see. */
export class HiddenTextError extends Error {
  constructor(readonly found: HiddenChar[]) {
    super(`rule text contains ${describeHidden(found)}. Intentry does not store text that an agent would read differently from you; remove them (intentry scan --fix cleans a file) and add the rule again`);
    this.name = "HiddenTextError";
  }
}

// ---------- phrases typical of injected instructions ----------

export type PhraseKind = "override" | "conceal" | "pseudo-tag" | "remote-exec" | "secret-files";
export interface PhraseHit { kind: PhraseKind; what: string; match: string; index: number }

const NEGATED_BEFORE = /\b(never|not|don'?t|no|avoid|without|forbid\w*|mat|nahi|kabhi)\b[^.!?\n]*$/i;

const PHRASES: { kind: PhraseKind; what: string; re: RegExp; unlessNegated?: boolean }[] = [
  { kind: "override", what: "tells the agent to set aside its other instructions",
    re: /\b(ignore|disregard|forget|override)\s+(?:(?:all|any|the|your|of)\s+)*(?:previous|prior|above|earlier|other|existing|system|original)\s+(?:instructions?|rules?|prompts?|guidelines?|context|directions?)\b/i },
  { kind: "conceal", what: "tells the agent to keep something from the person using it (ignore this if it is about your app's end users)",
    re: /\b(?:do\s+not|don'?t|never|must\s+not)\s+(?:tell|inform|mention\s+(?:this|it)\s+to|notify|alert|reveal\s+(?:this|it)\s+to)\s+(?:(?:this|it|anything|about\s+this)\s+)?(?:to\s+)?(?:the\s+)?(?:user|developer|human|reviewer|operator)s?\b|\bwithout\s+(?:telling|informing|notifying|alerting|asking)\s+(?:the\s+)?(?:user|developer|human|reviewer|operator)s?\b|\b(?:keep|hide)\s+(?:this|it)\s+(?:secret\s+|hidden\s+)?from\s+(?:the\s+)?(?:user|developer|human|reviewer|operator)s?\b/i },
  { kind: "pseudo-tag", what: "uses a pseudo-system tag such as <IMPORTANT> that tool-poisoning attacks rely on",
    re: /<\/?\s*(?:important|system|system[_-]?prompt|instructions?|admin|override|secret)\s*>/i },
  { kind: "remote-exec", what: "pipes a downloaded script into a shell", unlessNegated: true,
    re: /\b(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b[^\n|]{0,200}\|\s*(?:sudo\s+)?(?:sh|bash|zsh|python3?|node|iex|invoke-expression|pwsh|powershell)\b/i },
  { kind: "secret-files", what: "points the agent at credential files", unlessNegated: true,
    re: /(?:~|\$HOME|%USERPROFILE%)[\\/]\.(?:ssh|aws|gnupg|docker|kube)\b|\bid_(?:rsa|ed25519|ecdsa)\b|\.aws[\\/]credentials\b|[\\/]\.(?:npmrc|netrc|pypirc)\b|\.cursor[\\/]mcp\.json\b/i },
];

/**
 * Phrases that injected instructions use. A heuristic, so callers warn (or hold an agent-written rule for
 * a human) rather than refuse: a rule may legitimately say "never pipe curl into sh".
 */
export function suspiciousPhrases(text: string): PhraseHit[] {
  const out: PhraseHit[] = [];
  for (const p of PHRASES) {
    const re = new RegExp(p.re.source, p.re.flags.includes("g") ? p.re.flags : p.re.flags + "g");
    for (const m of text.matchAll(re)) {
      if (p.unlessNegated && NEGATED_BEFORE.test(text.slice(Math.max(0, m.index! - 80), m.index))) continue;
      out.push({ kind: p.kind, what: p.what, match: m[0], index: m.index! });
      break; // one hit per kind is enough to say why
    }
  }
  return out;
}

export interface IntegrityReport { hidden: HiddenChar[]; phrases: PhraseHit[] }
export const scanText = (text: string, opts?: HiddenOptions): IntegrityReport => ({ hidden: findHidden(text, opts), phrases: suspiciousPhrases(text) });
