# 0010: Voice lines: a chance to speak, a few picked clips per event, and one voice at a time

- Status: decided
- Date: 2026-12-02
- Issue: none yet. The maintainer decided this directly, in the session that built it.

## Context

The team has collected a voice pack in the clip gallery (`jipandan-clip-gallary`): 268 short clips of the team's own voices, cut from their stream recordings and tagged by use case, such as 受傷 (hurt), 失敗 (fail), 攻擊 (attack) and 贏啦/獎勵 (win or reward). These clips are not made to play on every event: a voice on every hit would be tiring. And one moment has many clips that could play, from 12 attack shouts to 61 fail lines. Sample layers from decision [0009](0009-audio-files-for-sounds.md) play one file on every play, so they cannot do this.

## Decision

- **A `voices` list in `content/game.json`,** next to `sounds`. Each entry is named after an event and has a `chance` to speak (0 to 1), a `priority`, a `gain`, a `cooldown` (the shortest time between two lines of this entry), a `delay` (how long after the event the line starts, from 0 to 2 s, so it can land after the impact sound) and its `clips`, files in `assets/sounds/`. A skill event can have one entry per `weight` (none, `medium` or `heavy`), shown in the sound gallery as the rows "slash", "slash medium+" and "slash heavy+": the core sends a skill's weight as the value of its `slash`, `shoot` and `pulse` events, and the heaviest entry with clips that the skill reaches speaks, so a cleave can shout differently from a scythe swing. The event's synthesized sound still plays every time; the voice line is on top of it.
- **Each line picks one clip at random,** never the same one twice in a row.
- **One voice at a time, by priority.** While a line plays, an event with a higher priority cuts it off and speaks; one with the same or a lower priority stays silent. After a line ends, nothing speaks for a short rest (`VOICE_REST` in `src/audio.js`, 0.4 s), unless it has a higher priority than the line that just ended.
- **5 to 10 clips per entry, inside decision 0009's limits.** The best few clips are picked rather than shipping every clip of a use case: the content check fails above 10 clips, and the voice clips share `assets/sounds/` and its 2 MB with the sound samples. The sound gallery (`?sounds`) guides the picking: for the selected event it lists the clip gallery's clips of the matching use case to audition and add, counts the picks against 5 to 10, and shows the folder against 2 MB.
- **Clips are converted like any upload** (0009: mono MP3, 80 kbps, trimmed, evened out) and are listed in `assets/sounds/SOURCES.md`, with the clip gallery's file as the source. A clip already imported is reused, so two entries can share it.
- **The team's own recordings count as `own`.** Decision 0009 allowed the maintainer's own recordings; this widens `own` to recordings of the team's voices, which the team agrees to ship. A clip with another game's audio audible behind the voice is not picked, and the gallery says so while picking.

## Reasons

- **A separate list, not fields on sample layers:** voice rules work across events (one voice at a time, priority), which a single sound's layers cannot know about. Keeping voices apart also keeps the recipes' "always plays" meaning.
- **Priority instead of skipping or overlapping:** overlapping lines are hard to understand, and plain skipping lets a minor line (an attack shout) silence the most important one (dying).
- **Picking the best few instead of raising the limit:** the maintainer chose quality over count, so the first load stays small. Every clip of the four use cases would be about 2.2 MB even converted.
- **Importing from the clip gallery through the local server:** the clips already live there with their use cases, so the gallery can list the right candidates for an event instead of making the maintainer upload files one by one. The clip gallery's folder is found next to this repository's checkout, or set with `CLIP_GALLERY`.

## Consequences

- Picking voice lines needs `npm start`, ffmpeg and a checkout of the clip gallery. Playing and CI do not.
- A file in `assets/sounds/` that no sound or voice uses fails `node tools/content.mjs --check` (CI), so clips tried and dropped while picking must be deleted before committing; `./build.sh` only warns about them.
- "Copy values" in `?sounds` copies the `sounds` and `voices` lists together.
- More use cases (角色待機 for idling, 教學/對話 for a tutorial) need events or systems the game does not have yet.
