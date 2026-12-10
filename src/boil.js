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
 * - flow: 0 gives each pose its own random wobble; 1 moves the waves along a loop through the poses, so
 *   one pose flows into the next instead of jumping
 */
export const LINE_STYLE = {
	shift: 1,
	wave: 0.8,
	waveMin: 20,
	waveMax: 70,
	flow: 0,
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
 * Wobble a line's points with two seeded waves along its length, plus a small seeded offset.
 * With `loop` ({seed, turn}: the line's seed shared by every pose, and how far through the poses this one is,
 * 0 to 1) and `style.flow` above 0, the wobble is blended towards one that moves smoothly round the loop.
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
	let { ox, oy, waves } = wobble(rng(seed), amp, closed, T, style);
	const flow = loop ? style.flow : 0;
	if (flow > 0) {
		// The same line in every pose, its phases turned once round the loop: pose to pose, the waves travel.
		const a = 2 * Math.PI * loop.turn;
		const base = wobble(rng(loop.seed), amp, closed, T, style);
		const mix = (p, q) => p + (q - p) * flow;
		const r = Math.hypot(base.ox, base.oy);
		const t = Math.atan2(base.oy, base.ox) + a;
		ox = mix(ox, r * Math.cos(t));
		oy = mix(oy, r * Math.sin(t));
		waves = waves.map((v, k) => {
			const b = base.waves[k];
			return { ...b, px: mix(v.px, b.px + a), py: mix(v.py, b.py + a) };
		});
	}
	const s = style.shift,
		w = style.wave * amp;
	return pts.map(([x, y], i) => {
		let dx = 0,
			dy = 0;
		for (const v of waves) {
			dx += v.w * Math.sin(len[i] * v.fr + v.px);
			dy += v.w * Math.sin(len[i] * v.fr + v.py);
		}
		return [x + ox * s + dx * w, y + oy * s + dy * w];
	});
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
