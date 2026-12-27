# Intentry teaser (15 s)

A short hyper-cut teaser. The Intentry ledger mark stays locked at the centre of the frame while everything behind it cuts on the song's 16th notes: halftone and dithered textures, a 3D ledger, the agents Intentry works with, a blocked commit, and the end card with `npm i intentry`.

The style follows a technique seen in other launch videos (one logo held still through very fast cuts, a one-colour dither look). No footage, artwork, copy or music from any other video is used. Every frame is drawn in code on one canvas.

## Files

- [teaser.html](teaser.html): the page; one 1920×1080 canvas.
- [shots.js](shots.js): every shot, the cut list (in song beats) and the sound cues. `window.seek(t)` draws the frame at `t` seconds; nothing is kept between frames.
- [mix.mjs](mix.mjs): builds the soundtrack from the cue list the page exposes. The [plugin release clip](../plugin-clip/README.md) reuses it through `CLIP_DIR` and `CLIP_PAGE`; the [reel](../reel/README.md) also sets `FILM.song` on its page for its own song, start point and loudness.
- Rendering reuses the launch film's tools in [../film](../film): `browser.mjs`, `render.mjs`, `still.mjs` and `lib.js`.

## Build

You need Node 22+, ffmpeg on `PATH`, Google Chrome, and a folder with `playwright-core` (see [../film/README.md](../film/README.md); `FILM_TOOLS` points at it).

```sh
export FILM_TOOLS=~/tools/film-render     # PowerShell: $env:FILM_TOOLS = "$HOME\tools\film-render"
export FILM_PAGE=teaser.html              # PowerShell: $env:FILM_PAGE = "teaser.html"
cd teaser
node mix.mjs                                                            # audio/final.wav
node ../film/render.mjs --workers 4 --sub 1 --out ../teaser/out/picture.mp4
ffmpeg -i out/picture.mp4 -i audio/final.wav -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart out/Intentry_teaser_16x9.mp4
node ../film/still.mjs 4.19 out/fail.png                                # any single frame
```

`--sub 1` turns the motion blur off: blending subframes would smear the dithered pixels into grey.

## Timing

The song is Mixkit's "Infected Mushroom Vibes": 144.652 BPM, beat 0 at 0.2947 s. Both numbers come from a straight-line fit through the track's 23 strongest hits in its first 20 seconds (rms error 1.3 ms). The film starts at song time 0. Each cut is placed on a song beat or 16th note in `shots.js` and then rounded to a 60 fps frame boundary, so no frame mixes two shots.

## Audio and licences

The audio files are **not** in this repo, and must not be added.

| File | Source |
| --- | --- |
| `audio/src/136.mp3` | "Infected Mushroom Vibes" by Alejandro Magaña (A. M.), Mixkit item 136 |
| `../film/audio/src/sfx-*.mp3` | the launch film's sound effects (see [../film/README.md](../film/README.md)) |

`mix.mjs` makes the glitch sound itself from filtered noise.

They are used under the [Mixkit Stock Music Free License and Sound Effects Free License](https://mixkit.co/license/), as read on 2026-12-19. In short: the music may be used in videos on social media and YouTube, without credit, but not on TV, radio, CDs or in games. It must not be remixed into a music-only track, claimed as your own, or registered with a rights service such as YouTube Content ID. Check the licence page yourself before you publish.

## What the teaser claims

- The agent names in the hub are text, not logos. Each one is a real way to use Intentry: Claude Code (hook, plugin and MCP), Cursor and VS Code (MCP), Codex (MCP), Copilot (`intentry export --to copilot`) and AGENTS.md (`intentry export`).
- The FAIL line is a shortened form of real `intentry verify` output for the `no-loosening` check.
- Fonts: Geist, Geist Mono and Big Shoulders from [../site/fonts](../site/fonts), all under the SIL Open Font License.
