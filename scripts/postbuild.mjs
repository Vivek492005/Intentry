// Makes bin files executable and ensures shebangs exist.
import { readFileSync, writeFileSync, chmodSync, existsSync } from "node:fs";
for (const f of ["dist/cli.js", "dist/mcp.js", "dist/hook.js"]) {
  if (!existsSync(f)) throw new Error(`missing build output: ${f}`);
  let s = readFileSync(f, "utf8");
  if (!s.startsWith("#!")) s = "#!/usr/bin/env node\n" + s;
  writeFileSync(f, s);
  chmodSync(f, 0o755);
}
console.log("postbuild ok");
