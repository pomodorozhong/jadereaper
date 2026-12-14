// Bake hand-traced characters (assets/characters/<name>.json, exported by the Lightbox) into part images.
//
// assets/characters.json maps a part name from PART_IDS to a part of a character, or to null to hide that
// part. Add "mirror": true to a mapping whose drawing faces left, since the core draws every puppet facing
// right. Each mapped part is drawn with Canvas2D in its character's boil poses (BOIL), each stroke with its own
// seeded wobble per pose, as the Lightbox's boil step shows it. The renderer packs the poses into the atlas and the
// core steps through them at the character's rate.
//
// The drawing is fitted into the box the core draws the part in, keeping its proportions and standing on the
// box's bottom edge, because the shader stretches an image to fill that box. Strokes are drawn BAKE.lineWidth world
// units wide, not at the width traced from the photo, so every character has the same line on screen.

/** Bake settings. The ?debug panel changes them at run time and re-bakes. */
export const BAKE = {
	// Tuned by the maintainer in the ?debug panel.
	lineWidth: 0.8, // every traced stroke, in world units, whatever the drawing's own scale
	texels: 6, // atlas pixels per world unit, so every character is equally sharp
};
import {
	boilSeed,
	curveThrough,
	heldPose,
	jitter,
	LINE_STYLE,
	rng,
} from "./boil.js";

/** The line boil a character gets unless BOIL gives it its own numbers. The rest are LINE_STYLE in boil.js. */
export const BOIL_DEFAULT = {
	amp: 0.25, // how far a stroke wobbles between poses, in world units
	fill: 0.6, // how far the paper and ink fills wobble, as a share of amp
	width: 0, // how much each stroke's width changes between poses (0.5: half as wide to half as wide again)
	fps: 4, // poses per second
	poses: 8, // poses per part, 1 (no boil) to 8
	variant: 0, // picks another set of random poses with the same numbers
	...LINE_STYLE,
};
/**
 * Each character's own line boil, by its file name in assets/characters/; only the numbers that differ from
 * BOIL_DEFAULT. Tuned by the maintainer in the boil gallery (?boil), whose "Copy values" gives this block.
 */
export const BOIL = {
	"normal-jipandan": {
		fps: 6,
		shift: 0.7,
		wave: 0.6,
		waveMin: 2,
		waveMax: 300,
		flow: 1,
		order: 2,
	},
	mon1: {
		fps: 6,
		shift: 0.7,
		wave: 0.6,
		waveMin: 2,
		waveMax: 300,
		flow: 1,
		order: 2,
	},
	mon2: {
		fps: 6,
		shift: 0.7,
		wave: 0.6,
		waveMin: 2,
		waveMax: 300,
		flow: 1,
		order: 2,
	},
	mon3: {
		fps: 6,
		shift: 0.7,
		wave: 0.6,
		waveMin: 2,
		waveMax: 300,
		flow: 1,
		order: 2,
	},
};
/** The traced characters and the parts each one draws, from assets/characters.json, for the boil gallery. */
export async function tracedCharacters() {
	const res = await fetch("assets/characters.json", { cache: "no-cache" });
	const manifest = res.ok ? await res.json() : {};
	const out = {};
	for (const [name, ref] of Object.entries(manifest)) {
		if (!ref) continue;
		out[ref.character] ??= [];
		out[ref.character].push(name);
	}
	return out;
}
/** One character's full boil settings. */
export const boilOf = (character, boil = BOIL) => ({
	...BOIL_DEFAULT,
	...boil[character],
});

const INK = "#2b2622";
const PAPER = "#fffdf6";

/** Width and height, in world units, of the box the core draws each part in at size 1 (core/src/game.rs and defs.rs). */
const BOX = {
	player_body: [80, 80],
	scythe: [40, 68],
	blot: [48, 48],
	wisp: [50, 42],
	brute: [60, 60],
	elite: [104, 104],
};

/**
 * How big each character is drawn. The ?debug panel changes them; the core scales its boxes by the same amount
 * (jr_set_draw_scale, in SIZE_ORDER), and the bake follows, so the line stays the same width on screen.
 */
// Tuned by the maintainer in the ?debug panel.
export const SIZE = { player: 1.35, blot: 1.85, wisp: 1, brute: 1, elite: 1 };
/** The core's order for jr_set_draw_scale: the player, then the enemy kinds. */
export const SIZE_ORDER = ["player", "blot", "wisp", "brute", "elite"];
/** Which character a part belongs to, for its size. */
const OWNER = {
	player_body: "player",
	player_head: "player",
	scythe: "player",
};

/** The box a part is baked for, at its character's size. */
function boxOf(name) {
	const [w, h] = BOX[name] ?? [64, 64];
	const s = SIZE[OWNER[name] ?? name] ?? 1;
	return [w * s, h * s];
}

/** Trace a smooth curve through the points onto the canvas path, as the Lightbox draws it. */
function curve(ctx, p, closed) {
	const { start, line, segs } = curveThrough(p, closed);
	ctx.moveTo(...start);
	if (line) {
		ctx.lineTo(...line);
		return;
	}
	for (const sg of segs) ctx.bezierCurveTo(...sg);
	if (closed) ctx.closePath();
}

function bounds(part, margin) {
	let x0 = Infinity,
		y0 = Infinity,
		x1 = -Infinity,
		y1 = -Infinity;
	for (const l of [
		...part.paper,
		...part.solid,
		...part.strokes.map((s) => s.pts),
	]) {
		for (const [x, y] of l) {
			x0 = Math.min(x0, x);
			y0 = Math.min(y0, y);
			x1 = Math.max(x1, x);
			y1 = Math.max(y1, y);
		}
	}
	return [x0 - margin, y0 - margin, x1 + margin, y1 + margin];
}

/** Draw one pose of a part into a new canvas shaped like its box. */
function bakePose(part, pi, pose, [boxW, boxH], bake, boil, mirror = false) {
	// Fit in two passes: the margin for the line and the boil depends on the scale, which depends on the margin.
	let world = 1,
		lineW = part.width,
		amp = 0.9,
		box;
	for (let k = 0; k < 2; k++) {
		const [x0, y0, x1, y1] = bounds(part, lineW / 2 + amp * 2);
		const w = x1 - x0,
			h = y1 - y0;
		// The box in drawing units: big enough for the drawing, with the drawing on its bottom edge, centred.
		const bw = Math.max(w, (h * boxW) / boxH);
		world = boxW / bw;
		lineW = bake.lineWidth / world;
		amp = boil.amp / world;
		box = { x0, y0, w, h, bw, bh: (bw * boxH) / boxW };
	}
	const s = world * bake.texels;
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(boxW * bake.texels);
	canvas.height = Math.round(boxH * bake.texels);
	const ctx = canvas.getContext("2d");
	// Mirrored about the box's middle, where the drawing is centred.
	const tx = ((box.bw - box.w) / 2 - box.x0) * s;
	ctx.setTransform(
		mirror ? -s : s,
		0,
		0,
		s,
		mirror ? canvas.width - tx : tx,
		(box.bh - box.h - box.y0) * s,
	);
	// Variant 0 is the boil the game always had; each other variant shifts every seed to new poses.
	const v = boil.variant * 8;
	const seed = (kind, i) => boilSeed(kind, i, pose + v, pi);
	// What ties the drawings together (see LINE_STYLE): a seed per line shared by every drawing, this drawing's
	// place in the cycle, and the line's own seed in any drawing.
	const loop = (kind, i) => ({
		seed: boilSeed(kind, i, -1 - v, pi),
		pose,
		poses: boil.poses,
		seedAt: (p) => boilSeed(kind, i, p + v, pi),
		orderSeed: boilSeed(0, 0, -1 - v, pi),
	});
	const line = (l, closed, kind, i, a) =>
		jitter(l, closed, seed(kind, i), a, boil, loop(kind, i));

	ctx.beginPath();
	part.paper.forEach((l, i) => {
		curve(ctx, line(l, true, 1, i, amp * boil.fill), true);
	});
	ctx.fillStyle = PAPER;
	ctx.fill("evenodd");
	ctx.beginPath();
	part.solid.forEach((l, i) => {
		curve(ctx, line(l, true, 2, i, amp * boil.fill), true);
	});
	ctx.fillStyle = INK;
	ctx.fill("evenodd");
	ctx.strokeStyle = INK;
	ctx.lineCap = ctx.lineJoin = "round";
	part.strokes.forEach((st, i) => {
		ctx.lineWidth = boil.width
			? lineW *
				Math.max(
					0.1,
					1 +
						boil.width *
							(rng(loop(4, i).seedAt(heldPose(boil, loop(3, i))))() * 2 - 1),
				)
			: lineW;
		ctx.beginPath();
		curve(ctx, line(st.pts, st.closed, 3, i, amp), st.closed);
		ctx.stroke();
	});
	return canvas;
}

/**
 * Load assets/characters.json and bake every mapped part.
 * @param {Record<string, number>} partIds part name to part id
 * @param {typeof BAKE} bake bake settings
 * @param {typeof BOIL} boil each character's line boil, as in BOIL
 * @param {string} [only] bake only this character's parts (the boil gallery's close-up)
 * @returns {Promise<{id: number, name: string, character?: string, fps?: number,
 *   poses: (HTMLCanvasElement|null)[]}[]>} null poses hide the part
 */
export async function bakeCharacters(partIds, bake = BAKE, boil = BOIL, only) {
	let manifest = {};
	try {
		const res = await fetch("assets/characters.json", { cache: "no-cache" });
		if (res.ok) manifest = await res.json();
	} catch {
		return [];
	}
	const chars = {};
	const out = [];
	for (const [name, ref] of Object.entries(manifest)) {
		if (!(name in partIds) || (only && ref?.character !== only)) continue;
		if (!ref) {
			out.push({ id: partIds[name], name, poses: null });
			continue;
		}
		try {
			chars[ref.character] ??= fetch(
				`assets/characters/${ref.character}.json`,
				{ cache: "no-cache" },
			).then((r) => r.json());
			const ch = await chars[ref.character];
			const pi = ch.parts.findIndex((p) => p.id === ref.part);
			if (pi < 0) throw new Error(`no part "${ref.part}"`);
			const style = boilOf(ref.character, boil);
			const poses = [];
			for (let k = 0; k < style.poses; k++)
				poses.push(
					bakePose(
						ch.parts[pi],
						pi,
						k,
						boxOf(name),
						bake,
						style,
						ref.mirror === true,
					),
				);
			out.push({
				id: partIds[name],
				name,
				character: ref.character,
				fps: style.fps,
				poses,
			});
		} catch (err) {
			console.warn(
				`Could not bake "${name}" from character "${ref.character}"`,
				err,
			);
		}
	}
	return out;
}
