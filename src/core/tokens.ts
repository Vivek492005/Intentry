/**
 * Heuristic token estimate (~4 chars/token for English/code). Intentionally
 * conservative and dependency-free; swap with a real tokenizer if you need exactness.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function truncateToTokens(text: string, maxTokens: number): string {
  const maxChars = Math.max(0, maxTokens * 4);
  if (text.length <= maxChars) return text;
  const head = Math.floor(maxChars * 0.6);
  const tail = Math.max(0, maxChars - head - 20);
  return text.slice(0, head) + "\n...[truncated]...\n" + (tail ? text.slice(-tail) : "");
}
