// check.mjs: test the finished reel against its rules and print one line per check (exit 1 if any fails).
//   FILM_TOOLS=<folder with playwright-core> node check.mjs <capture dir>
// 1. sync: both capture passes had the same scroll on every frame, and the tracked element boxes match within 1 px
// 2. banned text: no contact details or prices were on screen in either pass
// 3. cuts: each cut lands within one frame of a kick measured in the song (90-200 Hz onsets), not just a BPM grid
// 4. glitches: no single frame differs from both neighbours while they match each other
// 5. text: every line the compositor draws stays left of x 940, right of x 56 and above y 1600 (Instagram's overlays)
// 6. files: H.264 High, yuv420p, BT.709 tags, 1080x1920, 30 fps; AAC 48 kHz; -14 LUFS (+-0.5) and true peak
//    at or below -1.5 dBTP, measured on the encoded MP4
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FPS, FRAMES, SONG_START, CUTS, LOOP_FADE, SHOTS } from "./plan.mjs";

const here = dirname(fileURLToPath(import.meta.url));
process.chdir(here);
const dir = resolve(process.argv[2] || "");
let failed = 0;
const report = (ok, name, detail) => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}: ${detail}`); };
const run = (cmd, args, binary) => {
  const r = spawnSync(cmd, args, { encoding: binary ? "buffer" : "utf8", maxBuffer: 1 << 30 });
  if (r.status) throw new Error(`${cmd} failed: ${String(r.stderr).slice(-800)}`);
  return r;
};

// 1 + 2
const [A, B] = ["A", "B"].map((v) => JSON.parse(readFileSync(join(dir, `capture-${v}.json`), "utf8")));
let worst = 0, worstF = -1, scrollMiss = 0, banned = [];
A.forEach((a, i) => {
  const b = B[i];
  if (!b || a.f !== b.f || a.scrollY !== b.scrollY) scrollMiss++;
  a.boxes.forEach((x, j) => {
    const y = b?.boxes[j];
    const d = !x !== !y ? Infinity : x ? Math.max(...x.map((v, k) => Math.abs(v - y[k]))) : 0;
    if (d > worst) { worst = d; worstF = a.f; }
  });
  banned.push(...a.banned, ...(b?.banned || []));
});
report(A.length === FRAMES && B.length === FRAMES && scrollMiss === 0 && worst <= 1, "sync",
  `${A.length}/${B.length} frames, scroll mismatches ${scrollMiss}, largest box difference ${worst.toFixed(2)} px${worstF >= 0 ? ` (frame ${worstF})` : ""}`);
report(banned.length === 0, "banned text", banned.length ? [...new Set(banned)].join(" | ") : "none on screen in either pass");

// 3: kick attacks in the song's low band
const SR = 11025, HOP = 0.002;
const raw = run("ffmpeg", ["-v", "error", "-nostdin", "-i", "audio/src/403.mp3", "-ac", "1", "-ar", String(SR), "-af", "highpass=f=90,lowpass=f=200,highpass=f=90,lowpass=f=200", "-f", "f32le", "-"], true).stdout;
const x = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4), n = Math.round(HOP * SR);
const env = Float64Array.from({ length: Math.floor(x.length / n) }, (_, i) => { let s = 0; for (let k = 0; k < n; k++) s += x[i * n + k] ** 2; return Math.sqrt(s / n); });
const kickNear = (t) => { // the loudest hit within a quarter beat; its onset is where it first rises past 20 % of its peak
  let pk = 0, pi = 0;
  for (let i = Math.round((t - 0.115) / HOP); i <= Math.round((t + 0.115) / HOP); i++) if (env[i] > pk) { pk = env[i]; pi = i; }
  let i = pi; while (i > 0 && env[i - 1] > 0.2 * pk) i--;
  return i * HOP;
};
const errs = CUTS.map((c) => { const t = SONG_START + c / FPS; return { c, ms: Math.round((t - kickNear(t)) * 1000) }; });
report(errs.every((e) => Math.abs(e.ms) <= 1000 / FPS), "cuts on kicks", errs.map((e) => `frame ${e.c} ${e.ms >= 0 ? "+" : ""}${e.ms} ms`).join(", ") + " (limit 33 ms)");

// 4: one-frame glitches on the picture, in 90x160 grey
const W = 90, H = 160, pix = run("ffmpeg", ["-v", "error", "-nostdin", "-i", "out/picture.mp4", "-vf", `scale=${W}:${H},format=gray`, "-f", "rawvideo", "-"], true).stdout;
const frames = pix.length / (W * H), fr = (i) => pix.subarray(i * W * H, (i + 1) * W * H);
const diff = (p, q) => { let s = 0; for (let k = 0; k < p.length; k++) s += Math.abs(p[k] - q[k]); return s / p.length; };
const glitches = [];
for (let i = 1; i < frames - 1; i++) {
  const a = diff(fr(i - 1), fr(i)), b = diff(fr(i), fr(i + 1)), c = diff(fr(i - 1), fr(i + 1));
  if (a > 8 && b > 8 && c < Math.min(a, b) / 3) glitches.push(`${i} (${a.toFixed(1)}/${b.toFixed(1)}/${c.toFixed(1)})`);
}
report(frames === FRAMES && glitches.length === 0, "one-frame glitches", `${frames} frames decoded, ${glitches.length ? glitches.join(", ") : "none"}`);

// 5: text placement, measured by the compositor itself
process.env.FILM_PAGE = join(here, "compose.html"); process.env.FILM_SIZE = "1080x1920";
const { openFilm } = await import("../film/browser.mjs");
const o = await openFilm(), p = await o.newPage();
await p.evaluate(([plan, frames]) => { window.PLAN = plan; window.FRAMES = frames; }, [{ FRAMES, CUTS, LOOP_FADE, SHOTS }, pathToFileURL(dir).href]);
const lines = await p.evaluate(() => window.layoutReport());
await o.browser.close();
const bad = lines.filter((l) => l.left < 56 || l.right > 940 || l.y > 1600);
const words = SHOTS.filter((s) => s.caption).map((s) => s.caption.join(" ").replace(/[↑↓]/g, "").trim().split(/\s+/).length);
const accents = SHOTS.filter((s) => s.caption).every((s) => s.accent === null || Number.isInteger(s.accent));
report(bad.length === 0 && Math.max(...words) <= 5 && accents, "text placement",
  `${lines.length} lines, widest right edge ${Math.max(...lines.map((l) => l.right))} px, lowest baseline ${Math.max(...lines.map((l) => l.y))} px, caption words ${words.join("/")}` +
  (bad.length ? `; outside: ${bad.map((l) => l.text).join(" | ")}` : ""));

// 6: the files
for (const file of ["out/reel.mp4", "out/reel-nobgm.mp4"]) {
  const pr = JSON.parse(run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]).stdout);
  const v = pr.streams.find((s) => s.codec_type === "video"), a = pr.streams.find((s) => s.codec_type === "audio");
  const vOk = v.codec_name === "h264" && v.profile === "High" && v.pix_fmt === "yuv420p" && v.width === 1080 && v.height === 1920 &&
    v.r_frame_rate === "30/1" && v.color_space === "bt709" && v.color_primaries === "bt709" && v.color_transfer === "bt709";
  const aOk = a && a.codec_name === "aac" && a.sample_rate === "48000";
  const meas = run("ffmpeg", ["-hide_banner", "-nostdin", "-i", file, "-map", "0:a", "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr.split("Summary:").pop();
  const I = Number(/I:\s+(-?[\d.]+) LUFS/.exec(meas)[1]), TP = Number(/Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(meas)[1]);
  const loudOk = file.endsWith("nobgm.mp4") ? true : Math.abs(I + 14) <= 0.5;
  report(vOk && aOk && loudOk && TP <= -1.5, file,
    `${v.codec_name} ${v.profile} ${v.pix_fmt} ${v.width}x${v.height} ${v.r_frame_rate} ${v.color_space}/${v.color_primaries}/${v.color_transfer}, ` +
    `${a?.codec_name} ${a?.sample_rate} Hz, ${Number(pr.format.duration).toFixed(2)} s, ${I} LUFS, true peak ${TP} dBTP`);
}
console.log(failed ? `${failed} check(s) failed` : "all checks passed");
process.exit(failed ? 1 : 0);
