export interface LLMRequest { system: string; user: string; maxTokens?: number; temperature?: number; timeoutMs?: number }
export interface LLMProvider { name: string; complete(req: LLMRequest): Promise<string> }

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<any> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
    return JSON.parse(text);
  } finally {
    clearTimeout(t);
  }
}

/** Works with OpenAI, Ollama (http://localhost:11434/v1), LM Studio, vLLM, OpenRouter, etc. */
export class OpenAICompatibleProvider implements LLMProvider {
  name = "openai-compatible";
  constructor(private cfg: { baseUrl: string; model: string; apiKey?: string }) {}
  async complete(req: LLMRequest): Promise<string> {
    const data = await postJson(
      `${this.cfg.baseUrl.replace(/\/$/, "")}/chat/completions`,
      this.cfg.apiKey ? { authorization: `Bearer ${this.cfg.apiKey}` } : {},
      {
        model: this.cfg.model,
        messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }],
        max_tokens: req.maxTokens ?? 900,
        temperature: req.temperature ?? 0.3,
      },
      req.timeoutMs ?? 20_000,
    );
    const out = data?.choices?.[0]?.message?.content;
    if (typeof out !== "string") throw new Error("unexpected response shape (openai-compatible)");
    return out;
  }
}

export class AnthropicProvider implements LLMProvider {
  name = "anthropic";
  constructor(private cfg: { model: string; apiKey: string; baseUrl?: string }) {}
  async complete(req: LLMRequest): Promise<string> {
    const data = await postJson(
      `${(this.cfg.baseUrl ?? "https://api.anthropic.com").replace(/\/$/, "")}/v1/messages`,
      { "x-api-key": this.cfg.apiKey, "anthropic-version": "2023-06-01" },
      { model: this.cfg.model, max_tokens: req.maxTokens ?? 900, temperature: req.temperature ?? 0.3, system: req.system, messages: [{ role: "user", content: req.user }] },
      req.timeoutMs ?? 20_000,
    );
    const block = Array.isArray(data?.content) ? data.content.find((b: any) => b?.type === "text") : undefined;
    if (!block || typeof block.text !== "string") throw new Error("unexpected response shape (anthropic)");
    return block.text;
  }
}

/** Deterministic provider for tests/offline demos. */
export class MockProvider implements LLMProvider {
  name = "mock";
  calls: LLMRequest[] = [];
  constructor(private responder: (req: LLMRequest) => string | Promise<string>) {}
  async complete(req: LLMRequest): Promise<string> {
    this.calls.push(req);
    return this.responder(req);
  }
}

/**
 * Env config (no model default on purpose: model IDs go stale, so you must choose).
 *   INTENTRY_PROVIDER = openai | anthropic | ollama | none   (default: none)
 *   INTENTRY_MODEL, INTENTRY_BASE_URL, INTENTRY_API_KEY
 */
export function providerFromEnv(env: NodeJS.ProcessEnv = process.env): LLMProvider | undefined {
  const kind = (env.INTENTRY_PROVIDER ?? "none").toLowerCase();
  const model = env.INTENTRY_MODEL;
  if (kind === "none" || !kind) return undefined;
  if (!model) throw new Error("INTENTRY_MODEL is required when INTENTRY_PROVIDER is set");
  if (kind === "anthropic") {
    const apiKey = env.INTENTRY_API_KEY ?? env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("INTENTRY_API_KEY (or ANTHROPIC_API_KEY) is required for anthropic");
    return new AnthropicProvider({ model, apiKey, baseUrl: env.INTENTRY_BASE_URL });
  }
  if (kind === "openai") {
    const apiKey = env.INTENTRY_API_KEY ?? env.OPENAI_API_KEY;
    if (!apiKey) throw new Error("INTENTRY_API_KEY (or OPENAI_API_KEY) is required for openai");
    return new OpenAICompatibleProvider({ baseUrl: env.INTENTRY_BASE_URL ?? "https://api.openai.com/v1", model, apiKey });
  }
  if (kind === "ollama") {
    return new OpenAICompatibleProvider({ baseUrl: env.INTENTRY_BASE_URL ?? "http://localhost:11434/v1", model });
  }
  throw new Error(`unknown INTENTRY_PROVIDER: ${kind}`);
}

/** Extract the first balanced JSON object from model output (handles ``` fences and chatter). */
export function extractJson(text: string): unknown {
  const t = text.replace(/```(?:json)?/gi, "");
  const start = t.indexOf("{");
  if (start < 0) throw new Error("no JSON object in model output");
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i]!;
    if (inStr) {
      if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) return JSON.parse(t.slice(start, i + 1)); }
  }
  throw new Error("unbalanced JSON in model output");
}
