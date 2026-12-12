import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** True when this module is the process entrypoint, even when launched through an npm bin symlink. */
export function isMain(importMetaUrl: string): boolean {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(importMetaUrl));
  } catch {
    return false;
  }
}
