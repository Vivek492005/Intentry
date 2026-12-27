# Intentry for Claude Code: plugin release clip (15 s)

A 15-second clip for the release of Intentry's Claude Code plugin, in the same format as the [teaser](../teaser/README.md): the ledger mark stays locked at the centre while dithered lime-on-ink shots cut on the song's beat.

The story, in order: "Now a plugin for Claude Code", the two install commands and their output, the three parts the plugin brings (prompt hook, MCP server, `/intentry:verify`), the hook adding a rule to a prompt, "silent by default", the always-on token cost, a `/intentry:verify` run, and an end card with the install commands.

## Files

- [clip.html](clip.html): the page; one 1920×1080 canvas.
- [shots.js](shots.js): every shot, the cut list (in song beats) and the sound cues. It started as a copy of [../teaser/shots.js](../teaser/shots.js) and keeps its textures (halftone, dithered 3D ledger, sphere, wave); the story shots are new.
- [mix.mjs](mix.mjs): runs the teaser's mixer on this page's cue list. The song and effects are the teaser's.
- Rendering reuses the launch film's tools in [../film](../film): `browser.mjs`, `render.mjs`, `still.mjs` and `lib.js`.

## Build

Same requirements as the teaser (Node 22+, ffmpeg on `PATH`, Google Chrome, `FILM_TOOLS`), plus the teaser's song in `../teaser/audio/src/136.mp3`.

```sh
export FILM_TOOLS=~/tools/film-render     # PowerShell: $env:FILM_TOOLS = "$HOME\tools\film-render"
cd plugin-clip
node mix.mjs                                                            # audio/final.wav
export FILM_PAGE=$PWD/clip.html           # PowerShell: $env:FILM_PAGE = "$PWD\clip.html"
node ../film/render.mjs --workers 4 --sub 1 --out "$PWD/out/picture.mp4"
ffmpeg -i out/picture.mp4 -i audio/final.wav -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart out/Intentry_plugin_16x9.mp4
node ../film/still.mjs 4.3 out/hook.png                                 # any single frame
```

Set `FILM_PAGE` only after `mix.mjs`: the mixer finds its page by itself, and a `FILM_PAGE` already set wins over that.

## Timing

Same beat map as the teaser (144.652 BPM, beat 0 at 0.2947 s, song from time 0), so the cuts land on the same hits. The install commands type fast (about 0.25 s each) because the end card shows them again for 2.5 seconds.

## Audio and licences

No audio file is in this repo. The song ("Infected Mushroom Vibes" by Alejandro Magaña (A. M.), Mixkit item 136) and the effects are the teaser's; see the [teaser's licence notes](../teaser/README.md#audio-and-licences), which apply here unchanged.

## What the clip claims

Every command and output line is real, taken from installing the plugin with Claude Code 2.1.358 on 2026-12-27:

- `claude plugin marketplace add Vivek492005/Intentry` printed `✔ Successfully added marketplace: intentry (declared in user settings)`; the clip drops the part in brackets.
- `claude plugin install intentry@intentry` printed `✔ Successfully installed plugin: intentry@intentry (scope: user)`; the clip drops the part in brackets.
- The hook output (`Project context to respect (from Intentry):` and the pnpm rule) is the plugin's real output for that prompt, in a test project with that one rule saved.
- "MCP server, 9 tools": the plugin's MCP server listed 9 tools.
- "~23 tokens": `claude plugin details intentry@intentry` estimated the always-on cost at ~23 tokens for version 0.9.1-plugin.1. It is Claude Code's estimate, not a measurement.
- "Silent by default": the hook adds nothing until a project has a `.intentry/` folder or an `intentry.checks.json`.
- `3 passed, 0 violated` is a shortened `intentry verify` summary (the full line also counts errors and skipped checks).
- The clip says "every prompt", not "every commit": the plugin itself does not install a git hook. `/intentry:verify` runs only when you start it.
- "Claude Code" appears as text only; no logos. Fonts: Geist, Geist Mono and Big Shoulders from [../site/fonts](../site/fonts), all under the SIL Open Font License.
