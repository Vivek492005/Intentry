import { readFileSync } from "node:fs";

/** Single source of truth: package.json (one level above both src/ and dist/). */
export const VERSION: string = (() => {
  try { return JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version ?? "0.0.0"; }
  catch { return "0.0.0"; }
})();
