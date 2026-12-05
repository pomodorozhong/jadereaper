// The comic effects gallery (?fx, #69): a moment of the game replayed on a loop (src/stage.js) with sliders for the
// comic hit effects and the hit-stop (comic.numbers in content/game.json, sent with jr_set_comic). Every hit gets
// one effect, by its damage: touch marks, or a small paper star (core/src/comic.rs). Run the scene
// at ½× or ¼×, or pause it and step a frame at a time, to see each drawing. Tuned values are kept in this browser
// with the ?debug values (key "comic"), so ?debug plays with them; "Copy values" gives the "comic" block for
// content/game.json.
import { COMIC, COMIC_KEYS, SKILLS } from "./content.js";
import { createStage, SCENES } from "./stage.js";

/** The sections of the settings, in order, each with a line saying what it is for. */
const GROUPS = [
	[
		"Which hit gets what",
		"Every hit gets one effect, by damage only, whether or not it kills: touch marks, or from the star damage the paper star instead.",
	],
	[
		"Touch marks",
		"Small broken star outlines round the point of contact, drawn as spikes that don't join up.",
	],
	[
		"Mark shape",
		"Sizes and widths are shares of the cluster's radius. Start from a shape, then fine-tune.",
	],
	[
		"Marks between drawings",
		"How much the marks change from one drawing to the next. 0 keeps them where the first drawing put them.",
	],
	["Paper star", "A small star cut from plain paper, instead of the marks."],
	[
		"Star between drawings",
		"How much the paper star changes from one drawing to the next. 0 keeps it as its first drawing put it.",
	],
	[
		"Hit stop",
		"The freeze on contact, in 60 Hz frames. It changes the run, unlike the drawings.",
	],
	["Kills", "A kill keeps the effect its damage gives, a little bigger."],
	["Every drawing", "Each effect is a few drawings, each held a few frames."],
];
/** Slider ranges per number: [min, max, step, section, help]. */
const RANGES = {
	star_damage: [
		1,
		999,
		1,
		0,
		"From this damage, a hit gets the paper star instead of touch marks (999: never)",
	],
	touch_size: [6, 120, 1, 1, "Radius of the cluster of marks"],
	ink: [0, 1, 0.05, 1, "How strong the marks are"],
	touch_paper: [
		0,
		1,
		1,
		1,
		"1: the strokes are cut from paper, with a white margin that reads on dark enemies; 0: flat ink",
	],
	touch_drawings: [1, 8, 1, 1, "Drawings the marks show"],
	touch_count: [1, 8, 1, 2, "How many stars in the cluster"],
	touch_spread: [
		0,
		1,
		0.01,
		2,
		"How far the stars sit from the point of contact",
	],
	touch_mark: [0.1, 1, 0.01, 2, "How big each star is"],
	touch_width: [
		0.2,
		6,
		0.1,
		2,
		"Stroke half-width in world units (never under 1.5 pixels)",
	],
	touch_spikes: [3, 16, 1, 2, "Spikes on each star"],
	touch_inner: [
		0,
		0.9,
		0.01,
		2,
		"How deep the dips between spikes go (smaller: longer spikes)",
	],
	touch_gap: [
		0,
		0.9,
		0.01,
		2,
		"How much of each stroke is left out next to the dip, so spikes don't join (0: a closed star)",
	],
	touch_missing: [0, 0.8, 0.01, 2, "Share of spikes left out at random"],
	touch_settle: [
		0,
		8,
		1,
		3,
		"The drawing from which the marks hold still (0: the first drawing stays all along)",
	],
	touch_move: [0, 1, 0.01, 3, "How far each star moves between drawings"],
	touch_resize: [
		0,
		1,
		0.01,
		3,
		"How much each star's size changes between drawings",
	],
	touch_spin: [
		0,
		1,
		0.01,
		3,
		"How much each star turns between drawings (1: any angle)",
	],
	touch_reshape: [
		0,
		1,
		1,
		3,
		"1: the spikes are redrawn each drawing; 0: each star keeps its spikes",
	],
	touch_pop: [
		0.5,
		2,
		0.05,
		3,
		"How big the first drawing is (1: the same as the rest)",
	],
	touch_stagger: [
		0,
		4,
		1,
		3,
		"The stars come in one after another, this many drawings apart (0: together)",
	],
	star_size: [6, 120, 1, 4, "Radius of the star"],
	star_spikes: [5, 24, 1, 4, "Spikes on the star"],
	star_drawings: [1, 30, 1, 4, "Drawings the star shows"],
	star_hold: [
		1,
		12,
		1,
		4,
		"Frames each drawing of the star is held, so it can stay longer than the marks (star drawings × star hold = how long it shows)",
	],
	light_stop: [0, 12, 1, 6, "Hit stop of a ray hit under the heavy damage"],
	heavy_damage: [1, 120, 1, 6, "From this damage, a ray hit freezes longer"],
	heavy_stop: [0, 12, 1, 6, "Hit stop of a ray hit from the heavy damage"],
	star_stop: [0, 16, 1, 6, "Hit stop of a paper-star hit"],
	kill_stop: [0, 16, 1, 6, "A kill freezes at least this many frames"],
	kill_size: [1, 2, 0.05, 7, "How much bigger a kill's effect is"],
	hold: [
		1,
		8,
		1,
		8,
		"60 Hz frames each touch-mark drawing is held (the star has its own, star hold): 1 is a new drawing every frame, 5 is film on twos",
	],
	jitter: [0, 2, 0.05, 8, "How far each drawing turns at random, in radians"],
	shrink: [
		0,
		0.4,
		0.01,
		8,
		"How much smaller each drawing is than the one before",
	],
	lift: [
		0,
		1.5,
		0.05,
		8,
		"How high up the body the hit lands, in body heights",
	],
	star_settle: [
		0,
		30,
		1,
		5,
		"The drawing from which the star holds still (0: the first drawing stays all along)",
	],
	star_move: [
		0,
		1,
		0.01,
		5,
		"How far the star moves between drawings, in its own radii",
	],
	star_resize: [
		0,
		1,
		0.01,
		5,
		"How much the star's size changes between drawings",
	],
	star_spin: [
		0,
		1,
		0.01,
		5,
		"How much the star turns between drawings (1: any angle)",
	],
	star_reshape: [
		0,
		1,
		1,
		5,
		"1: the spikes are redrawn each drawing; 0: the star keeps its spikes",
	],
	star_pop: [
		0.5,
		2,
		0.05,
		5,
		"How big the first drawing is (1: the same as the rest)",
	],
};
const SPEEDS = [1, 0.5, 0.25];
/** Mark shapes to start from: each sets only the touch_* shape numbers. */
const TOUCH_SHAPES = {
	Peni: {},
	Single: { touch_count: 1, touch_spread: 0, touch_mark: 0.7 },
	Spiky: { touch_spikes: 10, touch_inner: 0.3 },
	Open: { touch_gap: 0.55 },
	Closed: { touch_gap: 0, touch_missing: 0 },
	Busy: { touch_count: 4, touch_spread: 0.75, touch_mark: 0.3 },
};
/** How much an effect changes between drawings, to start from: each sets only these numbers, by their names
 * after the touch_ or star_ prefix (a name an effect lacks, such as the star's stagger, is skipped). */
const MOTIONS = {
	Still: { settle: 0, move: 0, resize: 0, spin: 0, reshape: 0 },
	Gentle: { settle: 2, move: 0.1, resize: 0.1, spin: 0.15, reshape: 1 },
	Lively: { settle: 8, move: 0.6, resize: 0.5, spin: 0.6, reshape: 1 },
};
const MOTION_KEYS = [
	"settle",
	"move",
	"resize",
	"spin",
	"reshape",
	"pop",
	"stagger",
];
const TOUCH_KEYS = [
	"touch_count",
	"touch_spread",
	"touch_mark",
	"touch_width",
	"touch_spikes",
	"touch_inner",
	"touch_gap",
	"touch_missing",
];
export const PRESETS = {
	default: {
		label: "Touch marks + paper star",
		tip: "The defaults: touch marks on every hit, the paper star instead from 30 damage",
	},
	touch_only: {
		label: "Touch marks only",
		tip: "Never the paper star",
		numbers: { star_damage: 999 },
	},
	whisper: {
		label: "Whisper",
		tip: "Fainter and smaller, held briefly",
		numbers: {
			ink: 0.45,
			touch_size: 18,
			star_size: 13,
			hold: 3,
			star_drawings: 2,
		},
	},
};
const STEP = 1 / 60;
const INK = "#2b2622";
const FAINT = "#b9ae95";
/** The scenes that show comic effects, first the one shown at the start. */
const FX_SCENES = [
	"lunge_through",
	"cleave",
	"pulse",
	"swing",
	"cleave_kill",
	"kill",
	"talisman",
];

const hex = (v) =>
	Math.round(Math.min(1, Math.max(0, v)) * 255)
		.toString(16)
		.padStart(2, "0");
const toHex = (r, g, b) => `#${hex(r)}${hex(g)}${hex(b)}`;
const fromHex = (h) =>
	[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const round = (v) => Math.round(v * 1000) / 1000;

/** Apply tuned comic values (from this browser's ?debug store) to the core, and the marks' shape to the renderer. */
export function applyComic(core, renderer, tuned) {
	const numbers = { ...COMIC.numbers, ...(tuned?.numbers ?? {}) };
	COMIC_KEYS.forEach((k, i) => {
		core.jr_set_comic(i, numbers[k]);
	});
	renderer?.setTouch(numbers);
	return numbers;
}

/** Set up the page. `game` gives the core, the canvas and the renderer. Returns the frame tick. */
export function addFxGallery(store, game) {
	const { core, canvas, renderer } = game;
	const saved = store.load().comic ?? {};
	const tuned = { numbers: { ...COMIC.numbers, ...(saved.numbers ?? {}) } };
	const view = {
		scene: FX_SCENES[0],
		speed: 0.5,
		paused: false,
		preset: "",
		note: "",
	};
	// A new seed every loop, so each drawing's variant can be judged over a few loops.
	const stage = createStage(core, () => {}, { seeds: true });

	function save() {
		const all = store.load();
		const numbers = Object.fromEntries(
			Object.entries(tuned.numbers).filter(
				// Numbers no longer used (renamed or dropped) are left behind.
				([k, v]) => k in COMIC.numbers && v !== COMIC.numbers[k],
			),
		);
		all.comic = { numbers };
		store.save(all);
	}
	const changed = () => {
		applyComic(core, renderer, tuned);
		save();
	};

	const style = document.createElement("style");
	style.textContent = `.screen, #hud { display: none !important; }
	#numbers { z-index: 60; }
	#game { right: auto !important; bottom: auto !important; z-index: 55; border-radius: 4px; }
	#fxg { position: fixed; inset: 12px; z-index: 50; display: grid; grid-template-columns: minmax(23em, 27em) 1fr; gap: 10px;
	  font: 12px system-ui, sans-serif; color: ${INK}; }
	#fxg .fx-card { background: #fffdf6ee; border: 1px solid ${FAINT}; border-radius: 6px; padding: 6px 10px; }
	#fxg button { all: unset; cursor: pointer; padding: 1px 7px; border: 1px solid ${FAINT}; border-radius: 4px; background: #fffdf6; }
	#fxg button::before, #fxg button::after { content: none; }
	#fxg button:focus-visible { outline: 2px solid #2f6b5a; }
	#fxg button.on { background: #2f6b5a; color: #fffdf6; border-color: #2f6b5a; }
	#fxSide { overflow: auto; display: flex; flex-direction: column; gap: 8px; }
	#fxSide section { border-top: 1px solid ${FAINT}; padding-top: 4px; }
	#fxSide section:first-child { border-top: none; }
	#fxSide h3 { font: 600 13px system-ui, sans-serif; margin: 4px 0 0; color: #2f6b5a; }
	#fxSide .about { margin: 0 0 4px; color: #7a6f5c; }
	#fxSide .ladder { border-collapse: collapse; margin: 2px 0; font-variant-numeric: tabular-nums; }
	#fxSide .ladder td, #fxSide .ladder th { padding: 0 10px 0 0; text-align: left; }
	#fxSide .ladder th { color: #7a6f5c; font-weight: 500; }
	#fxSide .row { display: grid; grid-template-columns: 7.5em minmax(5em, 1fr) 3.4em 1.8em; gap: 6px; align-items: center; }
	#fxSide .row input[type=range] { width: 100%; min-width: 0; margin: 0; }
	#fxSide output { font-variant-numeric: tabular-nums; }
	#fxSide .tuned label::after { content: " •"; color: #b5402a; }
	#fxMain { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
	#fxBar { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
	#fxScene { flex: 1; min-height: 240px; }
	#fxNote { color: #7a6f5c; }
	@media (max-width: 720px) { #fxg { grid-template-columns: 1fr; grid-template-rows: 45vh 1fr; } }`;
	document.head.append(style);

	const root = document.createElement("div");
	root.id = "fxg";
	root.innerHTML = `<div class="fx-card" id="fxSide" aria-label="Comic effect settings"></div>
	<div id="fxMain">
	  <div class="fx-card"><div id="fxBar"></div><div id="fxNote"></div></div>
	  <div class="fx-card" id="fxScene"></div>
	</div>`;
	document.body.append(root);
	root.addEventListener("keydown", (e) => e.stopPropagation());
	const side = root.querySelector("#fxSide");
	const bar = root.querySelector("#fxBar");
	const note = root.querySelector("#fxNote");
	const sceneBox = root.querySelector("#fxScene");

	function row(k) {
		const [min, max, step, , help] = RANGES[k];
		const value = tuned.numbers[k];
		const dflt = COMIC.numbers[k];
		return `<div class="row ${value !== dflt ? "tuned" : ""}" title="${help}"><label for="fx_${k}">${k.replaceAll("_", " ")}</label>
		<input id="fx_${k}" data-key="${k}" type="range" min="${min}" max="${max}" step="${step}" value="${value}">
		<output>${round(value)}</output><button type="button" data-reset="${k}" title="Reset to ${dflt}">↺</button></div>`;
	}

	/** A colour picker for the `${key}_r`, `_g` and `_b` numbers. */
	function colorRow(key, label, help) {
		const n = tuned.numbers;
		const d = COMIC.numbers;
		const v = toHex(n[`${key}_r`], n[`${key}_g`], n[`${key}_b`]);
		const dv = toHex(d[`${key}_r`], d[`${key}_g`], d[`${key}_b`]);
		return `<div class="row ${v !== dv ? "tuned" : ""}" title="${help}"><label for="fx_c_${key}">${label}</label>
		<input id="fx_c_${key}" data-color="${key}" type="color" value="${v}"><output>${v}</output>
		<button type="button" data-reset-color="${key}" title="Reset to ${dv}">↺</button></div>`;
	}

	/** Each skill's base damage and the effect it gets now, so the thresholds can be read against the game. */
	function ladder() {
		const n = tuned.numbers;
		const effect = (d) => (d >= n.star_damage ? "paper star" : "touch marks");
		const stop = (d) =>
			d >= n.star_damage
				? n.star_stop
				: d >= n.heavy_damage
					? n.heavy_stop
					: n.light_stop;
		const rows = [...SKILLS]
			.sort((a, b) => a.damage - b.damage)
			.map(
				(sk) =>
					`<tr><td>${sk.name}</td><td>${sk.damage}</td><td>${effect(sk.damage)}</td><td>${stop(sk.damage)}</td></tr>`,
			)
			.join("");
		return `<table class="ladder"><tr><th>skill</th><th>damage</th><th>gets</th><th>hit stop</th></tr>${rows}</table>
		<p class="about">Base damage; cards and elements add to it. A kill freezes at least the kill stop.</p>`;
	}

	/** Buttons that set how much an effect (prefix touch or star) changes between drawings. */
	function motionButtons(prefix) {
		return `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:4px">${Object.keys(
			MOTIONS,
		)
			.map(
				(name) =>
					`<button type="button" data-motion="${name}" data-prefix="${prefix}" title="Set the motion to ${name}">${name}</button>`,
			)
			.join("")}</div>`;
	}

	/** Buttons that set the mark shape numbers to a starting shape. */
	function shapeButtons() {
		return `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:4px">${Object.keys(
			TOUCH_SHAPES,
		)
			.map(
				(name) =>
					`<button type="button" data-shape="${name}" title="Set the mark shape to ${name}">${name}</button>`,
			)
			.join("")}</div>`;
	}

	function buildSide() {
		const groups = GROUPS.map(() => []);
		for (const k of COMIC_KEYS)
			if (RANGES[k]) groups[RANGES[k][3]].push(row(k));
		groups[1].push(colorRow("touch", "mark colour", "Colour of the strokes"));
		groups[4].push(colorRow("star", "star paper", "Paper colour of the star"));
		side.innerHTML = `${GROUPS.map(
			([g, about], i) =>
				`<section><h3>${g}</h3><p class="about">${about}</p>${i === 0 ? `<div id="fxLadder">${ladder()}</div>` : ""}${i === 2 ? shapeButtons() : ""}${i === 3 ? motionButtons("touch") : ""}${i === 5 ? motionButtons("star") : ""}${groups[i].join("")}</section>`,
		).join("")}
		<section><h3>Keep</h3>
		<div style="display:flex;flex-wrap:wrap;gap:6px">
		  <button type="button" id="fxCopy" title="Copy the comic block for content/game.json">Copy values</button>
		  <button type="button" id="fxResetAll" title="Forget every value tuned here">Reset all</button>
		  <button type="button" id="fxGame" title="Play the game with the tuned values">Play with these (?debug)</button>
		</div></section>`;

		for (const el of side.querySelectorAll("[data-key]")) {
			const k = el.dataset.key;
			el.oninput = () => {
				tuned.numbers[k] = +el.value;
				el.nextElementSibling.textContent = round(+el.value);
				el.parentElement.classList.toggle(
					"tuned",
					+el.value !== COMIC.numbers[k],
				);
				changed();
				side.querySelector("#fxLadder").innerHTML = ladder();
			};
		}
		for (const el of side.querySelectorAll("[data-reset]")) {
			const k = el.dataset.reset;
			el.onclick = () => {
				tuned.numbers[k] = COMIC.numbers[k];
				changed();
				buildSide();
			};
		}
		for (const el of side.querySelectorAll("[data-color]")) {
			const key = el.dataset.color;
			el.oninput = () => {
				const [r, g, b] = fromHex(el.value);
				Object.assign(tuned.numbers, {
					[`${key}_r`]: round(r),
					[`${key}_g`]: round(g),
					[`${key}_b`]: round(b),
				});
				el.nextElementSibling.textContent = el.value;
				changed();
			};
		}
		for (const el of side.querySelectorAll("[data-reset-color]")) {
			const key = el.dataset.resetColor;
			el.onclick = () => {
				for (const c of ["r", "g", "b"])
					tuned.numbers[`${key}_${c}`] = COMIC.numbers[`${key}_${c}`];
				changed();
				buildSide();
			};
		}
		for (const b of side.querySelectorAll("[data-motion]"))
			b.onclick = () => {
				const motion = MOTIONS[b.dataset.motion];
				for (const name of MOTION_KEYS) {
					const k = `${b.dataset.prefix}_${name}`;
					if (k in COMIC.numbers)
						tuned.numbers[k] = motion[name] ?? COMIC.numbers[k];
				}
				changed();
				buildSide();
			};
		for (const b of side.querySelectorAll("[data-shape]"))
			b.onclick = () => {
				const shape = TOUCH_SHAPES[b.dataset.shape];
				for (const k of TOUCH_KEYS)
					tuned.numbers[k] = shape[k] ?? COMIC.numbers[k];
				changed();
				buildSide();
			};
		side.querySelector("#fxCopy").onclick = copy;
		side.querySelector("#fxResetAll").onclick = () => {
			tuned.numbers = { ...COMIC.numbers };
			view.preset = "default";
			changed();
			buildSide();
			buildBar();
		};
		side.querySelector("#fxGame").onclick = () => {
			location.search = "?debug";
		};
	}

	function copy() {
		const numbers = Object.fromEntries(
			COMIC_KEYS.map((k) => [k, tuned.numbers[k]]),
		);
		const text = `"comic": ${JSON.stringify({ numbers }, null, 2)},`;
		const say = (msg) => {
			view.note = msg;
		};
		(navigator.clipboard?.writeText(text) ?? Promise.reject())
			.then(() =>
				say(
					'Copied: paste the "comic" block over the one in content/game.json and run ./build.sh.',
				),
			)
			.catch(() => {
				console.log(text);
				say(
					"The browser refused the clipboard, so the values are in the console instead.",
				);
			});
	}

	function buildBar() {
		bar.innerHTML = `<b>Scene</b>
		<select id="fxScenePick">${FX_SCENES.map((n) => `<option value="${n}" ${n === view.scene ? "selected" : ""}>${SCENES[n].label}</option>`).join("")}</select>
		<span>${SPEEDS.map((v) => `<button type="button" data-speed="${v}" class="${v === view.speed ? "on" : ""}" title="Run the scene at ${v * 100}% speed">${v === 1 ? "1×" : v === 0.5 ? "½×" : "¼×"}</button>`).join(" ")}</span>
		<button type="button" id="fxPause">${view.paused ? "▶ Run" : "❚❚ Pause"}</button>
		<button type="button" id="fxStep" title="Step one frame (1/60 s of game time); pauses the scene">+1 frame</button>
		<button type="button" id="fxRestart" title="Start the scene again">↺ Restart</button>
		<div style="flex-basis:100%;display:flex;flex-wrap:wrap;gap:6px;align-items:center"><b>Look</b>
		${Object.entries(PRESETS)
			.map(
				([k, p]) =>
					`<button type="button" data-preset="${k}" class="${view.preset === k ? "on" : ""}" title="${p.tip}">${p.label}</button>`,
			)
			.join("")}</div>`;
		bar.querySelector("#fxScenePick").onchange = (e) => {
			view.scene = e.target.value;
			stage.set(view.scene);
		};
		for (const b of bar.querySelectorAll("[data-speed]"))
			b.onclick = () => {
				view.speed = +b.dataset.speed;
				buildBar();
			};
		bar.querySelector("#fxPause").onclick = () => {
			view.paused = !view.paused;
			buildBar();
		};
		bar.querySelector("#fxStep").onclick = () => {
			view.paused = true;
			stage.step(STEP);
			buildBar();
		};
		bar.querySelector("#fxRestart").onclick = () => stage.restart();
		for (const b of bar.querySelectorAll("[data-preset]"))
			b.onclick = () => {
				view.preset = b.dataset.preset;
				tuned.numbers = {
					...COMIC.numbers,
					...(PRESETS[view.preset].numbers ?? {}),
				};
				changed();
				buildSide();
				buildBar();
			};
	}

	function placeCanvas() {
		const r = sceneBox.getBoundingClientRect();
		const c = canvas.style;
		c.left = `${r.left}px`;
		c.top = `${r.top}px`;
		c.width = `${r.width}px`;
		c.height = `${r.height}px`;
	}

	applyComic(core, renderer, tuned);
	buildSide();
	buildBar();

	let started = false;
	return function tick(dt) {
		// The title screen resets the core after this page is set up, so the scene starts on the first frame.
		if (!started) {
			started = true;
			stage.set(view.scene);
		}
		placeCanvas();
		if (!view.paused) stage.step(dt * view.speed);
		const s = stage.time.toFixed(2);
		note.textContent = `${view.note || "Touch marks on every hit, the paper star instead from the star damage, never both; see the table on the left."} · scene ${s} s`;
		return true;
	};
}
