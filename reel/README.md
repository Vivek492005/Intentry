# Intentry for Claude Code: POV reel (9:16, 15 s)

A vertical reel for the Claude Code plugin release, in the "POV" meme format: captions in cream boxes at the top, the story in cards below, and small zoom punches on the beat. It has its own calm lo-fi song and soft effects; the teaser's psytrance track was too aggressive for this format.

The story: you told your agent "never skip a failing test" three sessions ago, and that session dissolves. Today the agent types `it.skip(...)` and the screen shakes. Then Intentry's hook hands the rule back with the next prompt, and the agent fixes the test instead. `/intentry:verify` passes, the two install commands run, and the end card shows how to install.

## Files

- [reel.html](reel.html): the page; one 1080×1920 canvas.
- [shots.js](shots.js): the scenes, captions and sound cues. `window.seek(t)` draws the frame at `t` seconds.
- [mix.mjs](mix.mjs): runs the [teaser](../teaser/README.md)'s mixer on this page's cue list and `FILM.song` (the reel's song, where in it the reel starts, and the -16 LUFS target).
- Rendering reuses [../film](../film) (`browser.mjs`, `render.mjs`, `still.mjs`, `lib.js`). `FILM_SIZE=1080x1920` gives them the vertical frame.

## Build

Same requirements as the teaser, plus the reel's song in `audio/src/766.mp3` (Mixkit item 766, from `https://assets.mixkit.co/music/766/766.mp3`).

```sh
export FILM_TOOLS=~/tools/film-render     # PowerShell: $env:FILM_TOOLS = "$HOME\tools\film-render"
cd reel
node mix.mjs                                                            # audio/final.wav
export FILM_PAGE=$PWD/reel.html FILM_SIZE=1080x1920
node ../film/render.mjs --workers 4 --sub 1 --out "$PWD/out/picture.mp4"
ffmpeg -i out/picture.mp4 -i audio/final.wav -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart out/Intentry_reel_9x16.mp4
node ../film/still.mjs 2.95 out/skip.png                                # any single frame
```

Set `FILM_PAGE` only after `mix.mjs` (a `FILM_PAGE` already set wins over the mixer's own page).

## Layout

Everything that matters sits between y = 280 and y = 1650, away from the bottom of the frame, where reel apps put the caption, the account name and the buttons. Captions are at least 56 px, so they read on a phone without sound.

## Beat map

The song is Mixkit's "Lo-Fi 04" by Lily J: 75.622 BPM, from a straight-line fit through about 200 beats (rms error 23 ms, loose as lo-fi drums are). The groove comes in on a downbeat at 9.02 s, song beat 11. The reel's grid runs in the song's eighth notes (`SPB = 60 / 151.244` in `shots.js`), and grid 0 is song beat 13, so the reel starts 10.33 s into the song and the end card (grid 28) lands on a downbeat. Measured on the mix, the song's beats sit within about ±35 ms of the grid.

## Audio and licences

No audio file is in this repo. The song is "Lo-Fi 04" by Lily J (Mixkit item 766); the effects are the launch film's, at about half the teaser's levels, and the skip gets one light pop instead of a glitch and an impact. The mix is normalised to -16 LUFS. The [teaser's licence notes](../teaser/README.md#audio-and-licences) (Mixkit Stock Music and Sound Effects Free Licenses) apply to this song too. Reel apps offer their own licensed music inside the app; that music can't be put into this file.

## What the reel claims

- The agent's two chat lines ("Understood. I'll keep that in mind." and "Got it: no skipping. I fixed the race in login.test.ts instead.") are a dramatization, not a recorded session.
- The hook card uses the real hook output format (`Project context to respect (from Intentry):` then `- [constraint] ...`), line-wrapped to fit.
- The PASS lines and `3 passed, 0 violated` follow real `intentry verify` output, shortened (the full summary also counts errors and skipped checks).
- The install commands are real. Their output lines are shortened from `✔ Successfully added marketplace: intentry (declared in user settings)` and `✔ Successfully installed plugin: intentry@intentry (scope: user)`.
- "Claude Code" appears as text only; no logos. Fonts: Geist, Geist Mono and Big Shoulders (SIL Open Font License); the skull and check-mark emoji come from the system's emoji font at render time.
