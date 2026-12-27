// mix.mjs: the build reel's soundtrack, from the cue list below (all times in reel seconds).
//   node mix.mjs  -> audio/full.wav (song + effects) and audio/nobgm.wav (effects only, same levels), 48 kHz stereo
// Needs ffmpeg on PATH, the song in audio/src/403.mp3 and the launch film's effects in ../film/audio/src/
// (see README.md; none of them are in git). Pencil sounds and the end-card bass hit are made here from noise and sine.
// Levels: one gain brings the full mix to -14 LUFS; the same gain goes on the effects-only mix, so a song added later
// in an app sits under effects that are as loud as here. A limiter at -2.5 dB keeps the true peak under -1.5 dBTP
// after AAC encoding (check.mjs measures that on the final MP4s).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FPS, FRAMES, SONG_START, CUTS, LOOP_FADE } from "./plan.mjs";

const here = dirname(fileURLToPath(import.meta.url));
process.chdir(here);
const SFX = join(here, "../film/audio/src"), SONG = join(here, "audio/src/403.mp3"), SR = 48000;
const DUR = FRAMES / FPS, fr = (f) => f / FPS;
const IN = (t) => t - 1 / FPS; // the intro's clock starts one frame before frame 0 is shown
const ff = (args) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-nostdin", "-y", ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(r.stderr.slice(-2000));
  return r.stderr;
};
for (const f of [SONG, join(SFX, "sfx-swoosh.mp3"), join(SFX, "sfx-toss.mp3"), join(SFX, "sfx-sparkle.mp3")])
  if (!existsSync(f)) throw new Error(`missing ${f} (see README.md, Audio)`);
mkdirSync("audio", { recursive: true });

// [source, start s, gain]; sources: an effect file, or a sound made below
const cues = [
  ["scribble", IN(0.1), 0.11, 0.75], // the pencil writes "intentry" (intro.js T.write 0.1-0.85 s)
  ["scribble", IN(0.75), 0.09, 0.3], // and underlines it (T.under 0.75-1.05 s)
  ["sfx-toss.mp3", IN(0.6), 0.2], // it lands (T.drop ends 0.6 s)
  ["scrape", IN(2.1), 0.16, 0.85], // it pushes the wall (T.push 2.1-2.95 s)
  ...CUTS.slice(0, -1).map((c) => ["sfx-swoosh.mp3", fr(c) - 0.1, 0.26]), // a soft whoosh into each cut
  ["sub", fr(CUTS[CUTS.length - 1]), 0.9], // the one bass hit: the end card, on the song's own hit
  ["sfx-sparkle.mp3", fr(CUTS[CUTS.length - 1] + 3), 0.16], // the name rises
];

// sounds made here, each a short mono wav
ff(["-f", "lavfi", "-i", `anoisesrc=c=white:a=0.6:d=1:seed=7`, "-af", "bandpass=f=3800:w=2600,tremolo=f=11:d=0.85,afade=t=in:d=0.04,afade=t=out:st=0.6:d=0.4", "-ar", String(SR), "-ac", "1", "audio/scribble.wav"]);
ff(["-f", "lavfi", "-i", `anoisesrc=c=brown:a=0.9:d=1:seed=11`, "-af", "bandpass=f=420:w=500,tremolo=f=6:d=0.4,afade=t=in:d=0.15,afade=t=out:st=0.55:d=0.45", "-ar", String(SR), "-ac", "1", "audio/scrape.wav"]);
ff(["-f", "lavfi", "-i", `aevalsrc='0.9*sin(2*PI*(38*t+22*(1-exp(-t*9))/9))*exp(-t*4.2)':s=${SR}:d=1.4`, "-af", "afade=t=in:d=0.004", "-ac", "1", "audio/sub.wav"]);
const src = (s) => (s.endsWith(".mp3") ? join(SFX, s) : `audio/${s}.wav`);

function build(withSong, out) {
  const ins = [], parts = [];
  if (withSong) {
    ins.push("-i", SONG);
    const fadeAt = fr(LOOP_FADE[0]);
    parts.push(`[0:a]atrim=start=${SONG_START.toFixed(4)}:end=${(SONG_START + DUR).toFixed(4)},asetpts=PTS-STARTPTS,aresample=${SR},` +
      `afade=t=in:d=0.05,afade=t=out:st=${fadeAt.toFixed(3)}:d=${(DUR - fadeAt).toFixed(3)},volume=0.8[song]`);
  }
  const base = ins.length / 2;
  cues.forEach(([s, t, g, len], i) => {
    ins.push("-i", src(s));
    const trim = len ? `atrim=end=${len},` : "";
    parts.push(`[${base + i}:a]${trim}aresample=${SR},aformat=channel_layouts=stereo,volume=${g},adelay=${Math.round(Math.max(0, t) * 1000)}:all=1[c${i}]`);
  });
  const labels = (withSong ? ["[song]"] : []).concat(cues.map((_, i) => `[c${i}]`));
  parts.push(`${labels.join("")}amix=inputs=${labels.length}:normalize=0:duration=longest,apad=whole_dur=${DUR.toFixed(4)},atrim=end=${DUR.toFixed(4)}[m]`);
  ff([...ins, "-filter_complex", parts.join(";"), "-map", "[m]", "-ar", String(SR), "-ac", "2", "-c:a", "pcm_f32le", out]);
}
build(true, "audio/premix.wav");
build(false, "audio/premix-nobgm.wav");

const lufs = (f) => Number(/I:\s+(-?[\d.]+) LUFS/.exec(ff(["-i", f, "-af", "ebur128", "-f", "null", "-"]).split("Summary:").pop())[1]);
let gain = -14 - lufs("audio/premix.wav");
const finish = (a, b) => ff(["-i", a, "-af", `volume=${gain.toFixed(2)}dB,alimiter=limit=0.75:level=0:attack=2:release=60,aresample=${SR}`, "-c:a", "pcm_s24le", b]);
for (let i = 0; i < 4; i++) { // the limiter takes a little off the top, so settle the gain in a few rounds
  finish("audio/premix.wav", "audio/full.wav");
  const miss = -14 - lufs("audio/full.wav");
  if (Math.abs(miss) < 0.1) break;
  gain += miss;
}
finish("audio/premix-nobgm.wav", "audio/nobgm.wav");
console.log(`gain ${gain.toFixed(2)} dB; full ${lufs("audio/full.wav").toFixed(1)} LUFS, effects only ${lufs("audio/nobgm.wav").toFixed(1)} LUFS; ${cues.length} cues`);
