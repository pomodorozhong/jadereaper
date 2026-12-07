// Scene 2: a pop-up book (#71). Its shader is scene2.wgsl.
//
// The paper: every puppet is a card fixed upright on the page, facing the reader; its parts stand a few units
// apart in depth. Nothing turns to the camera.
// The camera: perspective and low, like reading a book on a table. It drifts from side to side on its own and
// swings a little with the player's place in the room, so the layers shift against each other.
// Movement: a card is hinged along its foot. It rocks like a puppet on a stick as it walks, and folds flat onto
// the page and springs back up for its roll.
// Attacks: the card hinges back to wind up and snaps forward to strike; the cut is a blade of paper banked on
// edge; a hit shakes the props round it.
// Occlusion: a depth buffer, and a prop that would hide the player folds down onto the page.
// Ground contact: each sheet's outline thrown onto the page as a crisp shadow.

import { ANIM_PHASE as A, clamp, ease, smooth } from "./kit.js";
import { Mesh, rng } from "./mesh.js";

const STEP = 30;

/** A pleated cone: a ring that alternates between two radii, like a folded paper star seen from above. */
function pleated(mesh, y0, y1, r, folds, color, material, turn) {
	const tip = [0, y1, 0];
	const inside = [0, (y0 + y1) / 2, 0];
	const ring = [];
	for (let k = 0; k < folds * 2; k++) {
		const a = turn + (k / (folds * 2)) * Math.PI * 2;
		const rr = k % 2 ? r * 0.62 : r;
		ring.push([Math.cos(a) * rr, y0, Math.sin(a) * rr]);
	}
	for (let k = 0; k < ring.length; k++) {
		const a = ring[k];
		const b = ring[(k + 1) % ring.length];
		mesh.triOut(a, b, tip, inside, color, material);
		mesh.triOut(a, b, [0, y0 + (y1 - y0) * 0.12, 0], inside, color, material);
	}
}

function tree(mesh, p) {
	const rand = rng(p.seed * 1e6);
	const s = p.size;
	// A trunk folded into a three-sided tube.
	mesh.prism(
		0,
		0,
		-2,
		58 * s,
		7 * s,
		5 * s,
		3,
		[0.62, 0.5, 0.4],
		0,
		rand() * 6,
	);
	const wash = [
		[0.45, 0.62, 0.52],
		[0.55, 0.7, 0.58],
	];
	for (let k = 0; k < 2; k++)
		pleated(
			mesh,
			(40 + k * 44) * s,
			(118 + k * 40) * s,
			(44 - k * 12) * s,
			5,
			wash[k],
			k,
			rand() * 6,
		);
}

const sizeOf = (p) =>
	p.kind === "tree"
		? { r: 38 * p.size, h: 150 * p.size }
		: { r: 26 * p.size, h: 24 * p.size };

export default {
	id: 2,
	name: "Pop-up book",
	wgsl: "scene2.wgsl",
	edges: 1,
	terrain: [2.5, 0.012, 0, 34],
	light: [-0.5, 0.74, 0.45, 0.5],
	passes: { shadow: true, outline: true },

	// The core's blob shadows are replaced by each sheet's own.
	keep(part, _kind, lying) {
		return !(lying && part === this.shadowPart);
	},

	camera(view) {
		const s = view.state;
		const h = view.kit.base.view.h;
		const fov = 0.5;
		const [x0, , x1] = view.arena ?? [-450, 0, 450];
		const px = view.player?.x ?? 0;
		// Drift on its own, and swing against the player's place across the room.
		const sway =
			0.05 * Math.sin(view.time * 0.5) -
			0.16 * clamp((px - (x0 + x1) / 2) / (x1 - x0), -0.5, 0.5);
		view.yaw = ease(view.yaw ?? sway, sway, 2.5, view.dt || 0);
		return {
			target: [s[12], 30, s[13] + 10],
			yaw: view.yaw,
			pitch: 0.56,
			fov,
			dist: (h * 0.94) / (2 * Math.tan(fov / 2)),
		};
	},

	setup(view, kit) {
		view.kit = kit;
		this.shadowPart = kit.PART.P_GROUND_SHADOW;
		view.tune = [2.6, 30, 0.95, 0];
	},

	buildProps(props) {
		const mesh = new Mesh();
		for (const p of props) {
			mesh.begin(p.id, p.x, p.y);
			if (p.kind === "tree") tree(mesh, p);
			// Crumpled paper: a rock with many small facets.
			else
				mesh.rock(
					0,
					0,
					30 * p.size,
					28 * p.size,
					rng(p.seed * 1e6),
					[0.72, 0.7, 0.66],
					0,
					7,
					3,
				);
		}
		return mesh.finish();
	},

	enterRoom(view) {
		// Every prop starts flat and pops up as the page opens, left to right.
		view.opened = 0;
		for (const p of view.props) view.propState[p.id * 4] = 1;
	},

	advance(view, dt) {
		const { kit, puppets, props, propState } = view;
		for (const p of puppets) {
			const my = p.my;
			const stride = p.boss ? STEP * 2.4 : STEP;
			let hinge = 0;
			let hop = 0;
			let rock = 0;
			if (p.phase === A.WALK && p.speed > 20) {
				const phase = (p.dist / stride) * Math.PI;
				rock = Math.sin(phase) * 0.11;
				hop = Math.abs(Math.sin(phase)) * 2.5;
				// Walking into the page tips the card back a little, out of it forward.
				hinge = clamp(-p.vy / 320, -1, 1) * 0.16;
			} else if (p.phase === A.STARTUP) {
				hinge = 0.42 * smooth(0, 1, p.k);
			} else if (p.phase === A.ACTIVE) {
				hinge = -0.55 * (1 - p.k * 0.6);
				hop = 3;
			} else if (p.phase === A.RECOVERY) {
				hinge = -0.22 * (1 - p.k);
			} else if (p.phase === A.ROLL) {
				// Fold flat onto the page, towards the reader or away by which way it is going, and spring back.
				const t = clamp(p.k / 0.68, 0, 1);
				const way = p.dy > 0.3 ? -1 : 1;
				hinge = way * 1.42 * Math.sin(Math.min(1, t * 1.15) * Math.PI) ** 0.6;
			} else if (p.phase === A.DOWN) {
				hinge = 1.35;
			}
			if (p.hitAge < 0.3) hinge += -p.hitDy * 0.4 * (1 - p.hitAge / 0.3);
			my.hinge =
				dt > 0 ? ease(my.hinge ?? 0, hinge, 22, dt) : (my.hinge ?? hinge);
			p.pose.set([my.hinge, hop, rock, 0]);

			if (p.hitAge < 0.05)
				for (const prop of props)
					if (Math.hypot(prop.x - p.x, prop.y - p.y) < 170)
						propState[prop.id * 4 + 1] = 1;
		}
		// The page opens: props pop up one after another from the left; one that hides the player folds down.
		view.opened += dt;
		const hide = kit.hiding(view, sizeOf);
		const [x0, , x1] = view.arena;
		for (const prop of props) {
			const at = prop.id * 4;
			const due =
				0.15 + 0.7 * clamp((prop.x - x0 + 300) / (x1 - x0 + 600), 0, 1);
			const want = view.opened < due ? 1 : hide[prop.id] > 0.35 ? 0.96 : 0;
			propState[at] =
				dt > 0 ? ease(propState[at], want, want ? 9 : 6, dt) : propState[at];
			propState[at + 1] = Math.max(0, propState[at + 1] - dt * 2.5);
		}
	},
};
