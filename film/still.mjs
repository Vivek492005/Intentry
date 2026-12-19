// still.mjs: render single frames.  node still.mjs <t> <out.png> [<t> <out.png> ...]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { openFilm, shot } from "./browser.mjs";

const args = process.argv.slice(2);
if (args.length < 2 || args.length % 2) { console.error("usage: node still.mjs <t> <out.png> [...]"); process.exit(2); }
const { browser, newPage } = await openFilm();
const page = await newPage();
for (let i = 0; i < args.length; i += 2) {
  const t = Number(args[i]), out = args[i + 1];
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, await shot(page, t));
  console.log(`wrote ${out} (t=${t})`);
}
await browser.close();
