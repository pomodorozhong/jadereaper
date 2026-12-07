// Scene 3: cardboard cutouts (#71). Its shader is scene3.wgsl.
//
// The paper: every part is cut from board 4.5 units thick, with a corrugated edge. The cutouts are solid: they
// write depth, so they sort against each other and the props by where they really are.
// The camera: perspective, a little off to one side so the board's thickness shows.
// Movement: heavy. The puppet waddles by twisting about the vertical, each step swinging an edge into view, and
// spins like a dropped coin in its roll.
// Attacks: it turns side on to wind up and whips round to strike; the cut is a slab of board swung level.
// Occlusion: the depth buffer, and a dithered window cut through any prop that stands in front of the player.
// Ground contact: one sun and a shadow map, so cutouts and props cast real shadows on the ground and each other.
// Cost: the most of the five. One extra depth pass over the paper and the props, and six layers per part.

import { ANIM_PHASE as A, clamp, ease, makeCamera, smooth } from "./kit.js";
import { Mesh, rng } from "./mesh.js";

const STEP = 30;
const SHADOW_SIZE = 2048;
const BOARD = 5;

/** Extrude a convex outline (points in order) by `off`, with `face` on its two faces and edge material round it. */
function slab(mesh, pts, off, face) {
	const top = pts.map((p) => [p[0] + off[0], p[1] + off[1], p[2] + off[2]]);
	const mid = pts
		.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0])
		.map((v, i) => v / pts.length + off[i] / 2);
	for (let k = 1; k < pts.length - 1; k++) {
		mesh.triOut(pts[0], pts[k], pts[k + 1], mid, face, 0);
		mesh.triOut(top[0], top[k], top[k + 1], mid, face, 0);
	}
	for (let k = 0; k < pts.length; k++) {
		const j = (k + 1) % pts.length;
		mesh.triOut(pts[k], pts[j], top[j], mid, face, 1);
		mesh.triOut(pts[k], top[j], top[k], mid, face, 1);
	}
}

/** A tree of two board shapes slotted together at right angles: a trunk and three tiers each. */
function tree(mesh, p) {
	const rand = rng(p.seed * 1e6);
	const s = p.size;
	const green = [0.42 + 0.08 * rand(), 0.58, 0.47];
	const turn = rand() * 0.8;
	for (const a of [turn, turn + Math.PI / 2]) {
		const ax = [Math.cos(a), Math.sin(a)];
		// A point `u` along the board and `y` up, on the board's back face.
		const at = (u, y) => [
			ax[0] * u + (ax[1] * BOARD) / 2,
			y,
			ax[1] * u - (ax[0] * BOARD) / 2,
		];
		const off = [-ax[1] * BOARD, 0, ax[0] * BOARD];
		slab(
			mesh,
			[at(-7 * s, -2), at(7 * s, -2), at(6 * s, 50 * s), at(-6 * s, 50 * s)],
			off,
			[0.6, 0.47, 0.34],
		);
		for (let k = 0; k < 3; k++) {
			const y0 = (38 + k * 36) * s;
			const w = (48 - k * 11) * s;
			slab(
				mesh,
				[at(-w, y0), at(w, y0), at(0, y0 + (64 - k * 6) * s)],
				off,
				green,
			);
		}
	}
}

/** A rock of stacked board plates, each a little smaller and turned. */
function rock(mesh, p) {
	const rand = rng(p.seed * 1e6);
	const s = p.size;
	const grey = [0.7, 0.66, 0.6];
	for (let k = 0; k < 4; k++) {
		const r = (32 - k * 6) * s;
		const pts = [];
		const n = 6;
		const turn = rand() * 6;
		for (let j = 0; j < n; j++) {
			const a = turn + (j / n) * Math.PI * 2;
			const rr = r * (0.8 + 0.3 * rand());
			pts.push([Math.cos(a) * rr, k * BOARD * 1.2 - 1, Math.sin(a) * rr]);
		}
		slab(mesh, pts, [0, BOARD * 1.2, 0], grey);
	}
}

const sizeOf = (p) =>
	p.kind === "tree"
		? { r: 44 * p.size, h: 150 * p.size }
		: { r: 28 * p.size, h: 24 * p.size };

let shadowLayout = null;

export default {
	id: 3,
	name: "Cardboard cutouts",
	wgsl: "scene3.wgsl",
	edges: 5,
	terrain: [10, 0.009, 6, 60],
	light: [-0.52, 0.72, 0.46, 0.5],
	passes: { shadow: false, outline: false, sheetDepth: true },
	sheetVs: "vs_card",
	sheetFs: "fs_card",
	groundStep: 24,

	// The shadow map replaces the core's blob shadows.
	keep(part, _kind, lying) {
		return !(lying && part === this.shadowPart);
	},

	extraLayouts(device) {
		shadowLayout = device.createBindGroupLayout({
			entries: [
				{
					binding: 0,
					visibility: GPUShaderStage.FRAGMENT,
					texture: { sampleType: "depth" },
				},
				{
					binding: 1,
					visibility: GPUShaderStage.FRAGMENT,
					sampler: { type: "comparison" },
				},
			],
		});
		return [shadowLayout];
	},

	camera(view) {
		const s = view.state;
		const h = view.kit.base.view.h;
		const fov = 0.6;
		return {
			target: [s[12], 28, s[13] + 24],
			yaw: 0.2,
			pitch: 0.66,
			fov,
			dist: (h * 0.98) / (2 * Math.tan(fov / 2)),
		};
	},

	setup(view, kit) {
		const { device } = kit;
		view.kit = kit;
		this.shadowPart = kit.PART.P_GROUND_SHADOW;
		view.tune = [0.7, 26, 0.85, 0];
		view.shadowTex = device.createTexture({
			size: [SHADOW_SIZE, SHADOW_SIZE],
			format: "depth32float",
			usage:
				GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
		});
		view.shadowView = view.shadowTex.createView();
		view.shadowGroup = device.createBindGroup({
			layout: shadowLayout,
			entries: [
				{ binding: 0, resource: view.shadowView },
				{
					binding: 1,
					resource: device.createSampler({
						compare: "less",
						magFilter: "linear",
						minFilter: "linear",
					}),
				},
			],
		});
		// The light's pass binds no shadow map (it is drawing into it), so its pipelines have their own layout.
		const lightLayout = device.createPipelineLayout({
			bindGroupLayouts: [kit.base.bindLayout, kit.sceneLayout],
		});
		const light = {
			pipelineLayout: lightLayout,
			depthFormat: "depth32float",
			samples: 1,
			write: true,
			compare: "less",
		};
		view.lightProps = view.pipeline({
			...light,
			vs: "vs_prop_light",
			targetsOff: true,
		});
		view.lightCards = view.pipeline({
			...light,
			vs: "vs_card_light",
			fs: "fs_card_light",
			parts: true,
			noColor: true,
		});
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
			const stride = p.boss ? STEP * 2.4 : STEP;
			const side = p.face < 0 ? -1 : 1;
			let twist = 0;
			let hop = 0;
			let rock2 = 0;
			let tip = 0;
			if (p.phase === A.WALK && p.speed > 20) {
				// A waddle: each step swings one edge of the board forward.
				const phase = (p.dist / stride) * Math.PI;
				twist = Math.sin(phase) * 0.42;
				rock2 = Math.cos(phase) * 0.05;
				hop = Math.abs(Math.sin(phase)) * 3.5;
			} else if (p.phase === A.STARTUP) {
				// Turn side on, away from the blow to come.
				twist = -side * 0.75 * smooth(0, 1, p.k);
				tip = 0.12 * p.k;
			} else if (p.phase === A.ACTIVE) {
				// Whip round through the front and past it.
				twist = side * (-0.75 + 1.35 * smooth(0, 0.7, p.k));
				tip = -0.2 * (1 - p.k);
			} else if (p.phase === A.RECOVERY) {
				twist = side * 0.6 * (1 - smooth(0, 1, p.k));
			} else if (p.phase === A.ROLL) {
				// Spin about the vertical like a dropped coin, two whole turns, so it lands facing front as it stood.
				const t = clamp(p.k / 0.68, 0, 1);
				twist = side * Math.PI * 4 * smooth(0, 1, t);
				tip = 0.3 * Math.sin(t * Math.PI);
			} else if (p.phase === A.STUNNED) {
				rock2 = 0.08 * Math.sin(view.time * 18);
			}
			if (p.hitAge < 0.3) tip += 0.35 * (1 - p.hitAge / 0.3);
			// The roll's spin is exact; everything else eases, so the board has weight. Whole turns left from the
			// spin are dropped first, so it never unwinds them.
			if (p.phase !== A.ROLL && my.twist !== undefined)
				my.twist -= Math.round(my.twist / (2 * Math.PI)) * 2 * Math.PI;
			my.twist =
				p.phase === A.ROLL || dt <= 0
					? p.phase === A.ROLL
						? twist
						: (my.twist ?? twist)
					: ease(my.twist ?? 0, twist, 18, dt);
			p.pose.set([my.twist, hop, rock2, tip]);

			if (p.hitAge < 0.05)
				for (const prop of props)
					if (Math.hypot(prop.x - p.x, prop.y - p.y) < 170)
						propState[prop.id * 4] = 1;
		}
		for (const prop of props)
			propState[prop.id * 4] = Math.max(0, propState[prop.id * 4] - dt * 2.5);
		const hidden = Math.max(0, ...kit.hiding(view, sizeOf));
		view.hidden =
			dt > 0
				? ease(view.hidden ?? 0, hidden > 0.3 ? 1 : 0, 10, dt)
				: (view.hidden ?? 0);

		// The sun looks at the core's camera point from far off; its view covers the room round it.
		const [lx, ly, lz] = this.light;
		const s = view.state;
		view.lightVp = makeCamera(
			{
				target: [s[12], 0, s[13]],
				yaw: Math.atan2(lx, lz),
				pitch: Math.asin(ly / Math.hypot(lx, ly, lz)),
				dist: 2200,
				ortho: 1900,
			},
			{ width: 1, height: 1 },
		).viewProj;
	},

	/** The light's depth pass, before the frame: the props and the cutouts as the sun sees them. */
	before(view, encoder, kit) {
		const pass = encoder.beginRenderPass({
			colorAttachments: [],
			depthStencilAttachment: {
				view: view.shadowView,
				depthClearValue: 1,
				depthLoadOp: "clear",
				depthStoreOp: "store",
			},
		});
		pass.setBindGroup(0, kit.base.bindGroup);
		pass.setBindGroup(1, kit.sceneGroup);
		if (view.propVerts) {
			pass.setPipeline(view.lightProps);
			pass.setVertexBuffer(0, view.propBuf);
			pass.draw(view.propVerts);
		}
		if (kit.sheets.n) {
			pass.setPipeline(view.lightCards);
			pass.setVertexBuffer(0, kit.sheets.instBuf);
			pass.setVertexBuffer(1, kit.sheets.sideBuf);
			pass.draw(kit.SHEET_VERTS * (this.edges + 1), kit.sheets.n);
		}
		pass.end();
	},

	bind(view, pass) {
		pass.setBindGroup(2, view.shadowGroup);
	},
};
