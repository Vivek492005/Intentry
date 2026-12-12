import type { ContextItem } from "./types.js";
import { isUsable } from "./types.js";
import { similarity } from "./lexical.js";

/**
 * Heuristic contradiction detection between a new decision/constraint and existing ones.
 * Two kinds:
 *  - choice:   both pick different options in the same category ("we use Postgres" vs "we use SQLite")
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
};
const ALIAS: Record<string, string> = { postgresql: "postgres", mongo: "mongodb", "next.js": "nextjs", tailwindcss: "tailwind", scss: "sass" };

const NEGATION = /\b(not|never|no|don'?t|do not|avoid|without|stop using|mat|nahi|nahin)\b/i;
const NEGATION_G = /\b(not|never|no|don'?t|do not|avoid|without|stop using|mat|nahi|nahin)\b/gi;

/** True if the statement is negated (English or Hinglish). */
export const isNegated = (s: string) => NEGATION.test(s);

export interface Conflict { id: string; kind: "choice" | "polarity"; reason: string }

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
  const bare = text.replace(NEGATION_G, " ");
  const out: Conflict[] = [];
  for (const o of existing) {
    if ((o.type !== "decision" && o.type !== "constraint") || !isUsable(o, now)) continue;
    const oNeg = NEGATION.test(o.text);
    if (!neg && !oNeg) {
      for (const [cat, mineChoice] of mine) {
        const theirs = choices(o.text).get(cat);
        if (theirs && theirs !== mineChoice) {
          out.push({ id: o.id, kind: "choice", reason: `${cat}: "${mineChoice}" vs "${theirs}"` });
          break;
        }
      }
    }
    if (neg !== oNeg && similarity(bare, o.text.replace(NEGATION_G, " ")) >= 0.6) {
      out.push({ id: o.id, kind: "polarity", reason: "same statement, opposite polarity" });
    }
  }
  return out;
}
