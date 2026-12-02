// Tests for the voice-line rules in src/audio.js (decision 0010): node --test tools/voices.test.mjs (or npm test).

import { test } from "node:test";
import assert from "node:assert/strict";
import { pickClip, VOICE_REST, voiceFor, voiceTurn } from "../src/audio.js";
import { parseVoiceKey, voiceKey, voiceRows } from "../src/voices.js";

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

test("a skill event speaks with the heaviest voice the skill reaches", () => {
	const v = (event, weight, clips = ["voice-a.mp3"]) => ({
		event,
		weight,
		clips,
	});
	const voices = {
		slash: v("slash", 0),
		"slash heavy+": v("slash", 2),
		hurt: v("hurt", 0),
	};
	assert.equal(voiceFor(voices, "slash", 0), "slash");
	assert.equal(voiceFor(voices, "slash", 1), "slash");
	assert.equal(voiceFor(voices, "slash", 2), "slash heavy+");
	assert.equal(voiceFor(voices, "hurt", 0), "hurt");
	assert.equal(voiceFor(voices, "shoot", 2), null);
	// A row with no clips yet doesn't take the line from a lighter one.
	voices["slash medium+"] = v("slash", 1, []);
	assert.equal(voiceFor(voices, "slash", 1), "slash");
	// Without a light row, a light skill stays silent.
	delete voices.slash;
	assert.equal(voiceFor(voices, "slash", 0), null);
});

test("voice keys and the gallery's rows", () => {
	assert.equal(voiceKey("slash", 2), "slash heavy+");
	assert.equal(voiceKey("slash", 0), "slash");
	assert.deepEqual(parseVoiceKey("pulse medium+"), {
		event: "pulse",
		weight: 1,
	});
	assert.deepEqual(parseVoiceKey("boss_down"), {
		event: "boss_down",
		weight: 0,
	});
	assert.deepEqual(voiceRows(["hit", "slash", "hurt"]), [
		"hit",
		"slash",
		"slash medium+",
		"slash heavy+",
		"hurt",
	]);
});
