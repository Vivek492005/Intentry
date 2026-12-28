import type { ContextItem } from "./types.js";
import { isUsable } from "./types.js";
import { similarity } from "./lexical.js";

/**
 * Heuristic contradiction detection between a new decision/constraint and existing ones.
 * Two kinds:
 *  - choice:   both pick different options in the same category ("we use Postgres" vs "we use SQLite"),
 *              or name different tools for the same stated purpose ("use zod for validation" vs "use yup for validation")
 *  - polarity: nearly the same statement, but one is negated ("use Redux" vs "don't use Redux")
 * It only ever produces warnings; a human decides (retire the old item, or keep both).
 */

const CATEGORIES: Record<string, string[]> = {
  database: ["postgres", "postgresql", "mysql", "mariadb", "sqlite", "mongodb", "mongo", "dynamodb", "firestore", "supabase", "cassandra", "redis"],
  language: ["typescript", "javascript", "python", "golang", "rust", "java", "kotlin", "ruby", "php", "csharp"],
  frontend: ["react", "vue", "angular", "svelte", "solidjs", "nextjs", "next.js", "nuxt", "remix", "astro"],
  backend: ["express", "fastapi", "django", "flask", "nestjs", "spring", "rails", "laravel", "koa", "hono", "fastify"],
  "package manager": ["npm", "yarn", "pnpm", "bun", "pip", "poetry", "uv", "conda"],
  "test framework": ["jest", "vitest", "mocha", "pytest", "unittest", "playwright", "cypress"],
  styling: ["tailwind", "tailwindcss", "bootstrap", "styled-components", "sass", "scss"],
  orm: ["prisma", "drizzle", "typeorm", "sequelize", "sqlalchemy", "mongoose"],
  hosting: ["aws", "gcp", "azure", "vercel", "netlify", "heroku", "render", "fly.io"],
  "state management": ["redux", "zustand", "mobx", "recoil", "jotai", "pinia", "vuex", "xstate", "valtio"],
  auth: ["auth0", "clerk", "nextauth", "next-auth", "cognito", "keycloak", "okta", "lucia", "passport"],
  queue: ["rabbitmq", "kafka", "sqs", "bullmq", "celery", "nats", "activemq", "sidekiq"],
  search: ["elasticsearch", "opensearch", "algolia", "meilisearch", "typesense", "solr"],
};
const ALIAS: Record<string, string> = { postgresql: "postgres", mongo: "mongodb", "next.js": "nextjs", tailwindcss: "tailwind", scss: "sass" };

const NEGATION = /\b(not|never|no|don'?t|do not|avoid|without|stop using|mat|nahi|nahin)\b/i;
const NEGATION_G = /\b(not|never|no|don'?t|do not|avoid|without|stop using|mat|nahi|nahin)\b/gi;

/** True if the statement is negated (English or Hinglish). */
export const isNegated = (s: string) => NEGATION.test(s);

export interface Conflict { id: string; kind: "choice" | "polarity"; reason: string }

// "Use X for P" (English) and "P ke liye X use karo" (Hinglish). X is the tool, P the purpose.
const PURPOSE_EN = /\b(?:use|uses|using|go with|going with|choose|chose|pick|adopt|prefer|stick with|switch to)\s+(.+?)\s+for\s+(.+)$/i;
const PURPOSE_HI = /^(.+?)\s+ke\s+liye\s+(.+?)\s+(?:use|istemal)\b/i;
const CLAUSE_END = /[.;,!?\n]|\s(?:and|because|since|so|but|instead|unless|except|aur|kyunki)\b/i;
const FILLER = /\b(?:the|a|an|our|all|any|every|this|that|its|their)\b/gi;
const VAGUE = new Set(["it", "this", "that", "them", "now", "later", "everything", "anything", "us", "me", "you"]);

const norm = (s: string) => s.toLowerCase().replace(FILLER, " ").replace(/[^a-z0-9.#+\-\s]/g, " ").replace(/\s+/g, " ").trim();

/** Tool and purpose from "use X for P", or null. The purpose stops at the end of its clause. */
function purposeOf(text: string): { tool: string; purpose: string } | null {
  let tool: string | undefined, purpose: string | undefined;
  const en = PURPOSE_EN.exec(text);
  if (en) { tool = en[1]; purpose = en[2]!.split(CLAUSE_END)[0]; }
  else { const hi = PURPOSE_HI.exec(text); if (hi) { purpose = hi[1]; tool = hi[2]; } }
  if (!tool || !purpose) return null;
  const t = norm(tool), p = norm(purpose);
  if (!t || t.split(" ").length > 6 || p.length < 3 || VAGUE.has(p)) return null;
  return { tool: t, purpose: p };
}

/** One tool name is a refinement of the other ("redux toolkit" vs "redux"): not a conflict. */
function sameTool(a: string, b: string): boolean {
  const A = a.split(" "), B = b.split(" ");
  return A.every((w) => B.includes(w)) || B.every((w) => A.includes(w));
}

function choices(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const words = text.toLowerCase().match(/[a-z0-9.#+-]+/g) ?? [];
  for (const [cat, opts] of Object.entries(CATEGORIES)) {
    for (const w of words) if (opts.includes(w)) { out.set(cat, ALIAS[w] ?? w); break; }
  }
  return out;
}

export function findConflicts(existing: ContextItem[], text: string, type: ContextItem["type"], now = new Date()): Conflict[] {
  if (type !== "decision" && type !== "constraint") return [];
  const neg = NEGATION.test(text);
  const mine = neg ? new Map<string, string>() : choices(text);
  const myPurpose = neg ? null : purposeOf(text);
  const bare = text.replace(NEGATION_G, " ");
  const out: Conflict[] = [];
  for (const o of existing) {
    if ((o.type !== "decision" && o.type !== "constraint") || !isUsable(o, now)) continue;
    const oNeg = NEGATION.test(o.text);
    if (!neg && !oNeg) {
      let found = false;
      for (const [cat, mineChoice] of mine) {
        const theirs = choices(o.text).get(cat);
        if (theirs && theirs !== mineChoice) {
          out.push({ id: o.id, kind: "choice", reason: `${cat}: "${mineChoice}" vs "${theirs}"` });
          found = true;
          break;
        }
      }
      const theirPurpose = !found && myPurpose ? purposeOf(o.text) : null;
      if (myPurpose && theirPurpose && myPurpose.purpose === theirPurpose.purpose && !sameTool(myPurpose.tool, theirPurpose.tool)) {
        out.push({ id: o.id, kind: "choice", reason: `same purpose ("${myPurpose.purpose}"): "${myPurpose.tool}" vs "${theirPurpose.tool}"` });
      }
    }
    if (neg !== oNeg && similarity(bare, o.text.replace(NEGATION_G, " ")) >= 0.6) {
      out.push({ id: o.id, kind: "polarity", reason: "same statement, opposite polarity" });
    }
  }
  return out;
}
