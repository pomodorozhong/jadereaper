// Tests for the sound gallery's "Copy values": node --test tools/sounds.test.mjs (or npm test).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { SOUNDS, VOICES } from "../src/content.js";
import { soundsJson } from "../src/sounds.js";
import { voicesJson } from "../src/voices.js";

test("Copy values of the untuned sounds is exactly the sounds list in content/game.json", async () => {
	const game = await readFile(
		new URL("../content/game.json", import.meta.url),
		"utf8",
	);
	assert.ok(
		game.includes(`${soundsJson(SOUNDS)},\n${voicesJson(VOICES)}\n}`),
		"soundsJson no longer writes the list the way game.json has it",
	);
});

test("Copy values pastes back as valid JSON with the same recipes", () => {
	const parsed = JSON.parse(`{${soundsJson(SOUNDS)}}`).sounds;
	for (const s of parsed) {
		const { name, ...recipe } = s;
		assert.deepEqual(recipe, SOUNDS[name], name);
	}
});

test("the voices list writes back as valid JSON that validates and generates the same voices", async () => {
	const { generate, validate } = await import("./content.mjs");
	const game = JSON.parse(
		await readFile(new URL("../content/game.json", import.meta.url), "utf8"),
	);
	const voices = {
		hurt: {
			event: "hurt",
			chance: 0.3,
			priority: 2,
			gain: 0.8,
			cooldown: 2,
			delay: 0.15,
			weight: 0,
			clips: ["voice-a.mp3", "voice-b.mp3"],
		},
		"slash heavy+": {
			event: "slash",
			chance: 0.25,
			priority: 1,
			gain: 1,
			cooldown: 3,
			delay: 0,
			weight: 2,
			clips: [],
		},
	};
	game.voices = JSON.parse(`{${voicesJson(voices)}}`).voices;
	assert.deepEqual(validate(game), []);
	const js = generate(game).js;
	const out = JSON.parse(js.match(/export const VOICES = ([\s\S]*?);\n/)[1]);
	assert.deepEqual(out, voices);
	assert.equal(voicesJson({}), '  "voices": []');
});
