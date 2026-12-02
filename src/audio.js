// Sound effects. Each sound is a few layers played together: filtered noise (paper and ink), plucked tones (jade),
// or a sample, a short audio file from assets/sounds/ (decision 0009). The recipes are the "sounds" list in
// content/game.json (generated into SOUNDS in src/content.js); ?sounds tunes them, and ?debug plays the tuned ones
// in the game. On top of them, voice lines (the "voices" list, VOICES, decision 0010) speak some of the time.
import { EVENT, SOUNDS, VOICES } from "./content.js";

/** Where sample layers' files live, relative to the page. */
export const SAMPLE_DIR = "assets/sounds/";

/** Decoded sample files by name, shared by every context (an AudioBuffer is not tied to one). */
const samples = new Map();
/** Loads in flight, by name, so each file is fetched once. */
const loading = new Map();
/** The context that decodes them: an offline one, which needs no user gesture. */
let decoder = null;

/** The sample files a recipe names. */
export function sampleFiles(recipe) {
	return (recipe?.layers ?? [])
		.filter((l) => l.kind === "sample")
		.map((l) => l.file);
}

/** A decoded sample file, or undefined while it loads or when it failed. */
export function sample(file) {
	return samples.get(file);
}

/**
 * Fetch and decode sample files that are not loaded yet. Resolves when all have loaded or failed; a failure is
 * logged as a console error (the smoke test fails on it) and that file's layers stay silent.
 */
export function loadSamples(files) {
	return Promise.all(
		[...new Set(files)].map((file) => {
			if (samples.has(file)) return null;
			if (!loading.has(file)) {
				decoder ??= new OfflineAudioContext(1, 1, 44100);
				loading.set(
					file,
					fetch(`${SAMPLE_DIR}${file}`)
						.then((res) => {
							if (!res.ok) throw new Error(`HTTP ${res.status}`);
							return res.arrayBuffer();
						})
						.then((bytes) => decoder.decodeAudioData(bytes))
						.then((buf) => samples.set(file, buf))
						.catch((err) => {
							console.error(`sound file ${SAMPLE_DIR}${file}: ${err.message}`);
						}),
				);
			}
			return loading.get(file);
		}),
	);
}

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

/** A sample layer's fade at its end, in seconds, so cutting a file short does not click. */
export const SAMPLE_RELEASE = 0.01;

/**
 * Schedule every layer of a recipe on `ctx` at time `t0`, into `dest`. `mul` multiplies every frequency (a
 * recipe's `pitch` steps) and every sample's rate. Works on a live AudioContext and on an OfflineAudioContext
 * alike. A sample layer whose file has not loaded is skipped.
 */
export function scheduleSound(ctx, dest, noise, recipe, t0, mul = 1) {
	for (const l of recipe.layers) {
		const t = t0 + l.delay;
		const end = t + l.dur;
		const buffer = l.kind === "sample" ? samples.get(l.file) : null;
		if (l.kind === "sample" && !buffer) continue;
		const g = ctx.createGain();
		const peak = Math.max(0.0001, l.gain);
		if (l.attack > 0) {
			g.gain.setValueAtTime(0.0001, t);
			g.gain.exponentialRampToValueAtTime(peak, t + l.attack);
		} else g.gain.setValueAtTime(peak, t);
		g.connect(dest);
		if (buffer) {
			// A recording keeps its own shape: held at the gain, with a short fade at the end.
			const release = Math.min(SAMPLE_RELEASE, (l.dur - l.attack) / 2);
			g.gain.setValueAtTime(peak, end - release);
			g.gain.linearRampToValueAtTime(0, end);
			const src = ctx.createBufferSource();
			src.buffer = buffer;
			src.playbackRate.value = l.rate * mul;
			src.connect(g);
			src.start(t, Math.min(l.start, buffer.duration));
			src.stop(end + 0.02);
			continue;
		}
		g.gain.exponentialRampToValueAtTime(0.001, end);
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

/** After a voice line ends, seconds before another may start, unless it has a higher priority. */
export const VOICE_REST = 0.4;
/** How fast a line that is cut off fades out, in seconds. */
const VOICE_CUT = 0.04;

/** A clip from `clips` that is loaded, at random, not `last` unless it is the only one. Null when none is loaded. */
export function pickClip(clips, last, random = Math.random) {
	const ready = clips.filter((c) => samples.has(c));
	const pool = ready.length > 1 ? ready.filter((c) => c !== last) : ready;
	return pool.length ? pool[Math.floor(random() * pool.length)] : null;
}

/**
 * The key of the voice that speaks for event `name` with value `value` (a skill's weight): of the entries for that
 * event with clips, the heaviest whose weight the value reaches ("slash heavy+" over "slash"). Null when none.
 */
export function voiceFor(voices, name, value = 0) {
	let best = null;
	for (const [key, v] of Object.entries(voices)) {
		if ((v.event ?? key) !== name || !v.clips?.length) continue;
		const w = v.weight ?? 0;
		if (w <= value && (best === null || w > (voices[best].weight ?? 0)))
			best = key;
	}
	return best;
}

/**
 * Whether a voice line may start now, given the line playing or last played (`line`: its end time and priority),
 * at audio time `now`. Returns "cut" when it should cut the playing line off.
 */
export function voiceTurn(line, priority, now) {
	if (!line) return "speak";
	if (now < line.end) return priority > line.priority ? "cut" : null;
	if (now < line.end + VOICE_REST && priority <= line.priority) return null;
	return "speak";
}

/** The master gain at full volume: what a sound is multiplied by before it reaches the speakers. */
export const MASTER = 0.5;

/** Render a recipe offline to samples (mono, at full volume), for drawing it. Loads its sample files first. */
export async function renderSound(recipe, sampleRate = 44100) {
	await loadSamples(sampleFiles(recipe));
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

/**
 * A recipe with every time in it multiplied by `k`: the same sound, slower. Synthesized layers keep their pitch;
 * samples slow down like tape, so they still cover the same part of their file.
 */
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
			...(l.kind === "sample" ? { rate: l.rate / k } : {}),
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
	/** The voice lines in use, by event name: the defaults, or tuned ones from ?sounds. */
	const voices = { ...VOICES };
	const lastVoice = {};
	const lastClip = {};
	/** The line playing or last played: { name, file, src, gain, start, end, priority }. */
	let line = null;
	// Fetch the sample and voice files now, so they are decoded before the first play.
	const ready = loadSamples([
		...Object.values(sounds).flatMap(sampleFiles),
		...Object.values(voices).flatMap((v) => v.clips),
	]);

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
	function play(id, { stretch = 1, value = 0, speakAlways = false } = {}) {
		const name = typeof id === "number" ? EVENT_NAMES[id] : id;
		if (ctx && !muted && ctx.state === "running")
			speak(name, { stretch, value, always: speakAlways });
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

	/**
	 * Maybe say a voice line for event `name`: the entry for the skill's weight (`value`, see `voiceFor`), on its
	 * chance (always with `always`), when its cooldown has passed and the voice is free (decision 0010). Returns
	 * the line, or null.
	 */
	function speak(name, { stretch = 1, value = 0, always = false } = {}) {
		const key = voiceFor(voices, name, value);
		if (!key) return null;
		const v = voices[key];
		const now = ctx.currentTime;
		if (!always && now - (lastVoice[key] ?? -Infinity) < v.cooldown * stretch)
			return null;
		if (!always && Math.random() >= v.chance) return null;
		const turn = voiceTurn(line, v.priority, now);
		if (!turn) return null;
		const file = pickClip(v.clips, lastClip[key]);
		if (!file) return null;
		return startLine(key, v, file, turn === "cut", stretch, v.delay ?? 0);
	}

	/**
	 * Start a voice line `delay` seconds from now (stretched with the scene), first fading out the playing or waiting
	 * line when `cut`. A line waiting for its delay counts as playing, so the one-voice rules cover it too.
	 */
	function startLine(name, v, file, cut, stretch = 1, delay = 0) {
		const now = ctx.currentTime;
		const at = now + delay * stretch;
		if (cut && line && now < line.end) {
			line.gain.gain.setValueAtTime(line.gain.gain.value, now);
			line.gain.gain.linearRampToValueAtTime(0, now + VOICE_CUT);
			line.src.stop(now + VOICE_CUT + 0.01);
		}
		const buffer = samples.get(file);
		const g = ctx.createGain();
		g.gain.value = v.gain;
		g.connect(master);
		const src = ctx.createBufferSource();
		src.buffer = buffer;
		src.playbackRate.value = 1 / stretch;
		src.connect(g);
		src.start(at);
		lastVoice[name] = now;
		lastClip[name] = file;
		line = {
			name,
			file,
			src,
			gain: g,
			start: at,
			end: at + buffer.duration * stretch,
			priority: v.priority,
		};
		return line;
	}

	return {
		unlock,
		play,
		/** Use a tuned voice under `key` ("slash", "slash heavy+"), or none with null. Starts loading its clips. */
		setVoice(key, voice) {
			if (voice) voices[key] = voice;
			else delete voices[key];
			loadSamples(voices[key]?.clips ?? []);
		},
		/**
		 * Say an event's line now, without its delay (a given clip, or one picked at random), cutting off any line and
		 * ignoring the rules.
		 */
		sayNow(name, file) {
			const v = voices[name];
			if (!ctx || muted || ctx.state !== "running" || !v) return null;
			const f = file ?? pickClip(v.clips, lastClip[name]);
			return f && samples.has(f) ? startLine(name, v, f, true) : null;
		},
		/** The voice line playing or last played, or null. */
		get line() {
			return line;
		},
		/** Use a tuned recipe for a sound, or go back to the default with null. Starts loading its sample files. */
		setSound(name, recipe) {
			if (recipe) sounds[name] = recipe;
			else if (SOUNDS[name]) sounds[name] = SOUNDS[name];
			loadSamples(sampleFiles(sounds[name]));
		},
		/** Resolves once the sample files of the default recipes have loaded or failed. */
		ready,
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
