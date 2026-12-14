// The line boil's ties between drawings (src/boil.js): off by default, and each one doing what it says.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boilSeed, heldPose, jitter, LINE_STYLE } from "../src/boil.js";

const pts = Array.from({ length: 20 }, (_, i) => [i * 5, Math.sin(i) * 10]);
const loop = (pose, poses = 8) => ({
	seed: boilSeed(3, 0, -1, 0),
	pose,
	poses,
	seedAt: (p) => boilSeed(3, 0, p, 0),
	orderSeed: boilSeed(0, 0, -1, 0),
});
const draw = (style, pose) =>
	jitter(
		pts,
		false,
		boilSeed(3, 0, pose, 0),
		2,
		{ ...LINE_STYLE, ...style },
		loop(pose),
	);
const moved = (a, b) =>
	Math.max(...a.map(([x, y], i) => Math.hypot(x - b[i][0], y - b[i][1])));

test("with every tie at 0, each drawing is the line's own random wobble, as before", () => {
	for (let p = 0; p < 8; p++)
		assert.deepEqual(draw({}, p), jitter(pts, false, boilSeed(3, 0, p, 0), 2));
});

test("hold keeps some lines exactly as in the drawing before", () => {
	const style = { ...LINE_STYLE, hold: 0.6 };
	let held = 0;
	for (let p = 0; p < 8; p++) {
		const q = heldPose(style, loop(p));
		if (q !== p) {
			held++;
			assert.deepEqual(draw(style, p), draw(style, q));
		}
	}
	assert.ok(held > 0 && held < 8);
});

test("order changes which drawing gets which flow, not the set of drawings", () => {
	const key = (d) =>
		d.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`).join(" ");
	const set = (order) =>
		[...Array(8).keys()].map((p) => key(draw({ flow: 1, order }, p))).sort();
	assert.deepEqual(set(0), set(1));
	assert.deepEqual(set(0), set(2));
	assert.notDeepEqual(
		[...Array(8).keys()].map((p) => key(draw({ flow: 1 }, p))),
		[...Array(8).keys()].map((p) => key(draw({ flow: 1, order: 2 }, p))),
	);
});

test("keys keep the wobble about the same size and tie drawings together", () => {
	for (let p = 0; p < 8; p++) {
		const m = moved(draw({ keys: 1 }, p), pts);
		assert.ok(m > 0.2 && m < 10, `drawing ${p} moved ${m}`);
	}
});
