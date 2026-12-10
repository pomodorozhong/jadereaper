# Decision records

Each file here records one decision about the game's design, the plan, or how the project is built and run: what was decided, why, and what it rules out. They are numbered in the order they were made, starting with [0001](0001-record-design-decisions.md).

## Rules

- **Decisions are made on the issue.** Anyone can raise a choice in a Proposal issue, and the maintainer decides it there by accepting it. The PR that adds the record already has the status `decided` and links that issue; merging it only files the record.
- **Only choices that shape later work need a record,** such as the toolchain, a design pillar or the language of the code generator. A routine accepted proposal does not.
- **Issues and PRs cite decisions from here.** An issue that depends on a design choice links the record that settles it. If no record exists yet, raise the choice on the issue and wait for the maintainer to decide it.
- **The decision in a record does not change once it is on `main`.** To change a decision, add a new record that supersedes the old one, and set the old one's status to `superseded by NNNN`. Two other changes are allowed: adding text at the end under a `## Later notes` heading (additions only, such as a note that a path moved or a later issue refined it), and, with the maintainer's `decision-fix` label on the PR, a small fix such as a typo, a broken link or a renamed path.
- **Each record has its own number.** Two branches that each take the next free number cannot both merge; the one that merges second renumbers its record.
- **Chat is not a decision.** A conclusion from Discord or other chat counts only once the maintainer has agreed to it on an issue and it is recorded here.

## Writing a record

Copy [0000-template.md](0000-template.md) to the next free number, such as `0002-short-name.md`. Keep it to a page; longer reasoning belongs in the issue where it was decided.

The Decisions workflow (`.github/workflows/decisions.yml`, running `tools/decisions.mjs`) checks these rules on every PR that touches this folder, with the PR merged into `main`: it fails when a record that is `decided` or `superseded` on `main` is changed in any other way, deleted or renamed, or when two records share a number. A record that is not on `main` yet can be edited freely. Run `node tools/decisions.mjs --base origin/main` to check a branch locally.

`ROADMAP.md`, and any design document added later, should link the records they rely on instead of restating the decisions.

## Records

| Number | Decision | Status |
| --- | --- | --- |
| [0001](0001-record-design-decisions.md) | Record design decisions in this folder | decided |
| [0002](0002-node-for-tooling.md) | Run the repository's tools on Node, not Python | decided |
| [0003](0003-character-art-pipeline.md) | Trace character art to stroke JSON and bake the boil at load time | decided |
| [0004](0004-serve-the-lightbox-locally.md) | Serve the Lightbox from the local server, and keep it publishable | decided |
| [0005](0005-room-based-action-game.md) | Make the game a room-based action game, not a survivor game | decided |
| [0006](0006-paper-puppets-in-3d.md) | Keep the paper look, and animate the paper puppets in 3D | decided |
| [0007](0007-build-the-wasm-in-ci.md) | Build the wasm in CI, and check the core and the JavaScript on every PR | decided |
| [0008](0008-paper-puppet-art-plan.md) | Paper sheets in 3D, posed in the core, with the traced line art kept | decided |
| [0009](0009-audio-files-for-sounds.md) | Allow short audio files in sounds, as mono MP3 uploaded through the sound gallery | decided |
| [0010](0010-voice-lines.md) | Voice lines: a chance to speak, a few picked clips per event, and one voice at a time | decided |
