import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AbConfig } from "./core/index.js";

/** The A/B test config lives next to the store, outside the ledger, so turning it off never needs a ledger write. */
export const abPathFor = (storePath: string) => join(dirname(storePath), "ab.json");

export function readAb(storePath: string): AbConfig | undefined {
  try {
    const p = abPathFor(storePath);
    if (!existsSync(p)) return undefined;
    const j = JSON.parse(readFileSync(p, "utf8"));
    return j?.version === 1 && typeof j.share === "number" && typeof j.startedAt === "string" ? (j as AbConfig) : undefined;
  } catch { return undefined; }
}

export function writeAb(storePath: string, cfg: AbConfig): void {
  const p = abPathFor(storePath);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
}
