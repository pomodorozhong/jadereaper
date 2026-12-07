// Scene 4: a tabletop under a steep parallel camera (#71). Its shader is scene4.wgsl.
//
// The paper: every puppet is a card shown exactly as drawn. The camera has no perspective, so a card tilted back
// to its pitch looks the same as an upright one stretched by 1 / cos(pitch); the upright one is used, so depth
// against the world is taken at the puppet's feet.
// The camera: orthographic, 52 degrees above the board and turned a little, fixed.
// Movement: playing pieces. A walk is a row of small lifts, each set down with a squash; a roll is one long
// flat slide with the piece tipped over.
// Attacks: the piece rears back and slams forward; the cut sweeps over the board and follows its steps.
// Occlusion: a depth buffer. A prop the player touches is pressed down into the board until the player moves off.
// Ground contact: a base ring under every puppet, and crisp silhouette shadows of puppets and props that climb
// the board's levels.

import { ANIM_PHASE as A, clamp, ease, smooth } from "./kit.js";
import { Mesh, rng } from "./mesh.js";

const STEP = 30;
const PITCH = 0.9;
const YAW = 0.22;
const SQUARE = 64;

/** A playing-piece tree: a round base, a peg and two fat cones. */
function tree(mesh, p) {
	const rand = rng(p.seed * 1e6);
	const s = p.size;
	const turn = rand() * 6;
	mesh.prism(0, 0, 0, 4 * s, 26 * s, 24 * s, 10, [0.3, 0.27, 0.25], 2, turn);
	mesh.prism(0, 0, 4 * s, 40 * s, 7 * s, 6 * s, 6, [0.56, 0.43, 0.32], 0, turn);
	const greens = [
		[0.36, 0.55, 0.45],
		[0.47, 0.66, 0.5],
	];
	for (let k = 0; k < 2; k++)
		mesh.cone(
			0,
			0,
			(30 + k * 38) * s,
			(96 + k * 34) * s,
			(40 - k * 12) * s,
			7,
			greens[k],
			0,
			turn + k,
		);
}

function rock(mesh, p) {
	const rand = rng(p.seed * 1e6);
	const s = p.size;
	mesh.prism(
		0,
		0,
		0,
		3 * s,
		34 * s,
		32 * s,
		10,
		[0.3, 0.27, 0.25],
		2,
		rand() * 6,
	);
	mesh.rock(0, 0, 26 * s, 26 * s, rand, [0.72, 0.69, 0.63], 0, 5, 2);
}

// How near the player's feet must come to a prop to touch it: its base or rock, plus the player's half width.
const reachOf = (p) => 26 * p.size + 10;

export default {
	id: 4,
	name: "Tabletop (orthographic)",
	wgsl: "scene4.wgsl",
	edges: 1,
	terrain: [16, 0.0055, 16, 70],
	// A low sun from the left and the camera's side: long shadows up and to the right.
	light: [-0.6, 0.62, 0.5, 0.5],
	passes: { shadow: true, outline: true, propShadow: true },
	shadowVs: "vs_board_shadow",
	groundStep: 20,
	groundPad: 1300,

	keep(part, _kind, lying) {
		return !(lying && part === this.shadowPart);
	},

	camera(view) {
		const s = view.state;
		const h = view.kit.base.view.h;
		return {
			target: [s[12], 20, s[13]],
			yaw: YAW,
			pitch: PITCH,
			dist: 2400,
			ortho: h * 1.12,
		};
	},

	setup(view, kit) {
		view.kit = kit;
		this.shadowPart = kit.PART.P_GROUND_SHADOW;
		view.tune = [1 / Math.cos(PITCH), 22, SQUARE, 0];
	},

	buildProps(props) {
		const mesh = new Mesh();
		for (const p of props) {
			mesh.begin(p.id, p.x, p.y);
			if (p.kind === "tree") tree(mesh, p);
			else rock(mesh, p);
		}
		return mesh.finish();
	},

	advance(view, dt) {
		const { kit, puppets, props, propState } = view;
		for (const p of puppets) {
			const my = p.my;
			const boss = p.boss;
			const stride = boss ? STEP * 2.4 : STEP;
			let lean = 0;
			let hop = 0;
			let stretch = 0;
			if (p.phase === A.WALK && p.speed > 20) {
				// Lifted and set down, once a step: up fast, down faster, a squash on the board.
				const t = (p.dist / stride) % 1;
				hop = (boss ? 12 : 8) * Math.sin(Math.min(1, t / 0.8) * Math.PI) ** 0.8;
				stretch =
					t > 0.8 ? -0.14 * Math.sin(((t - 0.8) / 0.2) * Math.PI) : 0.05;
				lean = clamp(p.vx / 300, -1, 1) * 0.1;
			} else if (p.phase === A.STARTUP) {
				lean = -p.face * 0.26 * smooth(0, 1, p.k);
				stretch = -0.1 * p.k;
			} else if (p.phase === A.ACTIVE) {
				lean = p.face * 0.34 * (1 - p.k);
				stretch = 0.12 * (1 - p.k);
				hop = 6 * Math.sin(p.k * Math.PI);
			} else if (p.phase === A.RECOVERY) {
				stretch = -0.08 * (1 - p.k);
			} else if (p.phase === A.ROLL) {
				// One long slide, the piece tipped right over on its edge.
				const t = clamp(p.k / 0.68, 0, 1);
				const dir = p.dx < -0.2 ? -1 : p.dx > 0.2 ? 1 : p.face;
				lean = dir * 0.5 * Math.sin(t * Math.PI);
				stretch = -0.22 * Math.sin(t * Math.PI);
			} else if (p.phase === A.STUNNED) {
				lean = 0.1 * Math.sin(view.time * 20);
			}
			// A hit tips the piece along the blow, like a flicked counter.
			if (p.hitAge < 0.3)
				lean += p.hitDx * 0.4 * (1 - p.hitAge / 0.3) * Math.cos(p.hitAge * 30);
			my.lean = dt > 0 ? ease(my.lean ?? 0, lean, 24, dt) : (my.lean ?? lean);
			p.pose.set([my.lean, hop, stretch, 0]);

			// The piece's base: a ring on the board under it, tighter while it is in the air.
			const r = (boss ? 46 : 17) * (1 - hop / 60);
			kit.addPaper(view, p.x, p.y, 0, {
				ground: true,
				hw: r,
				hh: r * 0.92,
				part: kit.PART.P_RING,
				seed: 0.3,
				color:
					p.who === 1
						? [0.2, 0.5, 0.42, 0.75]
						: [0.17, 0.15, 0.13, boss ? 0.6 : 0.45],
			});

			if (p.hitAge < 0.05)
				for (const prop of props)
					if (Math.hypot(prop.x - p.x, prop.y - p.y) < 170)
						propState[prop.id * 4 + 1] = 1;
		}
		// A prop the player touches is pressed down, and springs back when the player moves off.
		const touch = kit.touching(view, reachOf);
		for (const prop of props) {
			const at = prop.id * 4;
			const want = touch[prop.id] > 0.3 ? 1 : 0;
			if (dt > 0) propState[at] = ease(propState[at], want, want ? 14 : 7, dt);
			propState[at + 1] = Math.max(0, propState[at + 1] - dt * 2.5);
		}
	},
};
