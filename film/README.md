# Intentry launch film

A 27-second, 1920×1080, 60 fps film about what Intentry does, in two acts:

1. A rushed request ("make the build pass tonight, I don't care how") tempts a coding agent to skip a failing test. Intentry hands the agent the project's rule. The agent fixes the test instead, and the commit passes the checks.
2. A week later a different agent turns `test(` into `it.skip(`. The pre-commit check blocks the commit with Intentry's real output format (`FAIL  [no-loosening] …`, `2 passed, 1 violated, 0 errors, 0 skipped`). The agent puts the test back, adds the real fix, and the commit passes. Four cards then show where Intentry runs: the prompt hook, the MCP server, the pre-commit check and the GitHub Action.

Everything you see is drawn in HTML and CSS in [film.html](film.html). There is no footage and there are no screenshots. The product UI on screen is an illustration, not a recording of a real session.

## How it works

- `window.seek(t)` in [scenes.js](scenes.js) draws the frame for time `t` in seconds. It is a pure function of `t`: no CSS transitions, timers or `requestAnimationFrame`. That is what makes frame-exact rendering possible.
- Act 2 is spliced into the first cut at 9.98 s and is exactly 24 beats long (`ACT0`, `ACTX` in [scenes.js](scenes.js)), so every scene after it keeps its first-cut timing and stays on the beat.
- One beat map drives picture and sound. The song runs at 129.7 BPM and film beat 12 (5.716 s) is the song's drop. `window.FILM` exposes the beat map and cue times; [mix.mjs](mix.mjs) reads them from the page, so the sound effects cannot drift from the picture.
- [render.mjs](render.mjs) opens the page in headless Chrome, takes 8 subframes per output frame and blends them in ffmpeg (`tmix`) for motion blur. `--sub 1` turns the blur off, `FILM_PAGE` points `render.mjs` and `still.mjs` at another page, and `FILM_SIZE` (for example `1080x1920`) sets the frame size; the [teaser](../teaser/README.md) and the [reel](../reel/README.md) use them.

## Rebuild

You need Node 22+, ffmpeg on `PATH`, Google Chrome, and a folder with `playwright-core` and `@fontsource/instrument-serif` installed. That folder is kept out of the repo so the film adds no dependencies to Intentry:

```sh
mkdir -p ~/tools/film-render && cd ~/tools/film-render
npm init -y && npm i playwright-core @fontsource/instrument-serif
export FILM_TOOLS=~/tools/film-render        # PowerShell: $env:FILM_TOOLS = "$HOME\tools\film-render"
```

Then, from this folder:

```sh
node still.mjs 6.3 out/drop.png              # one frame, for checking
node render.mjs --workers 6 --out out/picture.mp4
node mix.mjs                                  # needs the audio files below in audio/src/
ffmpeg -i out/picture.mp4 -i audio/final.wav -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart out/Intentry_16x9.mp4
node poster.mjs 14.0 out/poster.jpg "Watch the 27-second film"   # README poster
```

Set `CHROME` if Chrome is not in its standard place.

## Audio, fonts and licences

The audio files are **not** in this repo, and must not be added. Download them yourself from Mixkit into `audio/src/` under these names:

| File | Mixkit item |
|---|---|
| `song-cat-walk.mp3` | "Cat Walk" by Arulo (music 371) |
| `sfx-type.mp3` | Single key type (2533) |
| `sfx-send.mp3` | Message pop alert (2354) |
| `sfx-toss.mp3` | Explainer video pops whoosh light pop (3005) |
| `sfx-drop.mp3` | Impact of a blow (2150) |
| `sfx-swoosh.mp3` | Fast small sweep transition (166) |
| `sfx-click.mp3` | Mouse click close (1113) |
| `sfx-success.mp3` | Success software tone (2865) |
| `sfx-fill.mp3` | Fast whoosh transition (1490) |
| `sfx-sparkle.mp3` | Fairy magic sparkle (871) |

They are used under the [Mixkit Stock Music Free License and Sound Effects Free License](https://mixkit.co/license/), as read on 2026-12-19. In short: the music may be used in videos on social media and YouTube, but not on TV, radio, CDs or in games; it must not be remixed into a music-only track, claimed as your own, or registered with a rights service such as YouTube Content ID. Check the licence page yourself before you publish.

Fonts: Geist and Geist Mono come from the site (`../site/fonts/`). Instrument Serif is in [fonts/](fonts/) under the SIL Open Font License ([fonts/InstrumentSerif-OFL.txt](fonts/InstrumentSerif-OFL.txt)).

The film's structure, timing and camera moves follow a launch-film playbook the maintainer supplied. No frames or audio from the playbook's reference film are used.
