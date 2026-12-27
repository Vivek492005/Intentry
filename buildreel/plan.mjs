// plan.mjs: the reel's one source of timing, shared by capture.mjs, compose.html (through plan.json) and mix.mjs.
//
// Music: Mixkit "G Eazy NBA type" by Arulo (item 403), 129.99 BPM half-time trap. Kick attacks were measured in
// the 90-200 Hz band (see README.md). The drop's first kick is at 14.752 s in the song; reel beat 8 sits on it, so
// the reel starts SONG_START seconds into the song and the beat drops on the cut from the intro to the hero.
// Target cut beats were 8, 16, 22, 28, 36; each cut was moved to the nearest real kick within one beat, and
// CUTS below are those kicks as frames (rounded, so every cut is within half a frame of its kick).
export const FPS = 30;
export const BPM = 129.99;
export const SPB = 60 / BPM;
// Kick onsets: where the song's 90-200 Hz envelope (2 ms RMS) first rises past 20 % of the hit's peak, the same
// measurement check.mjs makes. The drop's first kick is reel beat 8.
export const KICKS = [14.806, 18.508, 21.048, 23.826, 27.758];
export const SONG_START = KICKS[0] - 8 * SPB; // 11.1134 s
export const FRAMES = Math.round(44 * SPB * FPS); // 609 frames, 20.30 s
export const CUTS = KICKS.map((k) => Math.round((k - SONG_START) * FPS)); // [111, 222, 298, 381, 499]
export const LOOP_FADE = [Math.round(42 * SPB * FPS), FRAMES - 1]; // end card crossfades into frame 0

// Captions (5 words or fewer, one accent word) and the tech label under each. Every claim was checked against
// the site's source: site/intro.js (SVG pencil posed from JS), site/assets/scene.js (getContext("2d"), a
// pointermove listener), site/main.js (scene.setStage(p) from scroll, setWorks(i), the gallery's translate3d).
export const SHOTS = [
  { caption: ["what you see ↑", "the build ↓"], accent: null, label: "SVG pencil · posed from JS" },
  { caption: ["sketch drawn", "live", "in canvas"], accent: 1, label: "canvas 2D · pointermove" },
  { caption: ["scroll", "redraws the sketch"], accent: 0, label: "scrollY → scene.setStage(p)" },
  { caption: ["scroll steps", "through", "surfaces"], accent: 2, label: "position: sticky · setWorks(i)" },
  { caption: ["cards slide in", "sideways"], accent: 1, label: "sticky pin · translate3d(x)" },
  { caption: null, accent: null, label: null }, // end card
];

const ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));
const mix = (a, b, t) => a + (b - a) * t;
const path = (pts, t) => { // piecewise eased path through [x, y] points
  const n = pts.length - 1, s = Math.min(n - 1e-9, Math.max(0, t * n)), i = Math.floor(s), u = ease(s - i);
  return [mix(pts[i][0], pts[i + 1][0], u), mix(pts[i][1], pts[i + 1][1], u)];
};

// The capture sequence, in virtual frames of 1000/30 ms. "pre" segments run the page (scroll, mouse, clock) but
// keep no frames, so a section's entrance has started before its first kept frame and no cut shows a half-built page.
// Scroll is in CSS px at a 1440x1174 viewport; mouse is in viewport CSS px.
const PARK = [720, 1160];
export const SEGMENTS = [
  { shot: 0, kind: "capture", frames: CUTS[0], scroll: () => 0, mouse: () => PARK },
  { shot: 1, kind: "capture", frames: CUTS[1] - CUTS[0],
    scroll: (t) => (t < 0.54 ? 0 : 820 * ease((t - 0.54) / 0.46)),
    mouse: (t) => path([[260, 640], [1150, 520], [1250, 760], [1120, 900]], t) },
  { shot: 2, kind: "pre", frames: 12, scroll: (t) => mix(1100, 1300, t), mouse: () => [1200, 640] },
  { shot: 2, kind: "capture", frames: CUTS[2] - CUTS[1], scroll: (t) => mix(1300, 3650, ease(t)), mouse: (t) => path([[1200, 640], [1100, 560]], t) },
  { shot: 3, kind: "pre", frames: 12, scroll: (t) => mix(7050, 7250, t), mouse: () => [900, 700] },
  { shot: 3, kind: "capture", frames: CUTS[3] - CUTS[2], scroll: (t) => mix(7250, 10850, ease(t)), mouse: () => [900, 700] },
  { shot: 4, kind: "pre", frames: 12, scroll: (t) => mix(11960, 12160, t), mouse: () => [720, 700] },
  { shot: 4, kind: "capture", frames: CUTS[4] - CUTS[3], scroll: (t) => mix(12160, 17700, ease(t)), mouse: () => [720, 700] },
  { shot: 5, kind: "pre", frames: 20, scroll: () => 1e6, mouse: () => [260, 900] }, // 1e6: the page bottom
  { shot: 5, kind: "capture", frames: FRAMES - CUTS[4], scroll: () => 1e6, mouse: (t) => path([[260, 900], [1180, 880], [700, 900]], t) },
];
