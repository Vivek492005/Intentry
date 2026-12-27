// mix.mjs: build the teaser's soundtrack from the cue list the page itself exposes.
//   node mix.mjs   -> audio/premix.wav, then audio/final.wav (-14 LUFS unless the page says otherwise, 48 kHz stereo)
// Needs ffmpeg on PATH, the song in audio/src/136.mp3 and the launch film's effects in ../film/audio/src/
// (see README.md; none of them are in git). The "glitch" effect is made here from filtered noise.
// Another clip can reuse this mixer: set CLIP_DIR (its folder, where audio/ and out/ go) and CLIP_PAGE
// (its page in that folder), as ../plugin-clip/mix.mjs does. A page may also set FILM.song =
// { file, start, lufs }: its own song (relative to CLIP_DIR), where in that song the film starts (s),
// and the loudness target, as ../reel does. Without it: this folder's 136.mp3 from 0 s at -14 LUFS.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dir = process.env.CLIP_DIR ? resolve(process.env.CLIP_DIR) : here;
process.chdir(dir);
process.env.FILM_PAGE ??= join(dir, process.env.CLIP_PAGE || "teaser.html");
const { openFilm } = await import("../film/browser.mjs");

const SFX = join(here, "../film/audio/src"), SR = 48000;
// -nostdin: without it ffmpeg can sit waiting on an inherited stdin and the script never ends.
const ff = (args) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-nostdin", "-y", ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(r.stderr.slice(-2000));
  return r.stderr;
};

// 1. Cue times straight from the page, so picture and sound share one beat map.
const { browser, newPage } = await openFilm();
const page = await newPage();
const { DUR, cues, song } = await page.evaluate(() => ({ DUR: FILM.DUR, cues: FILM.cues, song: FILM.song || null }));
await browser.close();
const SONG = song?.file ? resolve(dir, song.file) : join(here, "audio/src/136.mp3");
const START = song?.start ?? 0, LUFS = song?.lufs ?? -14;

// 2. The glitch: white noise, band-limited and chopped at 45 Hz, 0.2 s.
mkdirSync("audio", { recursive: true });
if (cues.some((c) => c[0] === "glitch")) ff(["-f", "lavfi", "-i", `anoisesrc=d=0.2:c=white:a=0.7:r=${SR}`, "-af",
  "highpass=f=900,lowpass=f=7500,tremolo=f=45:d=1,afade=t=in:d=0.004,afade=t=out:st=0.06:d=0.14", "-ac", "2", "audio/glitch.wav"]);
const path = (f) => (f === "glitch" ? "audio/glitch.wav" : `${SFX}/${f}`);

// 3. Where each effect is loudest, so its peak (not its file start) lands on the cue.
function peakSeconds(file) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-nostdin", "-i", file, "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"], { maxBuffer: 64 << 20 });
  const s = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  let at = 0, max = 0;
  for (let i = 0; i < s.length; i++) { const a = Math.abs(s[i]); if (a > max) { max = a; at = i; } }
  return at / SR;
}
const files = [...new Set(cues.map((c) => c[0]))];
for (const f of [SONG, ...files.map(path)]) if (!existsSync(f)) throw new Error(`missing ${f} (see README.md)`);
const peaks = Object.fromEntries(files.map((f) => [f, peakSeconds(path(f))]));

// 4. One ffmpeg graph: the song from START, faded out under the end card, plus every effect at its cue.
//    A song cut in mid-groove (START > 0) gets an 80 ms fade-in so it starts without a click.
const fmt = `aformat=sample_fmts=fltp:sample_rates=${SR}:channel_layouts=stereo`;
const trim = START > 0 ? `atrim=start=${START.toFixed(4)}:end=${(START + DUR).toFixed(4)},asetpts=PTS-STARTPTS,afade=t=in:d=0.08`
  : `atrim=end=${DUR.toFixed(4)},asetpts=PTS-STARTPTS`;
const parts = [`[0:a]${fmt},${trim},afade=t=out:st=${(DUR - 1.5).toFixed(3)}:d=1.5,volume=0.8[song]`];
const labels = ["[song]"];
files.forEach((f, fi) => {
  const mine = cues.filter((c) => c[0] === f);
  const outs = mine.map((_, k) => `[s${fi}_${k}]`);
  parts.push(`[${fi + 1}:a]${fmt},asplit=${mine.length}${outs.join("")}`);
  mine.forEach(([, t, gain], k) => {
    const ms = Math.max(0, Math.round((t - peaks[f]) * 1000));
    parts.push(`[s${fi}_${k}]volume=${gain.toFixed(3)},adelay=${ms}|${ms}[e${fi}_${k}]`);
    labels.push(`[e${fi}_${k}]`);
  });
});
parts.push(`${labels.join("")}amix=inputs=${labels.length}:duration=first:normalize=0,atrim=end=${DUR}[mix]`);
ff(["-i", SONG, ...files.flatMap((f) => ["-i", path(f)]), "-filter_complex", parts.join(";"), "-map", "[mix]", "-c:a", "pcm_f32le", "audio/premix.wav"]);

// 5. Two-pass loudness normalisation to LUFS integrated (TP target below -1: linear mode overshoots a little).
const LN = `loudnorm=I=${LUFS}:TP=-1.8:LRA=11`;
const pass1 = ff(["-i", "audio/premix.wav", "-af", `${LN}:print_format=json`, "-f", "null", "-"]);
const m = JSON.parse(pass1.slice(pass1.lastIndexOf("{"), pass1.lastIndexOf("}") + 1));
ff(["-i", "audio/premix.wav", "-af",
  `${LN}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=${SR}`,
  "-ar", String(SR), "-ac", "2", "-c:a", "pcm_s24le", "audio/final.wav"]);

// 6. Report what came out, measured on the file itself.
const check = ff(["-i", "audio/final.wav", "-af", "ebur128=peak=true", "-f", "null", "-"]);
const sum = check.slice(check.lastIndexOf("Summary"));
mkdirSync("out", { recursive: true });
writeFileSync("out/cues.json", JSON.stringify({ DUR, peaks, cues }, null, 1));
console.log(`cues: ${cues.length}; wrote audio/final.wav: ${DUR}s, integrated ${/I:\s+(-?[\d.]+) LUFS/.exec(sum)?.[1]} LUFS, true peak ${/Peak:\s+(-?[\d.]+) dBFS/.exec(sum)?.[1]} dBFS`);
