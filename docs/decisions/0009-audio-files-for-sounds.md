# 0009: Allow short audio files in sounds, as mono MP3 uploaded through the sound gallery

- Status: decided
- Date: 2026-12-02
- Issue: #65

## Context

Every sound in the game is synthesized from filtered noise and tones (the `sounds` list in `content/game.json`, played by `src/audio.js`), and the README said "no audio files". Some sounds are hard to synthesize well, such as voices, a real paper rip or a brush stroke. The sound gallery (`?sounds`, #64) already tunes timing and feel against a replayed game scene, so #65 asked for a way to drop a recording into it, line it up with the scene and mix it with synthesized layers. That needed answers to five questions first: the file format, size limits, licensing, whether uploads are converted, and how the local server may write files.

## Decision

- **Audio files are allowed,** as `sample` layers in the `sounds` list, next to `noise` and `tone`. A sample layer names a file in `assets/sounds/` and has a delay, gain, attack, a start point in the file, a length and a playback rate.
- **Format: mono MP3.** Every file in `assets/sounds/` is a `.mp3` with a lowercase name (`a-z`, `0-9` and `-`).
- **Size: at most 200 KB per file and 2 MB for the whole folder.** The content check (`tools/content.mjs`) fails above either.
- **Licensing: only the maintainer's own recordings or CC0 sounds.** `assets/sounds/SOURCES.md` lists every file with its license (`own` or `CC0`) and where it came from. The content check fails on a file that is not listed, or listed with another license.
- **Uploads are converted on save.** The local server runs ffmpeg on each upload: mono, 44.1 kHz, silence trimmed from both ends, loudness evened out (EBU R128, -16 LUFS), MP3 at 80 kbps. A file still over 200 KB after that is refused. ffmpeg is needed only to upload, not to play, build or run CI.
- **The local server gets one write endpoint,** `POST /api/sounds` in `tools/serve.mjs`, which saves into `assets/sounds/` only and appends the file's row to `SOURCES.md`. It listens on 127.0.0.1 only, refuses requests from other origins, never overwrites a file, and picks the file name itself. The Pages site has no server, so there the gallery's upload says it needs `npm start`.
- **The game loads the files it names before playing them.** `src/audio.js` fetches and decodes every file a recipe names when the audio starts, and a sample layer whose file is not ready yet is skipped rather than played late. A missing or broken file fails the content check (missing) and the smoke test (a failed request or a decode error in the console).

## Reasons

- **MP3** is the one format every browser the game targets decodes with `decodeAudioData`. Ogg Opus is smaller per second, but Safari before 17 cannot play it. AAC (`.m4a`) depends on the operating system's decoders in Firefox. Mono at 80 kbps is about 10 KB a second, so a one-second hit costs about 10 KB and the 200 KB limit allows about 20 seconds.
- **200 KB and 2 MB:** the Pages site loads everything over the network before a sound can play, and the whole game today is a few MB. These limits keep the sounds a small share of that, and still fit a set of voice lines.
- **Own or CC0 only, with a list:** the game is public, and attribution licenses (CC BY) would need a credits screen the game does not have. A list checked by CI makes a file's source visible in review, not something to remember.
- **Converting on save** means any recording (a phone's `.m4a`, a `.wav` from a recorder) can be dropped in as it is, and every file comes out at the same format and level, so gains in recipes compare. Saving files as they are was set aside: it would leave format, level and trimming to whoever uploads, and the check could only catch the format.
- **A write endpoint** breaks the "static only" rule of decision [0004](0004-serve-the-lightbox-locally.md) for the Lightbox, but this is the sound gallery, which is published on the Pages site, and the endpoint only adds an upload: everything else in the gallery still works without it. The File System Access API was set aside because it runs only in Chromium, could not run ffmpeg, and would have to be granted the folder each session.

## Consequences

- Uploading a sound needs `npm start` and ffmpeg on the machine (`brew install ffmpeg`). Playing, tuning and CI do not.
- A new file must be committed with its row in `assets/sounds/SOURCES.md`; the gallery writes both. "Copy values" still covers only the recipes.
- The game downloads every file named in the `sounds` list when its audio starts, so each file adds to the first load. Raising the limits needs a new record.
- At ½× or ¼× scene speed in the gallery, sample layers slow down like tape (lower pitch), while synthesized layers keep their pitch.
