// Scene 5: a paper world with paper actors (#71). Its shader is scene5.wgsl.
//
// The paper: everything is a flat sheet with no thickness, and the sheets are solid to each other (the paper
// writes depth), so a puppet and a tree cut each other off exactly where they cross.
// The camera: perspective, a little off to the left.
// Movement: the puppet turns about the vertical to head where it goes, its sides curl back in the air, and its
// roll is a glide: it tips flat and skims like a thrown card.
// Attacks: it bows away to wind up and snaps flat-on to strike; the cut is a ribbon whipped through the air.
// Props: trees are stage flats, rocks are folded tents. A cut through a tree folds it over at a crease, a blow
// crumples a rock, and both shed shreds. They stay broken until the room is left. Looks only: nothing collides.
// Occlusion: the depth buffer. A flat the player touches turns edge-on.
// Ground contact: crisp shadows of every sheet and prop, thrown on the stacked paper of the ground.

import { ANIM_PHASE as A, clamp, ease, smooth } from "./kit.js";
import { Mesh, rng } from "./mesh.js";

const STEP = 30;
const WHITE = [0.96, 0.94, 0.88];
const CREASE = 34;

/** A flat cut-out in a standing sheet: a fan over a convex outline of [across, up] points, `z` in front of it. */
function cut(mesh, turn, pts, z, color, material = 0) {
	const c = Math.cos(turn);
	const s = Math.sin(turn);
	const w = pts.map(([u, y]) => [c * u - s * z, y, s * u + c * z]);
	for (let k = 1; k < w.length - 1; k++)
		mesh.tri(w[0], w[k], w[k + 1], color, material);
}

/** The same outline a little larger and just behind: the white margin, and the paper's white back. */
function backing(mesh, turn, pts, z, grow) {
	const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
	const my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
	const big = pts.map(([u, y]) => {
		const d = Math.hypot(u - mx, y - my) || 1;
		return [u + ((u - mx) / d) * grow, y + ((y - my) / d) * grow];
	});
	cut(mesh, turn, big, z - 0.7, WHITE, 1);
}

/** A stage flat of a tree: trunk and three tiers, each its own layer of paper, and a folded stand behind. */
function tree(mesh, p) {
	const rand = rng(p.seed * 1e6);
	const s = p.size;
	const turn = (rand() - 0.5) * 0.5;
	const bark = [0.55, 0.42, 0.32];
	const crease = CREASE * s;
	const lower = [
		[-6 * s, 0],
		[6 * s, 0],
		[5.6 * s, crease],
		[-5.6 * s, crease],
	];
	const upper = [
		[-5.6 * s, crease],
		[5.6 * s, crease],
		[5 * s, 52 * s],
		[-5 * s, 52 * s],
	];
	backing(mesh, turn, lower, 0, 2.5);
	cut(mesh, turn, lower, 0, bark);
	backing(mesh, turn, upper, 0, 2.5);
	cut(mesh, turn, upper, 0, bark);
	const greens = [
		[0.3, 0.5, 0.42],
		[0.4, 0.6, 0.46],
		[0.52, 0.7, 0.52],
	];
	for (let k = 0; k < 3; k++) {
		const y0 = (36 + k * 34) * s;
		const w = (46 - k * 10) * s;
		const lean = (rand() - 0.5) * 8 * s;
		const tier = [
			[-w, y0],
			[w, y0],
			[lean, y0 + (64 - k * 6) * s],
		];
		const z = 1.6 * (k + 1);
		backing(mesh, turn, tier, z, 3.5);
		cut(mesh, turn, tier, z, greens[k]);
	}
	// The stand: a triangle of the same paper folded back at a right angle.
	cut(
		mesh,
		turn + Math.PI / 2,
		[
			[0, 0],
			[24 * s, 0],
			[0, 30 * s],
		],
		0,
		WHITE,
		1,
	);
}

/** A rock: one sheet folded into a tent along its ridge. */
function rock(mesh, p) {
	const rand = rng(p.seed * 1e6);
	const s = p.size;
	const turn = (rand() - 0.5) * 1.2;
	const c = Math.cos(turn);
	const sn = Math.sin(turn);
	const at = (u, y, z) => [c * u - sn * z, y, sn * u + c * z];
	const r = 30 * s;
	const h = (20 + 8 * rand()) * s;
	const d = 15 * s;
	const a = -0.5 * r + 6 * rand() * s;
	const b = 0.6 * r - 6 * rand() * s;
	const grey = [0.66, 0.64, 0.6];
	const front = [at(-r, 0, d), at(r, 0, d), at(b, h, 0), at(a, h, 0)];
	const rear = [at(r, 0, -d), at(-r, 0, -d), at(a, h, 0), at(b, h, 0)];
	for (const [f, col] of [
		[front, grey],
		[rear, [0.56, 0.55, 0.53]],
	]) {
		mesh.tri(f[0], f[1], f[2], col);
		mesh.tri(f[0], f[2], f[3], col);
	}
}

// How near the player's feet must come to a prop to touch it: its trunk or rock, plus the player's half width.
const reachOf = (p) => (p.kind === "tree" ? 6 : 24) * p.size + 14;

export default {
	id: 5,
	name: "Paper world",
	wgsl: "scene5.wgsl",
	edges: 0,
	terrain: [12, 0.006, 9, 60],
	light: [-0.5, 0.74, 0.45, 0.5],
	passes: { shadow: true, outline: false, propShadow: true, sheetDepth: true },
	groundStep: 24,

	keep(part, _kind, lying) {
		return !(lying && part === this.shadowPart);
	},

	camera(view) {
		const s = view.state;
		const h = view.kit.base.view.h;
		const fov = 0.55;
		return {
			target: [s[12], 30, s[13] + 16],
			yaw: -0.13,
			pitch: 0.62,
			fov,
			dist: (h * 0.98) / (2 * Math.tan(fov / 2)),
		};
	},

	setup(view, kit) {
		view.kit = kit;
		this.shadowPart = kit.PART.P_GROUND_SHADOW;
		view.tune = [1.4, 26, 0, 0];
		view.shreds = [];
		view.broken = new Map();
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

	enterRoom(view) {
		view.shreds = [];
		view.broken = new Map();
	},

	/** Break a prop: a tree folds over away from `from`, a rock crumples; both shed shreds. */
	breakProp(view, prop, from) {
		if (view.broken.has(prop.id)) return;
		view.broken.set(prop.id, 0);
		const tree = prop.kind === "tree";
		const away = prop.y - from.y >= 0 ? 1 : -1;
		view.propState[prop.id * 4 + 2] = tree ? CREASE * prop.size * away : 0;
		const top = tree ? 130 * prop.size : 20 * prop.size;
		const low = tree ? CREASE * prop.size : 4;
		for (let k = 0; k < (tree ? 12 : 6); k++)
			view.shreds.push({
				x: prop.x + (Math.random() - 0.5) * 50 * prop.size,
				y: prop.y + (Math.random() - 0.5) * 10,
				up: low + Math.random() * (top - low) * 0.6,
				vx: (prop.x - from.x) * 0.6 + (Math.random() - 0.5) * 160,
				vy: (prop.y - from.y) * 0.6 + (Math.random() - 0.5) * 100,
				vup: 60 + Math.random() * 120,
				spin: (Math.random() - 0.5) * 14,
				rot: Math.random() * 6,
				life: 0.9,
				size: 4 + Math.random() * 5,
				seed: Math.random(),
				color: tree
					? [0.36 + Math.random() * 0.16, 0.6, 0.46, 1]
					: [0.66, 0.64, 0.6, 1],
			});
	},

	advance(view, dt) {
		const { kit, puppets, props, propState } = view;
		for (const p of puppets) {
			const my = p.my;
			const stride = p.boss ? STEP * 2.4 : STEP;
			let yaw = 0;
			let hop = 0;
			let curl = 0;
			let tip = 0;
			if (p.phase === A.WALK && p.speed > 20) {
				// Head where it goes, and let the air it moves through curl its sides back.
				const phase = (p.dist / stride) * Math.PI;
				yaw = clamp(p.vx / 260, -1, 1) * 0.5 + Math.sin(phase) * 0.1;
				curl =
					0.28 * clamp(p.speed / 260, 0, 1) +
					0.08 * Math.sin(view.time * 9 + p.index);
				hop = Math.abs(Math.sin(phase)) * 3;
				tip = clamp(-p.vy / 300, -1, 1) * 0.12;
			} else if (p.phase === A.STARTUP) {
				// Bow away from the blow to come.
				yaw = -p.dx * 0.4 * smooth(0, 1, p.k);
				curl = -0.5 * smooth(0, 1, p.k);
				tip = 0.2 * p.k;
			} else if (p.phase === A.ACTIVE) {
				yaw = p.dx * 0.6 * (1 - p.k);
				curl = 0.6 * (1 - p.k);
				tip = -0.45 * (1 - p.k);
				hop = 4 * Math.sin(p.k * Math.PI);
			} else if (p.phase === A.RECOVERY) {
				curl = 0.3 * (1 - p.k) * Math.sin(p.phaseT * 30);
			} else if (p.phase === A.ROLL) {
				// A glide: tip flat towards where it is going and skim like a thrown card. It turns towards its way
				// as it takes off and back to face front before it lands, so it comes out of the roll as it went in.
				const t = clamp(p.k / 0.68, 0, 1);
				const flat = 1.2 * Math.sin(t * Math.PI) ** 0.7;
				const turn = smooth(0, 0.2, t) * (1 - smooth(0.7, 1, t));
				if (p.dy <= 0) {
					yaw = Math.atan2(-p.dx, -p.dy) * turn;
					tip = flat;
				} else {
					yaw = Math.atan2(p.dx, p.dy) * turn;
					tip = -flat;
				}
				hop = 14 * Math.sin(t * Math.PI);
				curl = 0.3 * Math.sin(t * Math.PI);
			} else if (p.phase === A.STUNNED) {
				curl = 0.2 * Math.sin(view.time * 18);
			} else if (p.phase === A.DOWN) {
				tip = 1.4;
			}
			// A hit rattles the sheet.
			if (p.hitAge < 0.3)
				curl += 0.7 * (1 - p.hitAge / 0.3) * Math.cos(p.hitAge * 40);
			const quick = p.phase === A.ROLL ? 40 : 16;
			my.yaw = dt > 0 ? ease(my.yaw ?? 0, yaw, quick, dt) : (my.yaw ?? yaw);
			my.tip = dt > 0 ? ease(my.tip ?? 0, tip, quick, dt) : (my.tip ?? tip);
			p.pose.set([my.yaw, hop, curl, my.tip]);

			if (p.hitAge < 0.05)
				for (const prop of props)
					if (Math.hypot(prop.x - p.x, prop.y - p.y) < 170)
						propState[prop.id * 4 + 3] = 1;
			// A blow breaks the props it sweeps through: the player's cut ahead of it, a boss's all round it.
			if (p.phase === A.ACTIVE && view.running && (p.who === 1 || p.boss)) {
				const reach = p.boss ? 150 : 95;
				for (const prop of props) {
					const dx = prop.x - p.x;
					const dy = prop.y - p.y;
					const d = Math.hypot(dx, dy);
					if (d > reach) continue;
					if (!p.boss && (dx * p.dx + dy * p.dy) / (d || 1) < 0.3) continue;
					this.breakProp(view, prop, p);
				}
			}
		}
		for (const [id, t] of view.broken) {
			const next = Math.min(1, t + dt / 0.55);
			view.broken.set(id, next);
			// Fast at first, with a small swing as it settles.
			const fold =
				1 - (1 - next) ** 3 + 0.08 * Math.sin(next * Math.PI * 3) * (1 - next);
			propState[id * 4 + 1] = Math.max(fold, 1e-3);
		}
		const touch = kit.touching(view, reachOf);
		for (const prop of props) {
			const at = prop.id * 4;
			const want = touch[prop.id] > 0.3 && !view.broken.has(prop.id) ? 1 : 0;
			if (dt > 0) propState[at] = ease(propState[at], want, want ? 10 : 5, dt);
			propState[at + 3] = Math.max(0, propState[at + 3] - dt * 2.5);
		}

		// The shreds tumble down and fade.
		for (const s of view.shreds) {
			s.life -= dt;
			s.x += s.vx * dt;
			s.y += s.vy * dt;
			s.up = Math.max(0, s.up + s.vup * dt);
			s.vup -= 300 * dt;
			s.vx *= 1 - 2 * dt;
			s.vy *= 1 - 2 * dt;
			if (s.up > 0) s.rot += s.spin * dt;
		}
		view.shreds = view.shreds.filter((s) => s.life > 0).slice(-200);
		for (const s of view.shreds)
			kit.addPaper(view, s.x, s.y, s.up + s.size, {
				hw: s.size,
				hh: s.size,
				rot: s.rot,
				part: kit.PART.P_SHRED,
				seed: s.seed,
				color: [s.color[0], s.color[1], s.color[2], Math.min(1, s.life / 0.2)],
			});
	},
};
