// render.mjs: compose the captured frames into the reel's picture (1080x1920, 30 fps, H.264 High, BT.709).
//   FILM_TOOLS=<folder with playwright-core> node render.mjs <capture dir> [--out out/picture.mp4] [--workers 3] [--stills 0,111,560]
// --stills writes PNGs of those frames to out/stills instead of a video.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FRAMES, CUTS, LOOP_FADE, SHOTS } from "./plan.mjs";

const here = dirname(fileURLToPath(import.meta.url));
process.env.FILM_PAGE = join(here, "compose.html");
process.env.FILM_SIZE = "1080x1920";
const { openFilm, shot } = await import("../film/browser.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const dir = resolve(process.argv[2] || ""); if (!process.argv[2]) { console.error("usage: node render.mjs <capture dir> ..."); process.exit(2); }
const PLAN = { FRAMES, CUTS, LOOP_FADE, SHOTS };
const FPS = 30;

async function page(open) {
  const p = await open.newPage();
  await p.evaluate(([plan, frames]) => { window.PLAN = plan; window.FRAMES = frames; }, [PLAN, pathToFileURL(dir).href]);
  return p;
}

const stills = arg("--stills", "");
if (stills) {
  const o = await openFilm(), p = await page(o);
  mkdirSync(join(here, "out/stills"), { recursive: true });
  for (const f of stills.split(",").map(Number)) { writeFileSync(join(here, `out/stills/${String(f).padStart(4, "0")}.png`), await shot(p, f)); console.log("still", f); }
  await o.browser.close();
  process.exit(0);
}

const out = resolve(here, arg("--out", "out/picture.mp4")), workers = Number(arg("--workers", 3));
mkdirSync(dirname(out), { recursive: true });
const per = Math.ceil(FRAMES / workers), t0 = Date.now();
const ff = (part) => spawn("ffmpeg", ["-v", "error", "-nostdin", "-y", "-f", "image2pipe", "-c:v", "png", "-framerate", String(FPS), "-i", "-",
  "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv",
  "-c:v", "libx264", "-profile:v", "high", "-crf", "15", "-preset", "slow", "-x264-params", "colorprim=bt709:transfer=bt709:colormatrix=bt709",
  "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", part], { stdio: ["pipe", "inherit", "inherit"] });

async function work(k) {
  const a = k * per, b = Math.min(FRAMES, a + per);
  if (a >= b) return null;
  const part = join(dirname(out), `part-${k}.mp4`), o = await openFilm(), p = await page(o), enc = ff(part);
  for (let f = a; f < b; f++) {
    const png = await shot(p, f);
    if (!enc.stdin.write(png)) await new Promise((r) => enc.stdin.once("drain", r));
    if ((f - a) % 60 === 0) console.log(`worker ${k}: frame ${f} (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  enc.stdin.end();
  await new Promise((r, j) => enc.on("close", (c) => (c ? j(new Error("ffmpeg " + c)) : r())));
  await o.browser.close();
  return part;
}
const parts = (await Promise.all([...Array(workers).keys()].map(work))).filter(Boolean);
const list = join(dirname(out), "parts.txt");
writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"));
await new Promise((r, j) => spawn("ffmpeg", ["-v", "error", "-nostdin", "-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", out], { stdio: "inherit" })
  .on("close", (c) => (c ? j(new Error("concat " + c)) : r())));
for (const p of [...parts, list]) rmSync(p);
console.log(`wrote ${out}: ${FRAMES} frames in ${Math.round((Date.now() - t0) / 1000)} s`);
