# Intentry for Claude Code: POV reel (9:16, 15 s)

A vertical reel for the Claude Code plugin release, in the "POV" meme format: captions in cream boxes at the top, the story in cards below, and small zoom punches on the song's strong hits.

The story: you told your agent "never skip a failing test" three sessions ago, and that session dissolves. Today the agent types `it.skip(...)` and the screen shakes. Then Intentry's hook hands the rule back with the next prompt, and the agent fixes the test instead. `/intentry:verify` passes, the two install commands run, and the end card shows how to install.

## Files

- [reel.html](reel.html): the page; one 1080×1920 canvas.
- [shots.js](shots.js): the scenes, captions and sound cues. `window.seek(t)` draws the frame at `t` seconds.
- [mix.mjs](mix.mjs): runs the teaser's mixer on this page's cue list (same song and effects as the [teaser](../teaser/README.md)).
- Rendering reuses [../film](../film) (`browser.mjs`, `render.mjs`, `still.mjs`, `lib.js`). `FILM_SIZE=1080x1920` gives them the vertical frame.

## Build

Same requirements as the teaser, plus the teaser's song in `../teaser/audio/src/136.mp3`.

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

## Audio and licences

No audio file is in this repo. The song ("Infected Mushroom Vibes" by Alejandro Magaña (A. M.), Mixkit item 136) and the effects are the teaser's; the [teaser's licence notes](../teaser/README.md#audio-and-licences) apply unchanged. Reel apps offer their own licensed music inside the app; that music can't be put into this file.

## What the reel claims

- The agent's two chat lines ("Understood. I'll keep that in mind." and "Got it: no skipping. I fixed the race in login.test.ts instead.") are a dramatization, not a recorded session.
- The hook card uses the real hook output format (`Project context to respect (from Intentry):` then `- [constraint] ...`), line-wrapped to fit.
- The PASS lines and `3 passed, 0 violated` follow real `intentry verify` output, shortened (the full summary also counts errors and skipped checks).
- The install commands are real. Their output lines are shortened from `✔ Successfully added marketplace: intentry (declared in user settings)` and `✔ Successfully installed plugin: intentry@intentry (scope: user)`.
- "Claude Code" appears as text only; no logos. Fonts: Geist, Geist Mono and Big Shoulders (SIL Open Font License); the skull and check-mark emoji come from the system's emoji font at render time.
