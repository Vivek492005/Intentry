// finish.mjs: mux the picture with each soundtrack and make the cover.
//   node finish.mjs [<capture dir>]  -> out/reel.mp4, out/reel-nobgm.mp4, out/cover.jpg
// Needs out/picture.mp4 (render.mjs) and audio/full.wav + audio/nobgm.wav (mix.mjs). The cover is frame 340:
// the "works with" step, where the site's colour and the grey build differ most.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
process.chdir(here);
const ff = (args) => { const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-nostdin", "-v", "error", "-y", ...args], { encoding: "utf8" }); if (r.status) throw new Error(r.stderr); };
for (const [wav, out] of [["audio/full.wav", "out/reel.mp4"], ["audio/nobgm.wav", "out/reel-nobgm.mp4"]])
  ff(["-i", "out/picture.mp4", "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-shortest", "-movflags", "+faststart", out]);
ff(["-ss", (340 / 30 + 0.001).toFixed(3), "-i", "out/picture.mp4", "-frames:v", "1", "-q:v", "2", "out/cover.jpg"]);
console.log("wrote out/reel.mp4, out/reel-nobgm.mp4, out/cover.jpg");
