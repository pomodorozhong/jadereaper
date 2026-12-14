// The line boil shared by the game (src/characters.js) and the Lightbox (tools/lightbox.html), per decision 0004,
// so the Lightbox's boil preview always matches the game.

/** Small seeded random number generator (mulberry32); returns a function giving numbers in [0, 1). */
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

/**
 * The seed for one line of a part in one boil pose.
 * @param {number} kind 1 paper fill, 2 solid ink, 3 stroke
 * @param {number} i the line's index within its kind
 * @param {number} pose boil pose
 * @param {number} pi the part's index in its character, so parts boil apart
 */
export const boilSeed = (kind, i, pose, pi) =>
	(kind * 104729 + i * 31 + pose * 15485863 + pi * 7919) | 0;

/**
 * How a line wobbles between boil poses. The defaults are the boil the game always had; the boil gallery (?boil)
 * tunes them per character.
 * - shift: how far the whole line moves, as a share of the boil's amplitude
 * - wave: how far it bends, with two seeded waves along its length
 * - waveMin, waveMax: the waves' lengths, in the drawing's own units (short waves wrinkle, long ones sway)
 *
 * What ties one drawing to the others (all 0: each drawing is its own random wobble):
 * - flow: 0 to 1, blends in a wobble whose waves move along a loop through the drawings
 * - spin: 0 every wave goes once round that loop the same way; n each wave goes round 1 to n times, either way
 * - keys: 0 to 1, blends in a mix of a few key wobbles each line keeps, so every drawing is an in-between of them
 * - keyCount: how many key wobbles, 2 to 5
 * - hold: 0 to 1, the chance that a line keeps its drawing from the one before, as if left un-redrawn
 * - order: 0 the drawings go round the loop in order; 1 a shuffled order, the same for every line; 2 each line
 *   shuffled on its own
 */
export const LINE_STYLE = {
	shift: 1,
	wave: 0.8,
	waveMin: 20,
	waveMax: 70,
	flow: 0,
	spin: 0,
	keys: 0,
	keyCount: 3,
	hold: 0,
	order: 0,
};

/** A line's wobble numbers: an offset, then two waves, drawn from the seed in this order. */
function wobble(r, amp, closed, T, style) {
	const ox = (r() - 0.5) * amp,
		oy = (r() - 0.5) * amp,
		waves = [];
	for (let k = 0; k < 2; k++) {
		const lam = style.waveMin + r() * (style.waveMax - style.waveMin);
		waves.push({
			lam,
			fr: closed
				? (2 * Math.PI * Math.max(1, Math.round(T / lam))) / T
				: (2 * Math.PI) / lam,
			px: r() * 6.283,
			py: r() * 6.283,
			w: k ? 0.35 : 0.65,
		});
	}
	return { ox, oy, waves };
}

/**
 * One wobble as a move per point ([dx, dy] for each), from its seed. With `turn` (0 to 1), the wobble is turned
 * that far round the loop: its offset circles and its waves' phases advance, `spin` times as fast per part
 * (seeded per line when `style.spin` is above 0).
 */
function field(len, T, closed, seed, amp, style, turn) {
	let { ox, oy, waves } = wobble(rng(seed), amp, closed, T, style);
	if (turn !== undefined) {
		// Each part's whole turns round the loop: 1 forward, or seeded counts either way with spin.
		const r = rng(seed ^ 0x2f6b9d3),
			n = Math.round(style.spin);
		const turns = () =>
			n > 0 ? (1 + Math.floor(r() * n)) * (r() < 0.5 ? -1 : 1) : 1;
		const a = 2 * Math.PI * turn;
		const ta = a * turns();
		const rad = Math.hypot(ox, oy),
			t = Math.atan2(oy, ox) + ta;
		ox = rad * Math.cos(t);
		oy = rad * Math.sin(t);
		waves = waves.map((v) => {
			const b = a * turns();
			return { ...v, px: v.px + b, py: v.py + b };
		});
	}
	const s = style.shift,
		w = style.wave * amp;
	return len.map((l) => {
		let dx = 0,
			dy = 0;
		for (const v of waves) {
			dx += v.w * Math.sin(l * v.fr + v.px);
			dy += v.w * Math.sin(l * v.fr + v.py);
		}
		return [ox * s + dx * w, oy * s + dy * w];
	});
}

/** Blend two wobbles of unrelated seeds, keeping their size: plain linear blending would shrink the middle. */
function blend(a, b, t) {
	if (t <= 0) return a;
	if (t >= 1) return b;
	const k = 1 / Math.hypot(1 - t, t);
	return a.map(([x, y], i) => [
		((1 - t) * x + t * b[i][0]) * k,
		((1 - t) * y + t * b[i][1]) * k,
	]);
}

/** A seeded shuffle of 0..n-1. */
function shuffle(n, seed) {
	const r = rng(seed),
		p = [...Array(n).keys()];
	for (let i = n - 1; i > 0; i--) {
		const j = Math.floor(r() * (i + 1));
		[p[i], p[j]] = [p[j], p[i]];
	}
	return p;
}

/**
 * Which drawing a line shows in drawing `loop.pose`: its own, or with `style.hold` an earlier one it keeps.
 * Also use it for anything else drawn per line per drawing, such as a stroke's width, so a held line stays whole.
 */
export function heldPose(style, loop) {
	const n = loop.poses;
	let p = loop.pose;
	if (!(style.hold > 0) || n < 2) return p;
	// Walk back while the line is held, never past the drawing it started from.
	for (let k = 1; k < n; k++) {
		if (rng(loop.seedAt(p) ^ 0x5bd1e995)() >= style.hold) return p;
		p = (p + n - 1) % n;
	}
	return loop.pose;
}

/**
 * Wobble a line's points with two seeded waves along its length, plus a small seeded offset.
 * With `loop`, the line is drawn as one of a cycle of drawings tied together by `style` (flow, spin, keys,
 * keyCount, hold, order; see LINE_STYLE):
 * - seed: the line's seed, the same in every drawing
 * - pose, poses: which drawing this is, and how many there are
 * - seedAt(pose): the line's own seed in a drawing
 * - orderSeed: the seed of the shuffle shared by every line (order 1)
 */
export function jitter(pts, closed, seed, amp, style = LINE_STYLE, loop) {
	if (!amp) return pts;
	const len = [0];
	for (let i = 1; i < pts.length; i++)
		len.push(
			len[i - 1] +
				Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]),
		);
	const T = len[len.length - 1] || 1;
	let d;
	if (!loop) d = field(len, T, closed, seed, amp, style);
	else {
		const q = heldPose(style, loop);
		d = field(len, T, closed, loop.seedAt(q), amp, style);
		if (style.flow > 0) {
			const order = Math.round(style.order);
			const slot = order
				? shuffle(loop.poses, order === 1 ? loop.orderSeed : loop.seed)[q]
				: q;
			const turned = field(
				len,
				T,
				closed,
				loop.seed,
				amp,
				style,
				slot / loop.poses,
			);
			d = blend(d, turned, style.flow);
		}
		if (style.keys > 0) {
			// Each drawing mixes the line's key wobbles in its own seeded amounts.
			const r = rng(loop.seedAt(q) ^ 0x1b873593);
			const n = Math.max(2, Math.round(style.keyCount));
			const mix = len.map(() => [0, 0]);
			let sum = 0;
			for (let j = 0; j < n; j++) {
				const c = r() * 2 - 1;
				sum += c * c;
				field(
					len,
					T,
					closed,
					(loop.seed + (j + 1) * 1013904223) | 0,
					amp,
					style,
				).forEach(([x, y], i) => {
					mix[i][0] += c * x;
					mix[i][1] += c * y;
				});
			}
			const k = 1 / Math.sqrt(sum || 1);
			d = blend(
				d,
				mix.map(([x, y]) => [x * k, y * k]),
				style.keys,
			);
		}
	}
	return pts.map(([x, y], i) => [x + d[i][0], y + d[i][1]]);
}

/**
 * A smooth curve through the points (uniform Catmull-Rom as cubic beziers). Two points give a straight line.
 * @returns {{start: number[], line?: number[], segs: number[][]}} each seg is [c1x, c1y, c2x, c2y, x, y]
 */
export function curveThrough(p, closed) {
	if (p.length === 2) return { start: p[0], line: p[1], segs: [] };
	let e;
	if (closed) {
		p = p.slice(0, -1);
		e = [p[p.length - 1], ...p, p[0], p[1]];
	} else e = [p[0], ...p, p[p.length - 1]];
	const segs = [];
	for (let i = 1; i < e.length - 2; i++) {
		const [a, b, c, q] = [e[i - 1], e[i], e[i + 1], e[i + 2]];
		segs.push([
			b[0] + (c[0] - a[0]) / 6,
			b[1] + (c[1] - a[1]) / 6,
			c[0] - (q[0] - b[0]) / 6,
			c[1] - (q[1] - b[1]) / 6,
			c[0],
			c[1],
		]);
	}
	return { start: e[1], segs };
}
