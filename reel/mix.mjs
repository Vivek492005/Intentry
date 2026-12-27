// mix.mjs: the reel's soundtrack. The teaser's mixer does the work with this page's cue list and its
// FILM.song (the reel's own lo-fi song in audio/src/766.mp3, from SONG_START, at -16 LUFS);
// it writes audio/final.wav and out/cues.json in this folder.
//   node mix.mjs
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

process.env.CLIP_DIR = dirname(fileURLToPath(import.meta.url));
process.env.CLIP_PAGE = "reel.html";
await import("../teaser/mix.mjs");
