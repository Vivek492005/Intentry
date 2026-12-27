// render.mjs: render the film at 60 fps with 8 subframes per frame, blended by ffmpeg tmix.
//   FILM_TOOLS=<folder with playwright-core> node render.mjs [--workers 4] [--from 0] [--to 16.2] [--out out/picture.mp4] [--sub 8]
// --sub 1 turns the motion blur off (the teaser's dithered pixels stay crisp that way).
// Each worker owns a browser and a contiguous frame range and pipes PNG subframes straight into ffmpeg,
// so no subframe ever touches the disk. The parts are joined without re-encoding.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openFilm, shot } from "./browser.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const FPS = 60;
const workers = Number(arg("--workers", 4));
const SUB = Number(arg("--sub", 8));
const out = resolve(here, arg("--out", "out/picture.mp4"));
mkdirSync(dirname(out), { recursive: true });

const probe = await openFilm();
const p0 = await probe.newPage();
const DUR = await p0.evaluate(() => window.FILM.DUR);
await probe.browser.close();
const from = Number(arg("--from", 0)), to = Math.min(Number(arg("--to", DUR)), DUR);
const f0 = Math.round(from * FPS), f1 = Math.round(to * FPS);
const per = Math.ceil((f1 - f0) / workers);
const t0 = Date.now();

function ffmpeg(part) {
  const vf = `tmix=frames=${SUB},select='not(mod(n+1\\,${SUB}))',setpts=N/${FPS}/TB,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`;
  return spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "png", "-framerate", String(FPS * SUB), "-i", "-",
    "-vf", vf, "-r", String(FPS), "-c:v", "libx264", "-crf", "16", "-preset", "slow",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", part], { stdio: ["pipe", "inherit", "inherit"] });
}

async function work(k) {
  const a = f0 + k * per, b = Math.min(f1, a + per);
  if (a >= b) return null;
  const part = join(dirname(out), `part-${k}.mp4`);
  const { browser, newPage } = await openFilm();
  const page = await newPage();
  const ff = ffmpeg(part);
  const done = new Promise((res, rej) => ff.on("close", (c) => (c === 0 ? res() : rej(new Error("ffmpeg exit " + c)))));
  for (let f = a; f < b; f++) {
    for (let s = 0; s < SUB; s++) {
      const png = await shot(page, (f + s / SUB) / FPS);
      if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
    }
    if (k === 0 && (f - a) % 30 === 0) console.log(`worker 0: frame ${f - a}/${b - a}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  ff.stdin.end();
  await done;
  await browser.close();
  return part;
}

const parts = (await Promise.all(Array.from({ length: workers }, (_, k) => work(k)))).filter(Boolean);
const list = join(dirname(out), "parts.txt");
writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n") + "\n");
await new Promise((res, rej) => spawn("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", out], { stdio: "inherit" })
  .on("close", (c) => (c === 0 ? res() : rej(new Error("concat failed")))));
for (const p of parts) rmSync(p);
rmSync(list);
console.log(`wrote ${out}: frames ${f0}-${f1}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
