// The comic effects gallery (?fx, #69): a moment of the game replayed on a loop (src/stage.js) with sliders for the
// comic hit effects and the hit-stop (comic.numbers in content/game.json, sent with jr_set_comic). A hit gets at
// most one effect, by its damage: none, a ring of ink rays, or a small paper star (core/src/comic.rs). Run the scene
// at ½× or ¼×, or pause it and step a frame at a time, to see each drawing. Tuned values are kept in this browser
// with the ?debug values (key "comic"), so ?debug plays with them; "Copy values" gives the "comic" block for
// content/game.json.
import { COMIC, COMIC_KEYS, SKILLS } from "./content.js";
import { createStage, SCENES } from "./stage.js";

/** The sections of the settings, in order, each with a line saying what it is for. */
const GROUPS = [
	[
		"Which hit gets what",
		"One effect at most, by damage only, whether or not the hit kills.",
	],
	["Ink rays", "A ring of thin ink rays round the point of contact."],
	["Paper star", "A small star cut from plain paper, instead of the rays."],
	["Light hits", "No drawing, only the freeze on contact."],
	["Kills", "A kill keeps the effect its damage gives, a little bigger."],
	["Every drawing", "Each effect is a few drawings, each held a few frames."],
];
/** Slider ranges per number: [min, max, step, section, help]. */
const RANGES = {
	heavy_damage: [1, 120, 1, 0, "From this damage, a hit gets the ink rays"],
	star_damage: [
		1,
		999,
		1,
		0,
		"From this damage, a hit gets the paper star instead (999: never)",
	],
	rays_size: [6, 120, 1, 1, "Radius of the ring of rays"],
	ink: [0, 1, 0.05, 1, "How strong the rays' ink is"],
	heavy_drawings: [1, 8, 1, 1, "Drawings the rays show"],
	heavy_stop: [0, 12, 1, 1, "Hit stop, in 60 Hz frames (changes the run)"],
	star_size: [6, 120, 1, 2, "Radius of the star"],
	star_spikes: [5, 24, 1, 2, "Spikes on the star"],
	star_drawings: [1, 8, 1, 2, "Drawings the star shows"],
	star_stop: [0, 16, 1, 2, "Hit stop, in 60 Hz frames (changes the run)"],
	light_stop: [0, 12, 1, 3, "Hit stop, in 60 Hz frames (changes the run)"],
	kill_size: [1, 2, 0.05, 4, "How much bigger a kill's effect is"],
	kill_stop: [
		0,
		16,
		1,
		4,
		"A kill freezes at least this many frames (changes the run)",
	],
	hold: [
		1,
		8,
		1,
		5,
		"60 Hz frames each drawing is held: 4 is about 15 drawings a second",
	],
	jitter: [0, 2, 0.05, 5, "How far each drawing turns at random, in radians"],
	shrink: [
		0,
		0.4,
		0.01,
		5,
		"How much smaller each drawing is than the one before",
	],
	lift: [
		0,
		1.5,
		0.05,
		5,
		"How high up the body the hit lands, in body heights",
	],
};
const SPEEDS = [1, 0.5, 0.25];
/**
 * Whole looks to compare on the same hit, each a set of numbers over the defaults in content/game.json. Picking one
 * replaces every tuned number.
 */
export const PRESETS = {
	default: {
		label: "Ink rays + paper star",
		tip: "The defaults: ink rays from 16 damage, the paper star from 34",
	},
	ink_rays: {
		label: "Ink rays only",
		tip: "Never the paper star",
		numbers: { star_damage: 999 },
	},
	paper_star: {
		label: "Paper star only",
		tip: "Never the rays: the paper star from 34 damage",
		numbers: { heavy_damage: 999 },
	},
	whisper: {
		label: "Whisper",
		tip: "Fainter and smaller, held briefly",
		numbers: {
			ink: 0.45,
			rays_size: 20,
			star_size: 13,
			hold: 3,
			star_drawings: 2,
		},
	},
	hit_stop: {
		label: "Hit stop only",
		tip: "No drawings at all, only the freeze on contact: the baseline to compare with",
		numbers: { heavy_damage: 999, star_damage: 999 },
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

/** Apply tuned comic values (from this browser's ?debug store) to the core. */
export function applyComic(core, tuned) {
	const numbers = { ...COMIC.numbers, ...(tuned?.numbers ?? {}) };
	COMIC_KEYS.forEach((k, i) => {
		core.jr_set_comic(i, numbers[k]);
	});
	return numbers;
}

/** Set up the page. `game` gives the core and the canvas. Returns the frame tick. */
export function addFxGallery(store, game) {
	const { core, canvas } = game;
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
		applyComic(core, tuned);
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

	function colorRow() {
		const n = tuned.numbers;
		const d = COMIC.numbers;
		const v = toHex(n.star_r, n.star_g, n.star_b);
		const dv = toHex(d.star_r, d.star_g, d.star_b);
		return `<div class="row ${v !== dv ? "tuned" : ""}" title="Paper colour of the star"><label for="fx_star_color">star paper</label>
		<input id="fx_star_color" type="color" value="${v}"><output>${v}</output>
		<button type="button" id="fx_star_color_reset" title="Reset to ${dv}">↺</button></div>`;
	}

	/** Each skill's base damage and the effect it gets now, so the thresholds can be read against the game. */
	function ladder() {
		const n = tuned.numbers;
		const effect = (d) =>
			d >= n.star_damage
				? "paper star"
				: d >= n.heavy_damage
					? "ink rays"
					: "nothing";
		const rows = [...SKILLS]
			.sort((a, b) => a.damage - b.damage)
			.map(
				(sk) =>
					`<tr><td>${sk.name}</td><td>${sk.damage}</td><td>${effect(sk.damage)}</td></tr>`,
			)
			.join("");
		return `<table class="ladder"><tr><th>skill</th><th>damage</th><th>gets</th></tr>${rows}</table>
		<p class="about">Base damage; cards and elements add to it.</p>`;
	}

	function buildSide() {
		const groups = GROUPS.map(() => []);
		for (const k of COMIC_KEYS)
			if (RANGES[k]) groups[RANGES[k][3]].push(row(k));
		groups[2].push(colorRow());
		side.innerHTML = `${GROUPS.map(
			([g, about], i) =>
				`<section><h3>${g}</h3><p class="about">${about}</p>${i === 0 ? `<div id="fxLadder">${ladder()}</div>` : ""}${groups[i].join("")}</section>`,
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
		const color = side.querySelector("#fx_star_color");
		color.oninput = () => {
			const [r, g, b] = fromHex(color.value);
			Object.assign(tuned.numbers, {
				star_r: round(r),
				star_g: round(g),
				star_b: round(b),
			});
			color.nextElementSibling.textContent = color.value;
			changed();
		};
		side.querySelector("#fx_star_color_reset").onclick = () => {
			for (const c of ["star_r", "star_g", "star_b"])
				tuned.numbers[c] = COMIC.numbers[c];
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

	applyComic(core, tuned);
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
		note.textContent = `${view.note || "Ink rays from the heavy damage, the paper star from the star damage, never both; see the table on the left."} · scene ${s} s`;
		return true;
	};
}
