// Tests for the content generator: node --test tools/content.test.mjs (or npm test).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { generate, validate } from "./content.mjs";

const real = JSON.parse(
	await readFile(new URL("../content/game.json", import.meta.url), "utf8"),
);
const copy = () => structuredClone(real);

test("the real content is valid and generates all three files", () => {
	assert.deepEqual(validate(real), []);
	const out = generate(real);
	assert.match(out.rust, /pub const SKILLS: \[SkillDef; \d+\]/);
	assert.match(out.js, /export const PART_IDS/);
	assert.match(out.wgsl, /fn isFlat/);
});

test("the committed files are up to date", async () => {
	const out = generate(real);
	for (const [key, path] of [
		["rust", "core/src/content.rs"],
		["js", "src/content.js"],
		["wgsl", "src/content.wgsl"],
	]) {
		assert.equal(
			await readFile(new URL(`../${path}`, import.meta.url), "utf8"),
			out[key],
			`${path} is stale; run ./build.sh`,
		);
	}
});

test("rejects a duplicate name", () => {
	const c = copy();
	c.skills.push({ ...c.skills[0] });
	assert.ok(validate(c).some((p) => p.includes('duplicate name "scythe"')));
	assert.throws(() => generate(c), /duplicate name/);
});

test("rejects a duplicate part id", () => {
	const c = copy();
	c.parts.push({ name: "extra", id: c.parts[0].id });
	assert.ok(validate(c).some((p) => p.includes("duplicate id")));
});

test("rejects a duplicate event", () => {
	const c = copy();
	c.events.push(c.events[0]);
	assert.ok(validate(c).some((p) => p.includes("duplicate name")));
});

test("rejects references to undefined names", () => {
	const c = copy();
	c.kinds[0].moves = ["no_such_move"];
	c.kinds[1].rig = "no_such_rig";
	c.rigs[0].parts[0].part = "no_such_part";
	c.cards[0].target = "no_such_skill";
	const problems = validate(c);
	assert.ok(
		problems.some((p) =>
			p.includes('moves "no_such_move", which is not defined'),
		),
	);
	assert.ok(
		problems.some((p) =>
			p.includes('rigs "no_such_rig", which is not defined'),
		),
	);
	assert.ok(problems.some((p) => p.includes("with a defined part name")));
	assert.ok(
		problems.some((p) =>
			p.includes('"target" should be any, character, roll or a skill name'),
		),
	);
});

test("rejects unknown and missing fields, and bad values", () => {
	const c = copy();
	c.skills[0].speling = 1;
	delete c.skills[1].startup;
	c.skills[2].area = "square";
	c.moves[0].after = { shot: { speed: 1 } };
	const problems = validate(c);
	assert.ok(problems.some((p) => p.includes('unknown field "speling"')));
	assert.ok(problems.some((p) => p.includes('missing "startup"')));
	assert.ok(problems.some((p) => p.includes('"area" should be one of')));
	assert.ok(problems.some((p) => p.includes('"after" should be')));
});

test("every event and menu sound has a recipe, generated with every layer field filled in", async () => {
	const names = real.sounds.map((s) => s.name);
	for (const e of [...real.events, "ui", "confirm"])
		assert.ok(names.includes(e), `no sound for "${e}"`);
	const js = generate(real).js;
	const sounds = JSON.parse(
		js.slice(js.indexOf("export const SOUNDS = ") + 22).replace(/;\s*$/, ""),
	);
	for (const [name, s] of Object.entries(sounds)) {
		assert.ok(s.gap >= 0, name);
		for (const l of s.layers) {
			const keys =
				l.kind === "noise"
					? [
							"kind",
							"filter",
							"delay",
							"attack",
							"dur",
							"f0",
							"f1",
							"q",
							"gain",
						]
					: ["kind", "wave", "delay", "attack", "dur", "f0", "f1", "gain"];
			assert.deepEqual(Object.keys(l), keys, name);
		}
	}
});

test("fills left-out sound fields with their defaults", () => {
	const c = copy();
	c.sounds = [
		{ name: "hit", layers: [{ kind: "tone", dur: 0.1, f0: 440, gain: 0.2 }] },
	];
	assert.deepEqual(validate(c), []);
	const js = generate(c).js;
	assert.match(js, /"gap": 0.02/);
	assert.match(js, /"wave": "sine"/);
	assert.match(js, /"f1": 440/);
});

test("rejects bad sounds", () => {
	const c = copy();
	c.sounds.push({ name: "no_such_event", layers: [] });
	c.sounds.push({ ...c.sounds[0] });
	c.sounds[1].layers[0].filter = "notch";
	c.sounds[1].layers[1].spin = 1;
	c.sounds[2].layers[0].dur = 0;
	c.sounds[3].layers = [];
	c.sounds[4].layers[0].attack = 5;
	c.sounds[5].pitch = [];
	const problems = validate(c);
	for (const want of [
		'got "no_such_event"',
		'duplicate name "hit"',
		'"filter" should be one of',
		'unknown field "spin"',
		'"dur" should be a number above 0',
		'needs a "layers" list',
		'"attack" should be shorter than "dur"',
		'"pitch" should be a list',
	])
		assert.ok(
			problems.some((p) => p.includes(want)),
			`expected a problem with ${want}; got:\n${problems.join("\n")}`,
		);
});
