// mix.mjs: the reel's soundtrack. The teaser's mixer does the work (same song, same effects);
// it reads this page's cue list and writes audio/final.wav and out/cues.json in this folder.
//   node mix.mjs
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

process.env.CLIP_DIR = dirname(fileURLToPath(import.meta.url));
process.env.CLIP_PAGE = "reel.html";
await import("../teaser/mix.mjs");
