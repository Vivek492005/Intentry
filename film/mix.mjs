// mix.mjs: build the soundtrack for the film from the cue times the page itself exposes.
//   node mix.mjs            -> audio/premix.wav, then audio/final.wav (-14 LUFS, -1 dBTP, 48 kHz stereo)
// Needs ffmpeg on PATH and the Mixkit files in audio/src/ (see README.md; they are not in git).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { openFilm } from "./browser.mjs";

const SRC = "audio/src";
const SR = 48000;
// Film beat 12 (the drop) sits on song beat 32 at 15.02 s: song time = film time + SONG_OFFSET.
const SONG_OFFSET = 9.304;

// 1. Cue times straight from the film page, so picture and sound share one beat map.
const { browser, newPage } = await openFilm();
const page = await newPage();
const film = await page.evaluate(() => ({ DUR: FILM.DUR, T: FILM.T, typeTimes: FILM.typeTimes, actCues: FILM.actCues || [] }));
await browser.close();
const { DUR, T } = film;

// 2. Where each effect is loudest, so its peak (not its file start) lands on the cue.
function peakSeconds(file) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"],
    { maxBuffer: 64 << 20 });
  const s = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  let at = 0, max = 0;
  for (let i = 0; i < s.length; i++) { const a = Math.abs(s[i]); if (a > max) { max = a; at = i; } }
  return at / SR;
}

// 3. The cue sheet: [file, film time, gain]. Typing uses every visible character, softly,
//    with a small fixed variation so it does not sound like a machine gun.
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const cues = [];
film.typeTimes.forEach((t, i) => { if (t > 0.02) cues.push(["sfx-type.mp3", t, 0.16 + 0.08 * hash(i)]); });
cues.push(["sfx-send.mp3", T.send, 0.55]);
T.toss.forEach((t, i) => cues.push(["sfx-toss.mp3", t, 0.42 + 0.04 * i]));
cues.push(["sfx-drop.mp3", T.drop, 0.85]);
cues.push(["sfx-swoosh.mp3", T.strip, 0.45]);
cues.push(["sfx-click.mp3", T.click, 0.6]);
cues.push(["sfx-success.mp3", T.ok, 0.5]);
cues.push(["sfx-fill.mp3", T.fill, 0.5]);
cues.push(["sfx-sparkle.mp3", T.end, 0.45]);
// act 2 (the blocked commit and the four surfaces) brings its own cue list from the page
for (const c of film.actCues) cues.push(c);
for (const [, t] of cues) if (!Number.isFinite(t)) throw new Error("a cue time is missing from FILM.T: " + JSON.stringify(Object.keys(T)));

const files = [...new Set(cues.map((c) => c[0]))];
for (const f of ["song-cat-walk.mp3", ...files]) if (!existsSync(`${SRC}/${f}`)) throw new Error(`missing ${SRC}/${f} (see README.md)`);
const peaks = Object.fromEntries(files.map((f) => [f, peakSeconds(`${SRC}/${f}`)]));

// 4. One ffmpeg graph: song (trimmed, faded) + every effect delayed to its cue.
const inputs = ["-i", `${SRC}/song-cat-walk.mp3`, ...files.flatMap((f) => ["-i", `${SRC}/${f}`])];
const fmt = `aformat=sample_fmts=fltp:sample_rates=${SR}:channel_layouts=stereo`;
const parts = [
  `[0:a]${fmt},atrim=start=${SONG_OFFSET}:end=${(SONG_OFFSET + DUR).toFixed(4)},asetpts=PTS-STARTPTS,` +
  `afade=t=in:d=0.04,afade=t=out:st=${(DUR - 1.9).toFixed(3)}:d=1.9,volume=0.78[song]`,
];
const labels = ["[song]"];
files.forEach((f, fi) => {
  const mine = cues.filter((c) => c[0] === f);
  const outs = mine.map((_, k) => `[s${fi}_${k}]`);
  parts.push(`[${fi + 1}:a]${fmt},asplit=${mine.length}${outs.join("")}`);
  mine.forEach(([, t, g], k) => {
    const ms = Math.max(0, Math.round((t - peaks[f]) * 1000));
    parts.push(`[s${fi}_${k}]volume=${g.toFixed(3)},adelay=${ms}|${ms}[e${fi}_${k}]`);
    labels.push(`[e${fi}_${k}]`);
  });
});
parts.push(`${labels.join("")}amix=inputs=${labels.length}:duration=first:normalize=0,atrim=end=${DUR}[mix]`);

mkdirSync("audio", { recursive: true });
const ff = (args) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-y", ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(r.stderr.slice(-2000));
  return r.stderr;
};
ff([...inputs, "-filter_complex", parts.join(";"), "-map", "[mix]", "-c:a", "pcm_f32le", "audio/premix.wav"]);

// 5. Two-pass loudness normalisation to -14 LUFS integrated, -1 dBTP.
// TP is set below -1 because linear loudnorm on a 16 s clip overshoots its own target by a few tenths.
const LN = "loudnorm=I=-14:TP=-1.8:LRA=11";
const pass1 = ff(["-i", "audio/premix.wav", "-af", `${LN}:print_format=json`, "-f", "null", "-"]);
const m = JSON.parse(pass1.slice(pass1.lastIndexOf("{"), pass1.lastIndexOf("}") + 1));
ff(["-i", "audio/premix.wav", "-af",
  `${LN}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=${SR}`,
  "-ar", String(SR), "-ac", "2", "-c:a", "pcm_s24le", "audio/final.wav"]);

// 6. Report what came out, measured on the file itself.
const check = ff(["-i", "audio/final.wav", "-af", "ebur128=peak=true", "-f", "null", "-"]);
const I = /I:\s+(-?[\d.]+) LUFS/.exec(check.slice(check.lastIndexOf("Summary")))?.[1];
const TP = /Peak:\s+(-?[\d.]+) dBFS/.exec(check.slice(check.lastIndexOf("Summary")))?.[1];
writeFileSync("out/cues.json", JSON.stringify({ SONG_OFFSET, DUR, peaks, cues }, null, 1));
console.log(`cues: ${cues.length} (${film.typeTimes.length} typed chars), effect peaks: ${JSON.stringify(Object.fromEntries(Object.entries(peaks).map(([k, v]) => [k, +v.toFixed(3)])))}`);
console.log(`wrote audio/final.wav: ${DUR}s, integrated ${I} LUFS, true peak ${TP} dBFS`);
