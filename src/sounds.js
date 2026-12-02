// The sound gallery (?sounds): every sound recipe from content/game.json with a play button and sliders, a scene
// from the game replayed on a loop with the sound in sync (src/stage.js), and a strip that draws the sound as it
// plays: the waveform, each layer's envelope and a spectrogram, under one time ruler with a moving playhead. Tuned recipes are kept in this browser with the ?debug values (key "sounds"),
// so ?debug plays them in the game; "Copy values" gives a "sounds" list to paste into content/game.json.
// "+ sample" uploads an audio file to the local server (npm start), which converts it and saves it into
// assets/sounds/ (decision 0009), and adds a layer that plays it.
import {
	loadSamples,
	renderSound,
	SAMPLE_RELEASE,
	sample,
	soundLength,
} from "./audio.js";
import { SOUNDS } from "./content.js";
import { createStage, SCENES, sceneFor } from "./stage.js";
import { createVoicePicker, parseVoiceKey, voiceRows } from "./voices.js";

/** Slider ranges per layer field: [min, max, step]. Frequencies use a log slider (see `logField`). */
const FIELDS = {
	delay: [0, 1.5, 0.005],
	attack: [0, 0.2, 0.001],
	dur: [0.01, 3, 0.005],
	f0: [20, 12000, 0],
	f1: [20, 12000, 0],
	q: [0.1, 20, 0.1],
	start: [0, 3, 0.005],
	rate: [0.25, 4, 0.01],
	gain: [0, 1, 0.01],
};
/** The sliders each kind of layer has, in order. */
const KIND_FIELDS = {
	noise: ["delay", "attack", "dur", "f0", "f1", "q", "gain"],
	tone: ["delay", "attack", "dur", "f0", "f1", "gain"],
	sample: ["delay", "attack", "dur", "start", "rate", "gain"],
};
const LOG_FIELDS = new Set(["f0", "f1"]);
const LABELS = {
	delay: "delay s",
	attack: "attack s",
	dur: "length s",
	f0: "start Hz",
	f1: "end Hz",
	q: "filter Q",
	start: "from s",
	rate: "rate ×",
	gain: "gain",
};
const LAYER_DEFAULTS = {
	noise: {
		kind: "noise",
		filter: "bandpass",
		delay: 0,
		attack: 0,
		dur: 0.1,
		f0: 1500,
		f1: 600,
		q: 1,
		gain: 0.25,
	},
	tone: {
		kind: "tone",
		wave: "triangle",
		delay: 0,
		attack: 0.008,
		dur: 0.2,
		f0: 659.25,
		f1: 659.25,
		gain: 0.2,
	},
};
/** One colour per layer, in the game's ink, vermilion, jade, ochre and indigo. */
const LAYER_COLORS = ["#2f6b5a", "#b5402a", "#c28a2c", "#3e4f86", "#7a4b8c"];
const INK = "#2b2622";
const FAINT = "#b9ae95";
/** Scene speeds. Below 1 the sounds are stretched to match (longer, same pitch). */
const SPEEDS = [1, 0.5, 0.25];
/** Burst: how many plays, and the time between them in seconds. */
const BURST = { count: 10, every: 0.025 };

const round = (v) => Math.round(v * 1000) / 1000;
const clone = (r) => JSON.parse(JSON.stringify(r));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A frequency slider runs 0..1000 on a log scale between its min and max. */
const logField = {
	toSlider: (hz, [min, max]) =>
		Math.round((1000 * Math.log(hz / min)) / Math.log(max / min)),
	fromSlider: (v, [min, max]) =>
		Math.round(min * (max / min) ** (v / 1000) * 100) / 100,
};

/** The "sounds" list as game.json writes it: one line per layer, so it can be pasted over the old one. */
export function soundsJson(recipes) {
	const line = (o) =>
		JSON.stringify(o)
			.replace(/":/g, '": ')
			.replace(/,"/g, ', "')
			.replace(/^\{/, "{ ")
			.replace(/\}$/, " }")
			.replace(/,(\d)/g, ", $1");
	const items = Object.entries(recipes).map(([name, r]) => {
		const head = line({
			name,
			gap: r.gap,
			...(r.pitch ? { pitch: r.pitch } : {}),
		}).slice(0, -2);
		return `    ${head}, "layers": [\n${r.layers.map((l) => `      ${line(l)}`).join(",\n")}\n    ] }`;
	});
	return `  "sounds": [\n${items.join(",\n")}\n  ]`;
}

/** Radix-2 FFT magnitudes of `n` samples from `x` at `start`, Hann-windowed. */
function spectrum(x, start, n) {
	const re = new Float32Array(n);
	const im = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		const s = x[start + i] ?? 0;
		re[i] = s * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
	}
	for (let i = 1, j = 0; i < n; i++) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) {
			[re[i], re[j]] = [re[j], re[i]];
			[im[i], im[j]] = [im[j], im[i]];
		}
	}
	for (let len = 2; len <= n; len <<= 1) {
		const a = (-2 * Math.PI) / len;
		for (let i = 0; i < n; i += len)
			for (let k = 0; k < len / 2; k++) {
				const wr = Math.cos(a * k);
				const wi = Math.sin(a * k);
				const p = i + k;
				const q = p + len / 2;
				const tr = re[q] * wr - im[q] * wi;
				const ti = re[q] * wi + im[q] * wr;
				re[q] = re[p] - tr;
				im[q] = im[p] - ti;
				re[p] += tr;
				im[p] += ti;
			}
	}
	const mag = new Float32Array(n / 2);
	for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
	return mag;
}

/**
 * `store` loads and saves the ?debug values; `game` is the core, the game's canvas, and `showEvent(name, x, y,
 * value)`, which floats the game's damage numbers and reaction names for a scene's events.
 */
export function addSoundGallery(audio, store, game) {
	const saved = store.load().sounds ?? {};
	/** The recipes being tuned, by name. */
	const recipes = {};
	for (const name of Object.keys(SOUNDS)) {
		const tuned = saved[name];
		recipes[name] = tuned?.layers?.length ? tuned : clone(SOUNDS[name]);
		audio.setSound(name, recipes[name]);
	}
	const names = Object.keys(recipes);
	/** The list's rows: every sound, plus a medium+ and heavy+ row for each skill event's voices. */
	const rows = voiceRows(names);
	/** The selected row, and its sound (a weight row shows its event's sound). */
	let row = names[0];
	let current = names[0];
	/** The latest render of the current sound, for drawing; null while it renders. */
	let render = null;
	/** The latest play of the selected sound: audio clock start, name, and how much it was stretched. */
	let playStart = null;
	let burstNote = "";
	/** The scene: which one ("auto" follows the selected sound), its speed, paused, and whether its other sounds play. */
	const view = { scene: "auto", speed: 1, paused: false, others: true };
	const stage = createStage(game.core, onSceneEvent);
	const checked = new Set();

	const style = document.createElement("style");
	style.textContent = `.screen, #hud { display: none !important; }
	#numbers { z-index: 60; }
	#game { right: auto !important; bottom: auto !important; z-index: 55; border-radius: 4px; }
	#snd { position: fixed; inset: 12px; z-index: 50; display: grid; grid-template-columns: 11em 1fr; gap: 10px;
	  font: 12px system-ui, sans-serif; color: ${INK}; }
	#snd .snd-card { background: #fffdf6ee; border: 1px solid ${FAINT}; border-radius: 6px; padding: 6px 10px; }
	#snd button { all: unset; cursor: pointer; padding: 1px 7px; border: 1px solid ${FAINT}; border-radius: 4px; background: #fffdf6; }
	/* The game's buttons draw their paper on ::before, inset over the button. all: unset drops the button's
	   position, so that paper would stretch over the whole page and, under a disabled (faded) button, take every
	   click. These buttons are plain, so they have none. */
	#snd button::before, #snd button::after { content: none; }
	#snd button:focus-visible { outline: 2px solid #2f6b5a; }
	#snd button.on { background: #2f6b5a; color: #fffdf6; border-color: #2f6b5a; }
	#sndList { overflow: auto; display: flex; flex-direction: column; gap: 2px; }
	#sndList label { display: flex; gap: 4px; align-items: center; padding: 1px 3px; border-radius: 3px; cursor: pointer; }
	#sndList label.sel { background: #2f6b5a22; font-weight: 600; }
	/* Not ".sub": the game's style.css has a .sub (a big subtitle). */
	#sndList label.snd-weight { padding-left: 22px; color: #7a6f5c; }
	#sndList label.snd-weight.sel { color: ${INK}; }
	#sndList .tuned::after { content: " •"; color: #b5402a; }
	#sndMain { display: flex; flex-direction: column; gap: 8px; min-width: 0; overflow: auto; }
	#sndStrip { width: 100%; height: 260px; display: block; }
	#sndScene { height: max(220px, 36vh); }
	#sndSceneBar { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; margin-bottom: 6px; }
	#sndLayers { display: grid; grid-template-columns: repeat(auto-fill, minmax(20em, 1fr)); gap: 8px; }
	#sndLayers .row { display: grid; grid-template-columns: 5.5em 1fr 4em; gap: 6px; align-items: center; }
	#sndLayers output, #sndTop output { font-variant-numeric: tabular-nums; color: ${INK}; opacity: 1; }
	#sndLayers input[type=range] { width: 100%; min-width: 0; margin: 0; }
	#sndTop { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; }
	#sndVoice .vc-bar { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; }
	#sndVoice .vc-bar input[type=range] { width: 6em; vertical-align: middle; }
	#sndVoice .vc-dim { color: #7a6f5c; }
	#sndVoice .vc-picks { display: flex; flex-wrap: wrap; gap: 4px; }
	#sndVoice .vc-pick { display: inline-flex; gap: 4px; align-items: center; padding: 1px 4px; border: 1px solid ${FAINT}; border-radius: 4px; background: #fffdf6; }
	#sndVoice .vc-pick.on { border-color: #b5402a; background: #b5402a1a; }
	#sndVoice .vc-cands { display: grid; grid-template-columns: repeat(auto-fill, minmax(17em, 1fr)); gap: 3px 10px; max-height: 18em; overflow: auto; margin-top: 4px; }
	#sndVoice .vc-cand { display: grid; grid-template-columns: auto 1fr auto; gap: 6px; align-items: center; min-width: 0; padding: 1px 0; }
	#sndVoice .vc-text { display: flex; flex-direction: column; min-width: 0; }
	#sndVoice .vc-cand .vc-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
	#sndVoice .vc-meta { font-size: 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	#sndVoice .vc-cand.heard .vc-title { color: #7a6f5c; }
	#sndVoice .vc-cand.picked .vc-title { font-weight: 600; color: #2f6b5a; }
	#sndVoice button[disabled] { opacity: 0.4; cursor: default; }
	@media (max-width: 640px) { #snd { grid-template-columns: 1fr; grid-template-rows: 8em 1fr; } }`;
	document.head.append(style);

	const root = document.createElement("div");
	root.id = "snd";
	root.innerHTML = `<div class="snd-card" id="sndList" aria-label="Sounds"></div>
	<div id="sndMain">
	  <div class="snd-card" id="sndTop"></div>
	  <div class="snd-card"><div id="sndSceneBar"></div><div id="sndScene"></div></div>
	  <div class="snd-card"><canvas id="sndStrip"></canvas></div>
	  <div class="snd-card" id="sndVoice"></div>
	  <div id="sndLayers"></div>
	</div>`;
	document.body.append(root);
	// Keys typed here stay out of the game behind the page.
	root.addEventListener("keydown", (e) => e.stopPropagation());
	const list = root.querySelector("#sndList");
	const top = root.querySelector("#sndTop");
	const layersBox = root.querySelector("#sndLayers");
	const canvas = root.querySelector("#sndStrip");
	const sceneBar = root.querySelector("#sndSceneBar");
	const sceneBox = root.querySelector("#sndScene");
	const voice = createVoicePicker({
		box: root.querySelector("#sndVoice"),
		audio,
		store,
		onChange: () => markTuned(),
	});

	const save = () => {
		const tuned = Object.fromEntries(
			names
				.filter((n) => !same(recipes[n], SOUNDS[n]))
				.map((n) => [n, recipes[n]]),
		);
		store.save({ ...store.load(), sounds: tuned });
	};

	/** After any change to the current recipe: hand it to the audio, save it, and draw it again. */
	const changed = (redraw = true) => {
		audio.setSound(current, recipes[current]);
		save();
		markTuned();
		if (redraw) refresh();
	};

	const markTuned = () => {
		for (const el of list.querySelectorAll("[data-name]")) {
			const r = el.dataset.name;
			el.classList.toggle(
				"tuned",
				(r in recipes && !same(recipes[r], SOUNDS[r])) || voice.isTuned(r),
			);
		}
	};

	function buildList() {
		list.innerHTML = `<div style="display:flex;justify-content:space-between;margin-bottom:4px"><b>Sounds</b></div>
		${rows
			.map((r) => {
				const { event, weight } = parseVoiceKey(r);
				return weight
					? `<label data-name="${r}" class="snd-weight" title="The ${event} sound, with its own voice lines for ${r.split(" ")[1]} skills"><span>${r.split(" ")[1]}</span></label>`
					: `<label data-name="${r}"><input type="checkbox" data-check="${r}" title="Pick for “Play picked together”"><span>${r.replace("_", " ")}</span></label>`;
			})
			.join("")}`;
		for (const el of list.querySelectorAll("label[data-name]"))
			el.addEventListener("click", (e) => {
				if (e.target.matches("input")) return;
				e.preventDefault();
				select(el.dataset.name);
			});
		for (const el of list.querySelectorAll("[data-check]"))
			el.onchange = () => {
				if (el.checked) checked.add(el.dataset.check);
				else checked.delete(el.dataset.check);
				buildTop();
			};
		markTuned();
	}

	/** Select a row: its sound in the top bar, layers and scene, and its voice in the voice card. */
	function select(r) {
		row = r;
		current = parseVoiceKey(r).event;
		for (const el of list.querySelectorAll("label[data-name]"))
			el.classList.toggle("sel", el.dataset.name === r);
		burstNote = "";
		buildTop();
		buildLayers();
		buildScene();
		voice.show(r);
		refresh();
	}

	/** The scene shown: the chosen one, or with "auto" the first that shows the selected sound. */
	const sceneName = () =>
		view.scene === "auto" ? sceneFor(current) : view.scene;

	/** A scene's event: play its sound (stretched to the scene's speed), and float the game's numbers. */
	function onSceneEvent(name, x, y, value) {
		game.showEvent(name, x, y, value);
		if (!name || (name !== current && !view.others)) return;
		const stretch = 1 / view.speed;
		// On a weight row, the scene's skill counts as that heavy, so its voice can be heard here.
		const weight = name === current ? parseVoiceKey(row).weight : 0;
		const t = audio.play(name, {
			stretch,
			value: Math.max(value, weight),
			speakAlways: voice.always && name === current,
		});
		if (t !== null && name === current) playStart = { t, name, stretch };
	}

	function buildScene() {
		const name = sceneName();
		stage.set(name);
		const auto = sceneFor(current);
		sceneBar.innerHTML = `<b>Scene</b>
		<select id="sndScenePick" title="The moment replayed with the sound">
		  <option value="auto">${auto ? `Auto: ${SCENES[auto].label}` : "Auto: none shows this sound"}</option>
		  ${Object.entries(SCENES)
				.map(
					([n, sc]) =>
						`<option value="${n}" ${view.scene === n ? "selected" : ""}>${sc.label}</option>`,
				)
				.join("")}
		</select>
		<span>${SPEEDS.map((v) => `<button type="button" data-speed="${v}" class="${v === view.speed ? "on" : ""}" title="Run the scene at ${v * 100}% speed; sounds stretch to match">${v === 1 ? "1×" : v === 0.5 ? "½×" : "¼×"}</button>`).join(" ")}</span>
		<button type="button" id="sndPause">${view.paused ? "▶ Run scene" : "❚❚ Pause scene"}</button>
		<button type="button" id="sndRestart" title="Start the scene again">↺ Restart</button>
		<label title="Also play the scene's other sounds, not only the selected one"><input type="checkbox" id="sndOthers" ${view.others ? "checked" : ""}> other sounds</label>
		<span style="color:#7a6f5c">${name ? "" : "No scene shows this sound yet; the player just stands there."}</span>`;
		sceneBar.querySelector("#sndScenePick").onchange = (e) => {
			view.scene = e.target.value;
			buildScene();
		};
		for (const b of sceneBar.querySelectorAll("[data-speed]"))
			b.onclick = () => {
				view.speed = +b.dataset.speed;
				buildScene();
			};
		sceneBar.querySelector("#sndPause").onclick = () => {
			view.paused = !view.paused;
			buildScene();
		};
		sceneBar.querySelector("#sndRestart").onclick = () => stage.restart();
		sceneBar.querySelector("#sndOthers").onchange = (e) => {
			view.others = e.target.checked;
		};
		audio.unlock();
	}

	/** Lay the game's canvas over the scene's box, which moves when the page scrolls or resizes. */
	function placeCanvas() {
		const r = sceneBox.getBoundingClientRect();
		const c = game.canvas.style;
		c.left = `${r.left}px`;
		c.top = `${r.top}px`;
		c.width = `${r.width}px`;
		c.height = `${r.height}px`;
	}

	async function play() {
		await audio.unlock();
		const t = audio.play(current);
		if (t !== null) playStart = { t, name: current };
		else if (!audio.running)
			burstNote = audio.muted
				? "Sound is off in the game's settings."
				: "Click once to let the browser play sound.";
		if (!audio.running) buildTop();
	}

	async function burst() {
		await audio.unlock();
		let played = 0;
		let i = 0;
		const tick = () => {
			const t = audio.play(current);
			if (t !== null) {
				played++;
				if (i === 0) playStart = { t, name: current };
			}
			if (++i < BURST.count) setTimeout(tick, BURST.every * 1000);
			else {
				burstNote = `Burst: ${played} of ${BURST.count} played, ${BURST.count - played} dropped by the gap (one every ${BURST.every * 1000} ms).`;
				buildTop();
			}
		};
		tick();
	}

	async function playPicked() {
		await audio.unlock();
		for (const n of checked) audio.play(n);
	}

	function buildTop() {
		const r = recipes[current];
		top.innerHTML = `<b style="font-size:14px">${current.replace("_", " ")}</b>
		<button type="button" id="sndPlay" title="Play (Space)">▶ Play</button>
		<button type="button" id="sndBurst" title="Play it ${BURST.count} times, one every ${BURST.every * 1000} ms, like a crowded fight">Burst ×${BURST.count}</button>
		<button type="button" id="sndPicked" ${checked.size ? "" : "disabled"} title="Play every ticked sound at once">Play picked together (${checked.size})</button>
		<label title="Shortest time between two plays of this sound; plays sooner are dropped">gap <input id="sndGap" type="range" min="0" max="0.3" step="0.005" value="${r.gap}"> <output>${r.gap}</output> s</label>
		${r.pitch ? `<span title="Each play steps through these frequency multipliers">pitch steps: ${r.pitch.join(", ")}</span>` : ""}
		<span style="flex:1"></span>
		<button type="button" id="sndReset" title="Back to the recipe in content/game.json">Reset sound</button>
		<button type="button" id="sndResetAll" title="Every sound and voice back to content/game.json, and forget the tuned ones saved in this browser">Reset all</button>
		<button type="button" id="sndCopy" title="Copy the whole sounds and voices lists, to paste over the two in content/game.json">Copy values</button>
		<button type="button" id="sndGame" title="Play the game with the tuned sounds (?debug)">Play the game</button>
		<div style="flex-basis:100%;color:#7a6f5c">${burstNote || "Space plays, up and down pick a sound. Tune by ear in a normal browser: a background or throttled tab plays sound late."}</div>`;
		top.querySelector("#sndPlay").onclick = play;
		top.querySelector("#sndBurst").onclick = burst;
		top.querySelector("#sndPicked").onclick = playPicked;
		const gap = top.querySelector("#sndGap");
		gap.oninput = () => {
			r.gap = +gap.value;
			gap.nextElementSibling.textContent = r.gap;
			changed(false);
		};
		top.querySelector("#sndReset").onclick = () => {
			recipes[current] = clone(SOUNDS[current]);
			changed(false);
			select(row);
		};
		top.querySelector("#sndResetAll").onclick = () => {
			for (const n of names) {
				recipes[n] = clone(SOUNDS[n]);
				audio.setSound(n, recipes[n]);
			}
			const rest = store.load();
			delete rest.sounds;
			store.save(rest);
			voice.resetAll();
			markTuned();
			select(row);
		};
		top.querySelector("#sndCopy").onclick = () => {
			const text = `${soundsJson(recipes)},\n${voice.json()}`;
			const note = (msg) => {
				burstNote = msg;
				buildTop();
			};
			(navigator.clipboard?.writeText(text) ?? Promise.reject())
				.then(() =>
					note(
						'Copied the "sounds" and "voices" lists: paste them over the two at the end of content/game.json, then run ./build.sh.',
					),
				)
				.catch(() => {
					console.log(text);
					note(
						"The browser refused the clipboard, so the list is in the console instead.",
					);
				});
		};
		top.querySelector("#sndGame").onclick = () => {
			location.search = "?debug";
		};
	}

	function buildLayers() {
		const r = recipes[current];
		layersBox.innerHTML = "";
		r.layers.forEach((l, i) => {
			const card = document.createElement("div");
			card.className = "snd-card";
			card.style.borderLeft = `4px solid ${LAYER_COLORS[i % LAYER_COLORS.length]}`;
			const buf = l.kind === "sample" ? sample(l.file) : null;
			const choice =
				l.kind === "noise"
					? `filter <select data-pick="filter">${["bandpass", "lowpass", "highpass"].map((v) => `<option ${v === l.filter ? "selected" : ""}>${v}</option>`).join("")}</select>`
					: l.kind === "tone"
						? `wave <select data-pick="wave">${["sine", "triangle", "sawtooth", "square"].map((v) => `<option ${v === l.wave ? "selected" : ""}>${v}</option>`).join("")}</select>`
						: `<span title="assets/sounds/${l.file}">${l.file}${buf ? ` (${buf.duration.toFixed(2)} s)` : " (not loaded)"}</span>`;
			const fields = KIND_FIELDS[l.kind];
			// A sample's length and start slide over the whole file.
			const range = (k) =>
				buf && (k === "dur" || k === "start")
					? [
							FIELDS[k][0],
							Math.max(FIELDS[k][1], round(buf.duration)),
							FIELDS[k][2],
						]
					: FIELDS[k];
			card.innerHTML = `<div style="display:flex;gap:6px;align-items:center;margin-bottom:4px">
			  <b>${i + 1}. ${l.kind}</b> ${choice}<span style="flex:1"></span>
			  <button type="button" data-remove ${r.layers.length > 1 ? "" : "disabled"} title="Remove this layer">✕</button></div>
			  ${fields
					.map((k) => {
						const [min, max, step] = range(k);
						const v = LOG_FIELDS.has(k)
							? logField.toSlider(l[k], FIELDS[k])
							: l[k];
						return `<div class="row"><label for="snd_${i}_${k}">${LABELS[k]}</label>
				<input id="snd_${i}_${k}" data-field="${k}" type="range" min="${LOG_FIELDS.has(k) ? 0 : min}" max="${LOG_FIELDS.has(k) ? 1000 : max}" step="${LOG_FIELDS.has(k) ? 1 : step}" value="${v}">
				<output>${l[k]}</output></div>`;
					})
					.join("")}`;
			for (const el of card.querySelectorAll("[data-field]")) {
				const k = el.dataset.field;
				el.oninput = () => {
					l[k] = LOG_FIELDS.has(k)
						? logField.fromSlider(+el.value, FIELDS[k])
						: round(+el.value);
					if (k === "attack" || k === "dur")
						l.attack = Math.min(l.attack, round(l.dur * 0.9));
					el.nextElementSibling.textContent = l[k];
					changed();
				};
			}
			const pick = card.querySelector("[data-pick]");
			if (pick)
				pick.onchange = (e) => {
					l[e.target.dataset.pick] = e.target.value;
					changed();
				};
			card.querySelector("[data-remove]").onclick = () => {
				r.layers.splice(i, 1);
				changed();
				buildLayers();
			};
			layersBox.append(card);
		});
		const add = document.createElement("div");
		add.className = "snd-card";
		add.style.cssText = "display:flex;gap:6px;align-items:center";
		add.style.flexWrap = "wrap";
		add.innerHTML = `Add a layer: <button type="button" data-add="noise">+ noise</button><button type="button" data-add="tone">+ tone</button>
		<span style="border-left:1px solid ${FAINT};align-self:stretch"></span>
		<button type="button" id="sndSample" title="Upload an audio file (or drop one on this page): the local server converts it to mono MP3 and saves it into assets/sounds/">+ sample</button>
		<label title="Your own recording, or a CC0 sound (decision 0009)">license <select id="sndLicense">${["own", "CC0"].map((v) => `<option ${v === upload.license ? "selected" : ""}>${v}</option>`).join("")}</select></label>
		<input id="sndSource" placeholder="${upload.license === "own" ? "what it is (optional)" : "link to the CC0 sound"}" value="${upload.source.replace(/"/g, "&quot;")}" style="flex:1;min-width:10em">
		<input type="file" id="sndFile" accept="audio/*" hidden>
		<div style="flex-basis:100%;color:${upload.error ? "#b5402a" : "#7a6f5c"}">${upload.note}</div>`;
		for (const b of add.querySelectorAll("[data-add]"))
			b.onclick = () => {
				r.layers.push(clone(LAYER_DEFAULTS[b.dataset.add]));
				changed();
				buildLayers();
			};
		const fileInput = add.querySelector("#sndFile");
		add.querySelector("#sndSample").onclick = () => fileInput.click();
		fileInput.onchange = () => {
			if (fileInput.files[0]) uploadSample(fileInput.files[0]);
		};
		add.querySelector("#sndLicense").onchange = (e) => {
			upload.license = e.target.value;
			buildLayers();
		};
		add.querySelector("#sndSource").oninput = (e) => {
			upload.source = e.target.value;
		};
		layersBox.append(add);
	}

	/** The upload form's state, kept across rebuilds. */
	const upload = {
		license: "own",
		source: "",
		note: "Drop an audio file on this page, or press + sample. Uploading needs npm start and ffmpeg.",
		error: false,
	};
	const uploadNote = (note, error = false) => {
		upload.note = note;
		upload.error = error;
		buildLayers();
	};

	/** Send a file to the local server, then add a layer that plays the saved file from its start. */
	async function uploadSample(file) {
		const name = current;
		uploadNote(`Uploading and converting ${file.name}…`);
		let res;
		let body;
		try {
			const q = new URLSearchParams({
				name: file.name,
				license: upload.license,
				source: upload.source,
			});
			res = await fetch(`api/sounds?${q}`, { method: "POST", body: file });
			body = await res.json().catch(() => ({}));
		} catch (err) {
			uploadNote(`Upload failed: ${err.message}`, true);
			return;
		}
		if (!res.ok) {
			uploadNote(
				body.error ??
					"Uploading needs the local server: run npm start and open this page from it.",
				true,
			);
			return;
		}
		await loadSamples([body.file]);
		const buf = sample(body.file);
		if (!buf) {
			uploadNote(
				`Saved ${body.file}, but the browser could not decode it.`,
				true,
			);
			return;
		}
		recipes[name].layers.push({
			kind: "sample",
			file: body.file,
			delay: 0,
			attack: 0,
			dur: round(buf.duration),
			start: 0,
			rate: 1,
			gain: 0.5,
		});
		upload.source = "";
		upload.note = `Saved assets/sounds/${body.file} (${Math.ceil(body.bytes / 1024)} KB, ${buf.duration.toFixed(2)} s) and listed it in SOURCES.md. Commit both with the copied values.`;
		upload.error = false;
		if (name === current) {
			changed();
			buildLayers();
		} else {
			audio.setSound(name, recipes[name]);
			save();
			markTuned();
		}
	}

	// Dropping an audio file anywhere on the page uploads it as a sample for the selected sound.
	root.addEventListener("dragover", (e) => {
		if ([...(e.dataTransfer?.items ?? [])].some((i) => i.kind === "file"))
			e.preventDefault();
	});
	root.addEventListener("drop", (e) => {
		const file = e.dataTransfer?.files?.[0];
		if (!file) return;
		e.preventDefault();
		uploadSample(file);
	});

	// Rendering is async and sliders fire fast, so only the newest render is kept.
	let renderId = 0;
	let rendering = false;
	let again = false;
	async function refresh() {
		if (rendering) {
			again = true;
			return;
		}
		rendering = true;
		const id = ++renderId;
		const recipe = recipes[current];
		try {
			const out = await renderSound(recipe);
			if (id === renderId) render = { ...out, recipe: clone(recipe) };
		} catch (err) {
			console.error(err);
		}
		rendering = false;
		if (again) {
			again = false;
			refresh();
		}
	}

	/** The strip without the playhead, drawn again only when the render or the size changes. */
	const cache = document.createElement("canvas");
	let cached = null;
	let layout = null;

	/** Draw the strip: the cached picture, then the playhead on top. */
	function draw() {
		const dpr = window.devicePixelRatio || 1;
		const w = canvas.clientWidth;
		const h = canvas.clientHeight;
		if (canvas.width !== Math.round(w * dpr))
			canvas.width = Math.round(w * dpr);
		if (canvas.height !== Math.round(h * dpr))
			canvas.height = Math.round(h * dpr);
		const g = canvas.getContext("2d");
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.clearRect(0, 0, canvas.width, canvas.height);
		if (!render || w < 100 || h < 100) return;
		const key = `${w}x${h}@${dpr}`;
		if (cached?.render !== render || cached.key !== key) {
			cache.width = canvas.width;
			cache.height = canvas.height;
			const c = cache.getContext("2d");
			c.setTransform(dpr, 0, 0, dpr, 0, 0);
			layout = drawStatic(c, w, h);
			cached = { render, key };
		}
		g.drawImage(cache, 0, 0);
		g.setTransform(dpr, 0, 0, dpr, 0, 0);
		const { x, span, top, bottom } = layout;
		const now = audio.now();
		if (playStart && playStart.name === current && now !== null) {
			const t = (now - playStart.t) / (playStart.stretch ?? 1);
			if (t >= 0 && t <= span) {
				g.strokeStyle = "#b5402a";
				g.lineWidth = 2;
				g.beginPath();
				g.moveTo(x(t), top);
				g.lineTo(x(t), bottom);
				g.stroke();
			}
		}
	}

	/** Time ruler, waveform, one envelope lane per layer, the gap and a spectrogram. Returns the time axis. */
	function drawStatic(g, w, h) {
		const { samples, sampleRate, recipe } = render;
		const left = 64;
		const plotW = w - left - 24;
		// The time axis covers the sound plus a little tail, at least 100 ms so short sounds are readable.
		const span = Math.max(0.1, soundLength(recipe) * 1.08);
		const x = (t) => left + (t / span) * plotW;
		const lanes = recipe.layers.length;
		const rulerH = 16;
		const waveH = 80;
		const laneH = Math.max(14, Math.min(26, 70 / lanes));
		const envTop = rulerH + waveH + 6;
		const specTop = envTop + lanes * laneH + 6;
		const specH = h - specTop - 2;
		g.font = "11px system-ui, sans-serif";
		g.textBaseline = "middle";

		// Ruler.
		const tick = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1].find(
			(s) => span / s <= 12,
		);
		g.strokeStyle = FAINT;
		g.fillStyle = "#7a6f5c";
		for (let t = 0; t <= span + 1e-9; t += tick) {
			g.beginPath();
			g.moveTo(x(t), rulerH - 4);
			g.lineTo(x(t), h);
			g.globalAlpha = 0.35;
			g.stroke();
			g.globalAlpha = 1;
			g.fillText(`${Math.round(t * 1000)}`, x(t) + 2, 7);
		}
		g.fillText("ms", 4, 7);

		// Waveform: the min and max of each pixel column, zoomed so the loudest point fills the lane (most sounds
		// are quiet). The clipping line at ±1 shows once the zoom reaches it.
		const mid = rulerH + waveH / 2;
		g.fillText("wave", 4, mid);
		let peak = 0;
		for (let i = 0; i < samples.length; i++)
			peak = Math.max(peak, Math.abs(samples[i]));
		const scale = (waveH / 2 - 1) * (peak > 1 ? 1 : 1 / Math.max(peak, 0.02));
		g.strokeStyle = "#b5402a";
		g.setLineDash([3, 3]);
		if (peak >= 0.98)
			for (const y of [mid - waveH / 2 + 1, mid + waveH / 2 - 1]) {
				g.beginPath();
				g.moveTo(left, y);
				g.lineTo(left + plotW, y);
				g.stroke();
			}
		g.setLineDash([]);
		g.strokeStyle = FAINT;
		g.beginPath();
		g.moveTo(left, mid);
		g.lineTo(left + plotW, mid);
		g.stroke();
		g.fillStyle = INK;
		for (let px = 0; px < plotW; px++) {
			const a = Math.floor((px / plotW) * span * sampleRate);
			const b = Math.min(
				samples.length,
				Math.floor(((px + 1) / plotW) * span * sampleRate),
			);
			let lo = 0;
			let hi = 0;
			for (let i = a; i < b; i++) {
				const s = samples[i];
				if (s < lo) lo = s;
				if (s > hi) hi = s;
			}
			const y0 = mid - Math.min(1, hi) * scale;
			const y1 = mid - Math.max(-1, lo) * scale;
			g.fillRect(left + px, y0, 1, Math.max(1, y1 - y0));
		}
		g.fillStyle = peak > 1 ? "#b5402a" : "#7a6f5c";
		g.textAlign = "right";
		g.fillText(
			`peak ${peak.toFixed(2)} at full volume${peak > 1 ? ", clips" : `, drawn ×${(1 / Math.max(peak, 0.02)).toFixed(1)}`}`,
			left + plotW,
			rulerH + 6,
		);
		g.textAlign = "left";

		// Envelopes: each layer's volume over time, as drawn by scheduleSound, labelled with its sweep.
		// Envelope heights are relative to the loudest layer, so layers compare at a glance.
		const loudest = Math.max(0.0001, ...recipe.layers.map((l) => l.gain));
		recipe.layers.forEach((l, i) => {
			const y = envTop + i * laneH;
			const color = LAYER_COLORS[i % LAYER_COLORS.length];
			g.fillStyle = color;
			g.fillText(`${i + 1} ${l.kind}`, 4, y + laneH / 2);
			const t0 = l.delay;
			const t1 = l.delay + l.dur;
			const amp = (t) => {
				if (t < t0 || t > t1) return 0;
				const peakG = Math.max(0.0001, l.gain);
				if (l.attack > 0 && t < t0 + l.attack)
					return 0.0001 * (peakG / 0.0001) ** ((t - t0) / l.attack);
				const a = t0 + l.attack;
				if (l.kind === "sample") {
					// Held, then a short fade (scheduleSound's release).
					const release = Math.min(SAMPLE_RELEASE, (l.dur - l.attack) / 2);
					return t < t1 - release
						? peakG
						: (peakG * (t1 - t)) / Math.max(1e-6, release);
				}
				return peakG * (0.001 / peakG) ** ((t - a) / Math.max(1e-6, t1 - a));
			};
			g.beginPath();
			g.moveTo(x(t0), y + laneH - 1);
			for (let px = Math.floor(x(t0)); px <= Math.ceil(x(t1)); px++) {
				const t = ((px - left) / plotW) * span;
				g.lineTo(
					px,
					y + laneH - 1 - Math.min(1, amp(t) / loudest) * (laneH - 3),
				);
			}
			g.lineTo(x(t1), y + laneH - 1);
			g.globalAlpha = 0.35;
			g.fill();
			g.globalAlpha = 1;
			g.strokeStyle = color;
			g.stroke();
			g.fillStyle = INK;
			const hz =
				l.f0 === l.f1
					? `${Math.round(l.f0)} Hz`
					: `${Math.round(l.f0)}→${Math.round(l.f1)} Hz`;
			const label =
				l.kind === "sample"
					? `${l.file} from ${l.start} s${l.rate === 1 ? "" : ` ×${l.rate}`}`
					: `${l.kind === "noise" ? l.filter : l.wave} ${hz}`;
			g.fillText(
				label,
				l.kind === "sample"
					? x(t0) + 4
					: Math.min(x(t1) + 4, left + plotW - 120),
				y + laneH / 2,
			);
		});

		// Spectrogram, on a log frequency axis from 40 Hz to 12 kHz.
		if (specH > 20 && plotW > 20) {
			const n = 512;
			const fMin = 40;
			const fMax = 12000;
			g.fillStyle = "#7a6f5c";
			g.fillText("Hz", 4, specTop + 6);
			for (const f of [100, 1000, 10000]) {
				const fy =
					specTop + specH * (1 - Math.log(f / fMin) / Math.log(fMax / fMin));
				g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, 30, fy);
			}
			const cols = Math.floor(Math.min(plotW, 400));
			const rows = Math.floor(Math.min(specH, 120));
			const img = g.createImageData(cols, rows);
			for (let c = 0; c < cols; c++) {
				const t = (c / cols) * span;
				const start = Math.floor(t * sampleRate) - n / 2;
				const mag = spectrum(samples, Math.max(0, start), n);
				for (let rI = 0; rI < rows; rI++) {
					const f = fMin * (fMax / fMin) ** (1 - rI / rows);
					const bin = Math.min(
						mag.length - 1,
						Math.round((f / sampleRate) * n),
					);
					// A full-scale sine reads about 0 dB: the Hann window keeps a quarter of n.
					const db = 20 * Math.log10(mag[bin] / (n / 4) + 1e-9);
					const v = Math.max(0, Math.min(1, (db + 70) / 60));
					const o = (rI * cols + c) * 4;
					img.data[o] = 43;
					img.data[o + 1] = 38;
					img.data[o + 2] = 34;
					img.data[o + 3] = Math.round(v * 230);
				}
			}
			const off = new OffscreenCanvas(cols, rows);
			off.getContext("2d").putImageData(img, 0, 0);
			g.imageSmoothingEnabled = true;
			g.drawImage(off, left, specTop, plotW, specH);
		}

		// The gap: a second play of this sound sooner than this is dropped.
		if (recipe.gap > 0) {
			g.strokeStyle = "#c28a2c";
			g.beginPath();
			g.moveTo(x(recipe.gap), rulerH);
			g.lineTo(x(recipe.gap), rulerH + waveH);
			g.stroke();
			g.fillStyle = "#c28a2c";
			g.fillText("gap", x(recipe.gap) + 2, rulerH + waveH - 6);
		}
		return { x, span, top: rulerH, bottom: h };
	}

	// Space plays; up and down pick a sound. Typing in a field or a focused button keeps its own keys.
	window.addEventListener(
		"keydown",
		(e) => {
			if (
				e.target.matches?.(
					"select, input:not([type=range]):not([type=checkbox])",
				)
			)
				return;
			const i = rows.indexOf(row);
			if (e.code === "Space") play();
			else if (e.code === "ArrowDown")
				select(rows[Math.min(rows.length - 1, i + 1)]);
			else if (e.code === "ArrowUp") select(rows[Math.max(0, i - 1)]);
			else return;
			e.preventDefault();
			e.stopImmediatePropagation();
		},
		true,
	);

	buildList();
	select(current);

	/**
	 * Call every frame with its length in seconds: runs the scene and redraws the strip (the playhead moves while a
	 * sound plays). Returns true, since the scene drives the core; the frame loop leaves it alone.
	 */
	let started = false;
	return function tick(dt) {
		// The title screen resets the core after this page is set up, so the scene starts on the first frame.
		if (!started) {
			started = true;
			stage.restart();
		}
		placeCanvas();
		if (!view.paused) stage.step(dt * view.speed);
		draw();
		voice.tick();
		return true;
	};
}
