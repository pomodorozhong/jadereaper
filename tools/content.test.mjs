// Tests for the content generator: node --test tools/content.test.mjs (or npm test).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
	checkSoundFiles,
	generate,
	parseSoundSources,
	SOUND_LIMITS,
	unusedSoundFiles,
	validate,
} from "./content.mjs";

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
	const sounds = JSON.parse(js.match(/export const SOUNDS = ([\s\S]*?);\n/)[1]);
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

test("a sample layer is valid and gets its defaults filled in", () => {
	const c = copy();
	c.sounds[0].layers.push({
		kind: "sample",
		file: "paper-rip.mp3",
		dur: 0.4,
		gain: 0.5,
	});
	assert.deepEqual(validate(c), []);
	const { js } = generate(c);
	assert.match(
		js,
		/"kind": "sample",\s*"file": "paper-rip.mp3",\s*"delay": 0,\s*"attack": 0,\s*"dur": 0.4,\s*"start": 0,\s*"rate": 1,\s*"gain": 0.5/,
	);
});

test("rejects bad sample layers", () => {
	const c = copy();
	const layer = (o) => ({
		kind: "sample",
		file: "a.mp3",
		dur: 0.2,
		gain: 0.5,
		...o,
	});
	c.sounds[0].layers = [layer({ file: "Rip.wav" })];
	c.sounds[1].layers = [layer({ rate: 0 })];
	c.sounds[2].layers = [layer({ start: -1 })];
	c.sounds[3].layers = [layer({ f0: 400 })];
	c.sounds[4].layers = [{ kind: "sample", dur: 0.2, gain: 0.5 }];
	const problems = validate(c);
	for (const want of [
		'"file" should be a .mp3 name',
		'"rate" should be a number above 0',
		'"start" should be a number above 0',
		'unknown field "f0"',
		'is missing "file"',
	])
		assert.ok(
			problems.some((p) => p.includes(want)),
			`expected a problem with ${want}; got:\n${problems.join("\n")}`,
		);
});

const SOURCES = `# Sound files

| File | License | Source |
| --- | --- | --- |
| \`rip.mp3\` | own | Recorded by the maintainer |
| \`brush.mp3\` | CC0 | https://example.org/brush |
`;

test("reads SOURCES.md rows", () => {
	const rows = parseSoundSources(SOURCES);
	assert.deepEqual([...rows.keys()], ["rip.mp3", "brush.mp3"]);
	assert.deepEqual(rows.get("brush.mp3"), {
		license: "CC0",
		source: "https://example.org/brush",
	});
});

test("the committed sound files pass the file checks", async () => {
	const { readdir, stat } = await import("node:fs/promises");
	const dir = new URL("../assets/sounds/", import.meta.url);
	const files = new Map();
	for (const name of await readdir(dir))
		if (name !== "SOURCES.md")
			files.set(name, (await stat(new URL(name, dir))).size);
	const sources = await readFile(new URL("SOURCES.md", dir), "utf8");
	assert.deepEqual(checkSoundFiles(real, files, sources), []);
});

test("sound files: missing, unlisted, wrong license, too big, wrong type", () => {
	const c = copy();
	c.sounds[0].layers.push({
		kind: "sample",
		file: "gone.mp3",
		dur: 0.2,
		gain: 0.5,
	});
	const big = SOUND_LIMITS.file + 1;
	const files = new Map([
		["rip.mp3", big],
		["brush.mp3", 1000],
		["extra.mp3", 1000],
		["voice.wav", 1000],
	]);
	const problems = checkSoundFiles(
		c,
		files,
		`${SOURCES}| \`gone-too.mp3\` | own | x |\n`.replace(
			"| CC0 |",
			"| CC BY |",
		),
	);
	for (const want of [
		"gone.mp3 does not exist",
		"rip.mp3 is 201 KB, over the 200 KB limit",
		'brush.mp3 has license "CC BY"',
		"extra.mp3 is not listed",
		"voice.wav: only .mp3 files",
		"lists gone-too.mp3, which is not in the folder",
	])
		assert.ok(
			problems.some((p) => p.includes(want)),
			`expected a problem with ${want}; got:\n${problems.join("\n")}`,
		);
	const many = new Map(
		Array.from({ length: 11 }, (_, i) => [`s${i}.mp3`, SOUND_LIMITS.file]),
	);
	const rows = [...many.keys()].map((f) => `| ${f} | own | x |`).join("\n");
	assert.ok(
		checkSoundFiles(copy(), many, rows).some((p) =>
			p.includes("over the 2 MB limit"),
		),
	);
});

test("rejects bad voices", () => {
	const c = copy();
	const clips = (n) => Array.from({ length: n }, (_, i) => `voice-${i}.mp3`);
	c.voices = [
		{ name: "hurt", chance: 1.5, clips: clips(5) },
		{ name: "death", chance: 1, priority: 0, clips: clips(11) },
		{
			name: "win",
			chance: 1,
			weight: "heavy",
			clips: ["voice-a.mp3", "voice-a.mp3"],
		},
		{ name: "slash", chance: 0.2, weight: "huge", clips: ["Shout.wav"] },
		{ name: "no_such_event", chance: 1, clips: [] },
		{ name: "clear", chance: 1, line: 1 },
		{ name: "levelup", chance: 1, delay: 3, clips: [] },
		{ name: "hurt", chance: 1, clips: [] },
	];
	const problems = validate(c);
	for (const want of [
		'"chance" should be a number from 0 to 1',
		'"priority" should be a whole number',
		"has 11 clips; keep the best 10 at most",
		'"weight" only works on slash, shoot, pulse',
		'clip "voice-a.mp3" is listed twice',
		'"weight" should be one of',
		'clip "Shout.wav" should be a .mp3 name',
		'got "no_such_event"',
		'unknown field "line"',
		'needs a "clips" list',
		'duplicate "hurt"',
		'"delay" should be a number of seconds from 0 to 2',
	])
		assert.ok(
			problems.some((p) => p.includes(want)),
			`expected a problem with ${want}; got:\n${problems.join("\n")}`,
		);
});

test("voices are generated by key, with defaults and the weight as a number", () => {
	const c = copy();
	c.voices = [
		{ name: "slash", chance: 0.25, weight: "heavy", clips: ["voice-a.mp3"] },
		{ name: "slash", chance: 0.5, clips: ["voice-b.mp3"] },
	];
	assert.deepEqual(validate(c), []);
	const js = generate(c).js;
	const voices = JSON.parse(js.match(/export const VOICES = ([\s\S]*?);\n/)[1]);
	assert.deepEqual(voices, {
		"slash heavy+": {
			event: "slash",
			chance: 0.25,
			priority: 1,
			gain: 0.8,
			cooldown: 2,
			delay: 0,
			weight: 2,
			clips: ["voice-a.mp3"],
		},
		slash: {
			event: "slash",
			chance: 0.5,
			priority: 1,
			gain: 0.8,
			cooldown: 2,
			delay: 0,
			weight: 0,
			clips: ["voice-b.mp3"],
		},
	});
	c.voices.push({ name: "slash", chance: 1, weight: "light", clips: [] });
	assert.ok(validate(c).some((p) => p.includes('duplicate "slash"')));
});

test("sound files: a voice's missing clip, and files nothing uses", () => {
	const c = copy();
	c.voices = [
		{ name: "hurt", chance: 1, clips: ["voice-a.mp3", "voice-gone.mp3"] },
	];
	c.sounds[0].layers.push({
		kind: "sample",
		file: "rip.mp3",
		dur: 0.2,
		gain: 0.5,
	});
	const files = new Map([
		["voice-a.mp3", 10],
		["rip.mp3", 10],
		["voice-old.mp3", 10],
	]);
	const rows = [...files.keys()].map((f) => `| ${f} | own | x |`).join("\n");
	assert.ok(
		checkSoundFiles(c, files, rows).some((p) =>
			p.includes('voices: "hurt": assets/sounds/voice-gone.mp3 does not exist'),
		),
	);
	assert.deepEqual(unusedSoundFiles(c, files), ["voice-old.mp3"]);
});
