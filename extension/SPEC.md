# Browser extension build spec (Phase 2, not yet implemented)

Framework: WXT (Vite, MV3) + TypeScript. Test: Playwright (bundled Chromium, `launchPersistentContext`, `--load-extension`, new headless; test the BUILT dist).

## Non-negotiables
- `host_permissions` only for the chat sites we support; **no** `tabs`, **no** `<all_urls>`; optional permissions requested at runtime.
- No remote code, no telemetry by default, CSP `script-src 'self' 'wasm-unsafe-eval'` only if WASM is needed.
- Never auto-send; ghost-text/side-panel only; original prompt always preserved; Esc dismisses; Tab accepts.
- Embeddings (if used) run in an **offscreen document** (service workers are suspended after ~30 s idle; one offscreen doc per extension).

## Adapter contract (one per site)
```ts
interface ChatAdapter {
  id: string; match(url: URL): boolean;
  getComposer(): HTMLElement | null; getText(): string; setText(t: string): void; // insert, never submit
  getMessages(): { role: "user" | "assistant"; text: string }[];
  onAssistantDone(cb: () => void): () => void;
  health(): { ok: boolean; reasons: string[] };
}
```
Selectors are **discovered at build time from the live site** and stored in a config file; never hard-code guesses. Each adapter ships with saved HTML fixtures + contract tests; a weekly canary job checks `health()` against the live page and opens an issue on failure. Fallback: manual-capture mode (user pastes/selects text).

## Acceptance
Adapter contract tests green on fixtures · permissions audit script passes · extension reuses `src/core` unchanged (bundled) · manual QA checklist in `docs/` signed off.
