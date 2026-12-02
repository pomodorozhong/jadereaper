// Synthesized sound effects. No audio files: each sound is a few layers of filtered noise (paper and ink) or
// plucked tones (jade), played together. The recipes are the "sounds" list in content/game.json (generated into
// SOUNDS in src/content.js); ?sounds tunes them, and ?debug plays the tuned ones in the game.
import { EVENT, SOUNDS } from "./content.js";

/** Event ids from the core, mapped to sound names. */
const EVENT_NAMES = Object.fromEntries(
	Object.entries(EVENT).map(([k, v]) => [v, k.toLowerCase()]),
);

/** Seconds from a sound's start to the end of its last layer. */
export function soundLength(recipe) {
	return Math.max(0, ...recipe.layers.map((l) => l.delay + l.dur));
}

/** A second of white noise; noise layers loop it from a random point. */
function noiseBuffer(ctx) {
	const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
	const d = buf.getChannelData(0);
	for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
	return buf;
}

/**
 * Schedule every layer of a recipe on `ctx` at time `t0`, into `dest`. `mul` multiplies every frequency (a
 * recipe's `pitch` steps). Works on a live AudioContext and on an OfflineAudioContext alike.
 */
export function scheduleSound(ctx, dest, noise, recipe, t0, mul = 1) {
	for (const l of recipe.layers) {
		const t = t0 + l.delay;
		const end = t + l.dur;
		const g = ctx.createGain();
		const peak = Math.max(0.0001, l.gain);
		if (l.attack > 0) {
			g.gain.setValueAtTime(0.0001, t);
			g.gain.exponentialRampToValueAtTime(peak, t + l.attack);
		} else g.gain.setValueAtTime(peak, t);
		g.gain.exponentialRampToValueAtTime(0.001, end);
		g.connect(dest);
		const f0 = Math.max(20, l.f0 * mul);
		const f1 = Math.max(20, l.f1 * mul);
		let src;
		let freq;
		if (l.kind === "noise") {
			src = ctx.createBufferSource();
			src.buffer = noise;
			src.loop = true;
			const filter = ctx.createBiquadFilter();
			filter.type = l.filter;
			filter.Q.value = l.q;
			freq = filter.frequency;
			src.connect(filter).connect(g);
			src.start(t, Math.random() * noise.duration);
		} else {
			src = ctx.createOscillator();
			src.type = l.wave;
			freq = src.frequency;
			src.connect(g);
			src.start(t);
		}
		freq.setValueAtTime(f0, t);
		freq.exponentialRampToValueAtTime(f1, end);
		src.stop(end + 0.02);
	}
}

/** The master gain at full volume: what a sound is multiplied by before it reaches the speakers. */
export const MASTER = 0.5;

/** Render a recipe offline to samples (mono, at full volume), for drawing it. */
export async function renderSound(recipe, sampleRate = 44100) {
	const len = soundLength(recipe) + 0.05;
	const ctx = new OfflineAudioContext(
		1,
		Math.ceil(len * sampleRate),
		sampleRate,
	);
	const master = ctx.createGain();
	master.gain.value = MASTER;
	master.connect(ctx.destination);
	scheduleSound(ctx, master, noiseBuffer(ctx), recipe, 0);
	const buf = await ctx.startRendering();
	return { samples: buf.getChannelData(0), sampleRate };
}

/** A recipe with every time in it multiplied by `k`: the same sound, slower, at the same pitch. */
function stretched(recipe, k) {
	if (!recipe) return recipe;
	return {
		...recipe,
		gap: recipe.gap * k,
		layers: recipe.layers.map((l) => ({
			...l,
			delay: l.delay * k,
			attack: l.attack * k,
			dur: l.dur * k,
		})),
	};
}

export function createAudio() {
	let ctx = null;
	let master = null;
	let noise = null;
	let volume = 0.6;
	let muted = false;
	/** The recipes in use, by name: the defaults, or tuned ones from ?sounds. */
	const sounds = { ...SOUNDS };
	const lastPlayed = {};
	const step = {};

	/** Browsers only allow audio after a user gesture, so this is called from one. Resolves once audio runs. */
	function unlock() {
		if (!ctx) {
			const AC = window.AudioContext || window.webkitAudioContext;
			if (!AC) return Promise.resolve();
			ctx = new AC();
			master = ctx.createGain();
			master.connect(ctx.destination);
			noise = noiseBuffer(ctx);
			applyVolume();
		}
		return ctx.state === "suspended" ? ctx.resume() : Promise.resolve();
	}

	function applyVolume() {
		if (master) master.gain.value = muted ? 0 : volume * MASTER;
	}

	/**
	 * Play a sound by event id or name. Returns the audio clock time it starts at, or null when it did not play:
	 * no sound by that name, audio not unlocked or muted, or the same sound played less than its `gap` ago.
	 * `stretch` above 1 plays it slower (every time in it longer) at the same pitch, for a slowed-down scene.
	 */
	function play(id, { stretch = 1 } = {}) {
		const name = typeof id === "number" ? EVENT_NAMES[id] : id;
		const recipe =
			stretch === 1 ? sounds[name] : stretched(sounds[name], stretch);
		if (!ctx || muted || ctx.state !== "running" || !recipe) return null;
		const now = ctx.currentTime;
		if (now - (lastPlayed[name] ?? -1) < recipe.gap) return null;
		lastPlayed[name] = now;
		let mul = 1;
		if (recipe.pitch) {
			const i = step[name] ?? 0;
			mul = recipe.pitch[i % recipe.pitch.length];
			step[name] = i + 1;
		}
		scheduleSound(ctx, master, noise, recipe, now, mul);
		return now;
	}

	return {
		unlock,
		play,
		/** Use a tuned recipe for a sound, or go back to the default with null. */
		setSound(name, recipe) {
			if (recipe) sounds[name] = recipe;
			else if (SOUNDS[name]) sounds[name] = SOUNDS[name];
		},
		/** The audio clock, in seconds; null before unlock. */
		now() {
			return ctx ? ctx.currentTime : null;
		},
		get running() {
			return !!ctx && ctx.state === "running" && !muted;
		},
		setVolume(v) {
			volume = Math.min(1, Math.max(0, v));
			applyVolume();
		},
		setMuted(m) {
			muted = !!m;
			applyVolume();
		},
		get muted() {
			return muted;
		},
		get volume() {
			return volume;
		},
	};
}
