import { createHash } from "node:crypto";
import type { ContextItem } from "./types.js";

/**
 * Optional semantic similarity (#11). Off by default: Intentry stays fully offline unless you set
 * INTENTRY_EMBED_MODEL. Works with any OpenAI-compatible /embeddings endpoint (OpenAI, Ollama, LM Studio).
 */

export interface Embedder { name: string; model: string; embed(texts: string[]): Promise<number[][]> }

export class OpenAICompatibleEmbedder implements Embedder {
  name = "openai-compatible";
  constructor(private cfg: { baseUrl: string; model: string; apiKey?: string; timeoutMs?: number }) {}
  get model() { return this.cfg.model; }
  async embed(texts: string[]): Promise<number[][]> {
    if (!texts.length) return [];
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), this.cfg.timeoutMs ?? 20_000);
    try {
      const res = await fetch(`${this.cfg.baseUrl.replace(/\/$/, "")}/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(this.cfg.apiKey ? { authorization: `Bearer ${this.cfg.apiKey}` } : {}) },
        body: JSON.stringify({ model: this.cfg.model, input: texts }),
        signal: ctl.signal,
      });
      const body = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
      const data = JSON.parse(body)?.data;
      if (!Array.isArray(data) || data.length !== texts.length) throw new Error("unexpected embeddings response shape");
      return data.map((d: any) => d.embedding as number[]);
    } finally { clearTimeout(t); }
  }
}

export function embedderFromEnv(env: NodeJS.ProcessEnv = process.env): Embedder | undefined {
  const model = env.INTENTRY_EMBED_MODEL?.trim();
  if (!model) return undefined;
  const provider = (env.INTENTRY_EMBED_PROVIDER ?? env.INTENTRY_PROVIDER ?? "").toLowerCase();
  if (provider === "anthropic") throw new Error("Anthropic has no embeddings endpoint; set INTENTRY_EMBED_PROVIDER=openai or ollama");
  const baseUrl = env.INTENTRY_EMBED_BASE_URL ?? env.INTENTRY_BASE_URL ?? (provider === "ollama" ? "http://localhost:11434/v1" : provider === "openai" ? "https://api.openai.com/v1" : undefined);
  if (!baseUrl) throw new Error("INTENTRY_EMBED_MODEL is set but no endpoint: set INTENTRY_EMBED_PROVIDER=openai|ollama or INTENTRY_EMBED_BASE_URL");
  return new OpenAICompatibleEmbedder({ baseUrl, model, apiKey: env.INTENTRY_EMBED_API_KEY ?? env.INTENTRY_API_KEY });
}

export function cosineVec(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { dot += a[i]! * b[i]!; na += a[i]! * a[i]!; nb += b[i]! * b[i]!; }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

export type EmbedCache = Record<string, number[]>;
const key = (model: string, text: string) => createHash("sha256").update(model + "\u0000" + text).digest("hex").slice(0, 24);

/**
 * Semantic similarity of each item to the query, rescaled to roughly match lexical cosine
 * (embedding cosines for unrelated text sit around 0.1-0.3). Uses and fills `cache`.
 */
export async function semanticSims(embedder: Embedder, query: string, items: ContextItem[], cache: EmbedCache): Promise<Map<string, number>> {
  const texts = [query, ...items.map((i) => i.text)];
  const missing = [...new Set(texts.filter((t) => !cache[key(embedder.model, t)]))];
  for (let i = 0; i < missing.length; i += 64) {
    const batch = missing.slice(i, i + 64);
    const vecs = await embedder.embed(batch);
    batch.forEach((t, j) => { cache[key(embedder.model, t)] = vecs[j]!; });
  }
  const q = cache[key(embedder.model, query)]!;
  return new Map(items.map((i) => [i.id, Math.max(0, (cosineVec(q, cache[key(embedder.model, i.text)]!) - 0.2) / 0.8)]));
}
