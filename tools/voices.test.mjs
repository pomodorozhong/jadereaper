// Tests for the voice-line rules in src/audio.js (decision 0010): node --test tools/voices.test.mjs (or npm test).

import { test } from "node:test";
import assert from "node:assert/strict";
import { pickClip, VOICE_REST, voiceTurn } from "../src/audio.js";

test("with no line playing, any voice may speak", () => {
	assert.equal(voiceTurn(null, 1, 0), "speak");
});

test("while a line plays, only a higher priority speaks, by cutting it off", () => {
	const line = { end: 2, priority: 2 };
	assert.equal(voiceTurn(line, 3, 1), "cut");
	assert.equal(voiceTurn(line, 2, 1), null);
	assert.equal(voiceTurn(line, 1, 1), null);
});

test("after a line ends, the rest keeps equal and lower priorities quiet", () => {
	const line = { end: 2, priority: 2 };
	assert.equal(voiceTurn(line, 2, 2 + VOICE_REST / 2), null);
	assert.equal(voiceTurn(line, 3, 2 + VOICE_REST / 2), "speak");
	assert.equal(voiceTurn(line, 1, 2 + VOICE_REST + 0.01), "speak");
});

test("a line waiting for its delay counts as playing", () => {
	const waiting = { start: 1.2, end: 2, priority: 2 };
	assert.equal(voiceTurn(waiting, 2, 1), null);
	assert.equal(voiceTurn(waiting, 3, 1), "cut");
});

test("a clip that has not loaded is never picked", () => {
	assert.equal(pickClip(["voice-a.mp3", "voice-b.mp3"], null), null);
});
