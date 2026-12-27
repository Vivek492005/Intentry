# Build reel: the site on top, its build below (9:16, 20 s)

A split-screen "build reveal" of the Intentry website. The top half is the live site at https://vivek492005.github.io/Intentry/; the bottom half is the same page at the same moment, drawn as a wireframe. Both halves are captured from the live site in headless Chrome. Nothing is redrawn or generated: only the seam band in the middle and the end card are drawn by `compose.html`.

- 1080×1920, 30 fps, 609 frames (20.30 s); the last two beats fade into frame 0, so it loops.
- Top half: y 0–880. Seam band (labels and captions): y 880–1040. Bottom half: y 1040–1920.
- Deliverables (in `out/`, not in git): `reel.mp4` (song and effects), `reel-nobgm.mp4` (effects only, for adding a song inside an app), `cover.jpg`.

## Rules this reel keeps

Adapted from a reel spec for another site; the parts that only made sense there (hiding sales buttons and contact details) became a check that none are on screen.

1. **Real footage only.** Both halves come from the live site (`capture.mjs`). The wireframe is the same page with a stylesheet that changes paint only: a grey filter on the root, outlines on blocks, crossed boxes in place of pictures, a dot grid, and class-and-size tags on the biggest visible blocks. It is a view of the page, not design files.
2. **Frame-locked halves.** Two capture passes with the same virtual clock, mouse path and scroll. `check.mjs` compares tracked element boxes on every frame (limit 1 px).
3. **Captions match the code.** Five words or fewer, one accent word at most. Each tech label was checked against the source: `site/intro.js` (an SVG pencil posed from JS), `site/assets/scene.js` (`getContext("2d")`, a `pointermove` listener), `site/main.js` (`scene.setStage(p)` from scroll, `setWorks(i)` inside a `position: sticky` pin, the gallery's `translate3d`).
4. **Cuts on real kicks.** Within one frame of a kick measured in the song's 90–200 Hz band, not just a BPM grid.
5. **Readable on a phone.** Every line of text stays between x 56 and x 940 and above y 1600, clear of Instagram's right 140 px and bottom 320 px.
6. **No contact details or prices on screen.** Checked in both passes on every frame.
7. **End card.** "INTENTRY", the site's own line ("Write the rule once. Check every diff against it."), `npm i intentry`, and "BUILT WITH AI-ASSISTED DEVELOPMENT".

## Shots and beat map

The song is Mixkit's "G Eazy NBA Type" by Arulo (item 403): 129.99 BPM half-time trap. Kick onsets are measured where the song's 90–200 Hz envelope (2 ms RMS) first rises past 20 % of the hit's peak. The drop's first kick is at 14.806 s, which is reel beat 8, so the reel starts 11.113 s into the song (`SONG_START` in `plan.mjs`). One beat is 13.85 frames.

| Shot | Frames | What it shows | Caption | Cut lands on the kick at (song) |
|---|---|---|---|---|
| 1 | 0–110 | The opening: the pencil writes the name and pushes the wall off | what you see ↑ the build ↓ | – |
| 2 | 111–221 | The hero sketch, drawn in a canvas, following the mouse | sketch drawn **live** in canvas | 14.806 s |
| 3 | 222–297 | Scrolling the story redraws the sketch | **scroll** redraws the sketch | 18.508 s |
| 4 | 298–380 | The pinned "Works with" screen stepping through four tools | scroll steps through **surfaces** | 21.048 s |
| 5 | 381–498 | The feature gallery sliding sideways | cards slide in **sideways** | 23.826 s |
| 6 | 499–608 | The end of the page, then the end card; frames 582–608 fade into frame 0 | – | 27.758 s |

Shot targets were whole beats (8, 16, 22, 28, 36); each cut moved to the strongest kick within a beat of its target, so cuts 3 and 4 sit off the beat grid on the song's syncopated kicks. An earlier draft placed the kicks 35–76 ms too early (read off a beat grid, not the onsets); `check.mjs` caught it.

## How to rebuild

Needs Node 20+, ffmpeg on PATH, Chrome, and `playwright-core` installed somewhere (`npm install --prefix <folder> playwright-core`; set `FILM_TOOLS` to that folder). Audio files are not in git (see below).

```
node capture.mjs <frames dir> --view A    # the site      (about 20 min; run both at once)
node capture.mjs <frames dir> --view B    # the wireframe
node render.mjs <frames dir>              # out/picture.mp4 (H.264 High, yuv420p, BT.709)
node mix.mjs                              # audio/full.wav, audio/nobgm.wav
node finish.mjs                           # out/reel.mp4, out/reel-nobgm.mp4, out/cover.jpg
node check.mjs <frames dir>               # every rule above, one line each
```

`node render.mjs <frames dir> --stills 0,340` writes single frames to `out/stills/` for a quick look.

The capture is deterministic because Playwright's fake clock is paused before the page loads and then moves exactly 1000/30 ms per frame; CSS animations are paused and set to that clock; `Math.random` is seeded. The opening plays because the URL carries `?intro`.

## Audio and licences

No audio file is in this repo. Put the song in `audio/src/403.mp3` (from `https://assets.mixkit.co/music/403/403.mp3`); the effects are the launch film's, in `../film/audio/src/` (see `../film/README.md`). The pencil scribble, the push scrape and the end-card bass hit are made in `mix.mjs` from noise and a sine sweep. The full mix is normalised to -14 LUFS with a limiter at -2.5 dB; the effects-only mix gets the same gain, so it is quieter on its own.

The song and effects are under the Mixkit Stock Music Free License and Sound Effects Free License (read 2026-12-19): free to use in videos, including on social media, without credit; not to be sold or redistributed as music on its own, remixed into a music-only track, or registered with a content-ID service. See the [teaser's notes](../teaser/README.md#audio-and-licences).

Fonts: Geist, Geist Mono and Big Shoulders (SIL Open Font License), from `../site/fonts/`.
