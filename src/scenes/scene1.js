// Scene 1: billboards in a 3/4 perspective world (#71). Its shader is scene1.wgsl.
//
// The paper: every part turns to face the camera and tips back a share of its pitch.
// The camera: perspective, about 40 degrees above the ground, following the core's camera point.
// Movement: the puppet is one card. It banks into its travel across the screen, hops on each step and kicks up
// paper scraps where it lands, squashes before an attack and stretches into it, and somersaults in its roll.
// Attacks: the cut's crescent and wash sweep level at waist height through the world; a hit shakes the props
// near it, and a slash through a tree fells it (looks only: nothing collides).
// Occlusion: a depth buffer for the world, with a hatched ink silhouette where a prop hides a puppet.
// Ground contact: the core's soft blob shadow, laid on the terrain.

import { ANIM_PHASE as A, clamp, ease, smooth } from "./kit.js";
import { Mesh, rng } from "./mesh.js";

const STEP = 34; // world units per walking step
const WAIST = 24;

/** A tree: a five-sided trunk under three stacked cones, each a little off-centre. */
function tree(mesh, p) {
	const rand = rng(p.seed * 1e6);
	const s = p.size;
	const bark = [0.5, 0.39, 0.3];
	mesh.prism(0, 0, -4, 52 * s, 8 * s, 5 * s, 5, bark, 1, rand() * 6);
	const greens = [
		[0.36, 0.5, 0.42],
		[0.43, 0.58, 0.47],
		[0.52, 0.66, 0.52],
	];
	for (let k = 0; k < 3; k++) {
		const y0 = (36 + k * 34) * s;
		const r = (46 - k * 10) * s;
		mesh.cone(
			(rand() - 0.5) * 8 * s,
			(rand() - 0.5) * 8 * s,
			y0,
			y0 + (62 - k * 6) * s,
			r,
			6,
			greens[k],
			0,
			rand() * 6,
			[(rand() - 0.5) * 10 * s, (rand() - 0.5) * 10 * s],
		);
	}
}

const sizeOf = (p) =>
	p.kind === "tree"
		? { r: 40 * p.size, h: 150 * p.size }
		: { r: 26 * p.size, h: 22 * p.size };

export default {
	id: 1,
	name: "Billboards",
	wgsl: "scene1.wgsl",
	edges: 2, // EDGES in scene1.wgsl
	terrain: [9, 0.011, 0, 70],
	light: [-0.45, 0.78, 0.43, 0.5],
	passes: { shadow: false, outline: true, xray: true },

	camera(view) {
		const s = view.state;
		const h = view.kit.base.view.h;
		const fov = 0.62;
		return {
			target: [s[12], 28, s[13] + 30],
			pitch: 0.7,
			fov,
			dist: (h * 0.98) / (2 * Math.tan(fov / 2)),
		};
	},

	setup(view, kit) {
		view.kit = kit;
		view.tune = [0.55, WAIST, 0, 0];
		view.scraps = [];
		view.fell = new Map();
	},

	buildProps(props) {
		const mesh = new Mesh();
		for (const p of props) {
			mesh.begin(p.id, p.x, p.y);
			if (p.kind === "tree") tree(mesh, p);
			else
				mesh.rock(
					0,
					0,
					30 * p.size,
					26 * p.size,
					rng(p.seed * 1e6),
					[0.68, 0.64, 0.57],
					2,
				);
		}
		return mesh.finish();
	},

	enterRoom(view) {
		view.scraps = [];
		view.fell = new Map();
	},

	advance(view, dt) {
		const { kit, puppets, props, propState } = view;
		for (const p of puppets) {
			const my = p.my;
			const boss = p.boss;
			const stride = boss ? STEP * 2.4 : STEP;
			const walking = p.phase === A.WALK && p.speed > 20;
			// Bank into travel across the screen, and wind back before an attack and into it as it lands.
			let bank = clamp(p.vx / 300, -1, 1) * 0.2;
			let stretch = 0;
			let hop = 0;
			let tuck = 0;
			if (walking) {
				const phase = (p.dist / stride) % 1;
				hop = Math.sin(phase * Math.PI) * (boss ? 9 : 6);
				stretch = 0.05 * Math.cos(phase * Math.PI * 2);
				// A footfall kicks up scraps of the ground's paper.
				const stepNo = Math.floor(p.dist / stride);
				if (my.stepNo !== undefined && stepNo !== my.stepNo && dt > 0)
					for (let k = 0; k < (boss ? 4 : 2); k++)
						view.scraps.push({
							x: p.x + (Math.random() - 0.5) * 14,
							y: p.y + (Math.random() - 0.5) * 8,
							up: 2,
							vx: -p.vx * 0.15 + (Math.random() - 0.5) * 50,
							vy: -p.vy * 0.15 + (Math.random() - 0.5) * 30,
							vup: 50 + Math.random() * 50,
							life: 0.42,
							max: 0.42,
							size: (boss ? 6 : 3.5) + Math.random() * 2,
							seed: Math.random(),
						});
				my.stepNo = stepNo;
			} else {
				my.stepNo = undefined;
			}
			if (p.phase === A.STARTUP) {
				bank -= p.dx * 0.16 * p.k;
				stretch = -0.12 * smooth(0, 1, p.k);
			} else if (p.phase === A.ACTIVE) {
				bank += p.dx * 0.3 * (1 - p.k);
				stretch = 0.14 * (1 - p.k);
				hop = 5 * Math.sin(p.k * Math.PI);
			} else if (p.phase === A.RECOVERY) {
				stretch = -0.06 * (1 - p.k);
			} else if (p.phase === A.ROLL) {
				// The core already turns the puppet head over heels. Here it tucks small, leans a little further into
				// the turn, skims a low arc and lands in a squash.
				const t = clamp(p.k / 0.68, 0, 1);
				const dir = p.dx < -0.2 ? -1 : p.dx > 0.2 ? 1 : p.face;
				tuck = -dir * 0.35 * Math.sin(t * Math.PI);
				hop = Math.sin(t * Math.PI) * 5;
				stretch = t < 1 ? -0.16 : -0.2 * (1 - (p.k - 0.68) / 0.32);
				bank = 0;
				if (dt > 0 && t < 1 && Math.random() < 0.5)
					view.scraps.push({
						x: p.x,
						y: p.y,
						up: 4,
						vx: -p.vx * 0.2 + (Math.random() - 0.5) * 60,
						vy: -p.vy * 0.2 + (Math.random() - 0.5) * 40,
						vup: 40 + Math.random() * 70,
						life: 0.4,
						max: 0.4,
						size: 3 + Math.random() * 3,
						seed: Math.random(),
					});
			}
			// A hit knocks the card back along the blow for a moment.
			if (p.hitAge < 0.25) bank += p.hitDx * 0.3 * (1 - p.hitAge / 0.25);
			my.bank = dt > 0 ? ease(my.bank ?? 0, bank, 16, dt) : (my.bank ?? bank);
			p.pose.set([my.bank, hop, tuck, stretch]);

			// Hits shake the props round them, and the player's cut fells a tree it sweeps through.
			if (p.hitAge < 0.05)
				for (const prop of props)
					if (Math.hypot(prop.x - p.x, prop.y - p.y) < 170)
						propState[prop.id * 4] = 1;
		}
		const me = view.player;
		if (me && me.phase === A.ACTIVE && view.running) {
			for (const prop of props) {
				const dx = prop.x - me.x;
				const dy = prop.y - me.y;
				const d = Math.hypot(dx, dy);
				if (d > 95 || (dx * me.dx + dy * me.dy) / (d || 1) < 0.3) continue;
				propState[prop.id * 4] = 1;
				if (prop.kind === "tree" && !view.fell.has(prop.id)) {
					view.fell.set(prop.id, 0);
					propState[prop.id * 4 + 2] = Math.atan2(dy, dx);
				}
			}
		}
		for (const [id, t] of view.fell) {
			const next = Math.min(1, t + dt / 0.7);
			view.fell.set(id, next);
			// Slow to start, then it drops, with a small bounce at the end.
			const fall =
				next * next * (1 + 0.08 * Math.sin(next * Math.PI * 3) * (1 - next));
			propState[id * 4 + 1] = Math.max(fall, 1e-3);
		}
		for (const prop of props)
			propState[prop.id * 4] = Math.max(0, propState[prop.id * 4] - dt * 2.5);
		view.hidden = Math.max(0, ...kit.hiding(view, sizeOf));

		// The scraps fly up, fall and fade.
		for (const s of view.scraps) {
			s.life -= dt;
			s.x += s.vx * dt;
			s.y += s.vy * dt;
			s.up = Math.max(0, s.up + s.vup * dt);
			s.vup -= 380 * dt;
		}
		view.scraps = view.scraps.filter((s) => s.life > 0).slice(-160);
		for (const s of view.scraps)
			kit.addPaper(view, s.x, s.y, s.up + s.size, {
				hw: s.size,
				hh: s.size,
				rot: s.seed * 6,
				part: kit.PART.P_CHIP,
				seed: s.seed,
				color: [0.86, 0.8, 0.68, Math.min(1, s.life / 0.15)],
			});
	},
};
