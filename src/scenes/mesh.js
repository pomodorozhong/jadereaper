// Meshes for the 3D scene views (#71), built in code: the ground grid and a few shapes the views make their trees
// and rocks from. One vertex is 16 floats (EnvIn in kit.wgsl): position (relative to the prop's anchor on the
// ground), face normal, colour, anchor, prop id, material, and the normal shared with neighbouring faces.

export const ENV_FLOATS = 16;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => {
	const l = Math.hypot(a[0], a[1], a[2]) || 1;
	return [a[0] / l, a[1] / l, a[2] / l];
};

/** A small seeded random number generator (mulberry32), so a room's props are the same every time. */
export function rng(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Collects triangles prop by prop, and works out the shared normals when it is done. */
export class Mesh {
	constructor() {
		this.tris = [];
		this.anchor = [0, 0];
		this.prop = -1;
	}

	/** Start a prop standing at ground point (x, y). */
	begin(prop, x, y) {
		this.prop = prop;
		this.anchor = [x, y];
	}

	/** A triangle seen from the side its corners run anticlockwise. */
	tri(a, b, c, color, material = 0) {
		this.tris.push({
			p: [a, b, c],
			color,
			material,
			prop: this.prop,
			anchor: this.anchor,
		});
	}

	/** A triangle facing away from `inside`, whatever order its corners are given in. */
	triOut(a, b, c, inside, color, material = 0) {
		const n = cross(sub(b, a), sub(c, a));
		if (dot(n, sub(a, inside)) < 0) this.tri(a, c, b, color, material);
		else this.tri(a, b, c, color, material);
	}

	/** A flat four-sided face, corners in order round its edge. */
	quad(a, b, c, d, color, material = 0) {
		this.tri(a, b, c, color, material);
		this.tri(a, c, d, color, material);
	}

	/** A four-sided face seen from both sides, such as a sheet of paper. */
	sheet(a, b, c, d, color, material = 0) {
		this.quad(a, b, c, d, color, material);
		this.quad(d, c, b, a, color, material);
	}

	/** A cone or pyramid: `sides` faces from a ring at height y0 up to a tip, closed underneath. */
	cone(cx, cz, y0, y1, r, sides, color, material = 0, turn = 0, lean = [0, 0]) {
		const tip = [cx + lean[0], y1, cz + lean[1]];
		const inside = [cx, (y0 + y1) / 2, cz];
		const ring = [];
		for (let k = 0; k < sides; k++) {
			const a = turn + (k / sides) * Math.PI * 2;
			ring.push([cx + Math.cos(a) * r, y0, cz + Math.sin(a) * r]);
		}
		for (let k = 0; k < sides; k++) {
			const a = ring[k];
			const b = ring[(k + 1) % sides];
			this.triOut(a, b, tip, inside, color, material);
			this.triOut(a, b, [cx, y0, cz], inside, color, material);
		}
	}

	/** A prism: `sides` faces between a ring of radius r0 at y0 and one of radius r1 at y1, closed on top. */
	prism(cx, cz, y0, y1, r0, r1, sides, color, material = 0, turn = 0) {
		const inside = [cx, (y0 + y1) / 2, cz];
		const at = (k, y, r) => {
			const a = turn + (k / sides) * Math.PI * 2;
			return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
		};
		for (let k = 0; k < sides; k++) {
			const a = at(k, y0, r0);
			const b = at(k + 1, y0, r0);
			const c = at(k + 1, y1, r1);
			const d = at(k, y1, r1);
			this.triOut(a, b, c, inside, color, material);
			this.triOut(a, c, d, inside, color, material);
			this.triOut(d, c, [cx, y1, cz], inside, color, material);
		}
	}

	/**
	 * A faceted rock: a squashed ball of `rings` rings of `sides` corners, each pushed in or out at random, sitting
	 * on the ground.
	 */
	rock(cx, cz, r, h, rand, color, material = 0, sides = 6, rings = 2) {
		const inside = [cx, h * 0.3, cz];
		const pts = [];
		for (let j = 0; j <= rings; j++) {
			const t = j / (rings + 1);
			const y = h * Math.sin((t * Math.PI) / 2) * (0.85 + 0.25 * rand());
			const rr = r * Math.cos((t * Math.PI) / 2);
			const row = [];
			for (let k = 0; k < sides; k++) {
				const a = ((k + j * 0.5) / sides) * Math.PI * 2;
				const q = rr * (0.75 + 0.45 * rand());
				row.push([
					cx + Math.cos(a) * q,
					j === 0 ? -2 : y,
					cz + Math.sin(a) * q,
				]);
			}
			pts.push(row);
		}
		const top = [
			cx + (rand() - 0.5) * r * 0.3,
			h,
			cz + (rand() - 0.5) * r * 0.3,
		];
		for (let j = 0; j < rings; j++) {
			for (let k = 0; k < sides; k++) {
				const a = pts[j][k];
				const b = pts[j][(k + 1) % sides];
				const c = pts[j + 1][(k + 1) % sides];
				const d = pts[j + 1][k];
				this.triOut(a, b, d, inside, color, material);
				this.triOut(b, c, d, inside, color, material);
			}
		}
		for (let k = 0; k < sides; k++)
			this.triOut(
				pts[rings][k],
				pts[rings][(k + 1) % sides],
				top,
				inside,
				color,
				material,
			);
	}

	/** The vertex data. Faces that meet at a point of the same prop share that point's averaged normal. */
	finish() {
		const shared = new Map();
		const key = (t, p) =>
			`${t.prop}|${Math.round(p[0] * 4)}|${Math.round(p[1] * 4)}|${Math.round(p[2] * 4)}`;
		for (const t of this.tris) {
			t.n = norm(cross(sub(t.p[1], t.p[0]), sub(t.p[2], t.p[0])));
			for (const p of t.p) {
				const k = key(t, p);
				const s = shared.get(k) ?? [0, 0, 0];
				shared.set(k, [s[0] + t.n[0], s[1] + t.n[1], s[2] + t.n[2]]);
			}
		}
		const out = new Float32Array(this.tris.length * 3 * ENV_FLOATS);
		let o = 0;
		for (const t of this.tris) {
			for (const p of t.p) {
				const s = norm(shared.get(key(t, p)));
				out.set(
					[...p, ...t.n, ...t.color, ...t.anchor, t.prop, t.material, ...s],
					o,
				);
				o += ENV_FLOATS;
			}
		}
		return out;
	}
}

/** The ground: a grid of squares over the given ground rectangle; kit.wgsl gives each corner its height. */
export function groundGrid(x0, z0, x1, z1, step) {
	const nx = Math.ceil((x1 - x0) / step);
	const nz = Math.ceil((z1 - z0) / step);
	const out = new Float32Array(nx * nz * 6 * ENV_FLOATS);
	let o = 0;
	const put = (x, z) => {
		out.set([x, 0, z, 0, 1, 0, 1, 1, 1, 0, 0, -1, 0, 0, 1, 0], o);
		o += ENV_FLOATS;
	};
	for (let j = 0; j < nz; j++) {
		for (let i = 0; i < nx; i++) {
			const xa = x0 + i * step;
			const xb = xa + step;
			const za = z0 + j * step;
			const zb = za + step;
			// Anticlockwise seen from above (y up, z towards the viewer).
			put(xa, za);
			put(xa, zb);
			put(xb, za);
			put(xb, za);
			put(xa, zb);
			put(xb, zb);
		}
	}
	return out;
}
