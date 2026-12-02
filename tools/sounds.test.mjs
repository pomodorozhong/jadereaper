// Tests for the sound gallery's "Copy values": node --test tools/sounds.test.mjs (or npm test).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { SOUNDS } from "../src/content.js";
import { soundsJson } from "../src/sounds.js";

test("Copy values of the untuned sounds is exactly the sounds list in content/game.json", async () => {
	const game = await readFile(
		new URL("../content/game.json", import.meta.url),
		"utf8",
	);
	assert.ok(
		game.includes(`${soundsJson(SOUNDS)}\n}`),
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
