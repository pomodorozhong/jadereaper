// The comic effects gallery (?fx, #69): a moment of the game replayed on a loop (src/stage.js) with sliders for
// every comic hit effect number (comic.numbers in content/game.json, sent with jr_set_comic), the SFX words'
// lettering (comic.text) and the words themselves in each language (fx.words.* in src/i18n.js). Run the scene at
// ½× or ¼×, or pause it and step a frame at a time, to see each drawing held on twos. Tuned values are kept in
// this browser with the ?debug values (key "comic"), so ?debug plays with them; "Copy values" gives the "comic"
// block for content/game.json and the word lines for src/i18n.js.
import { COMIC, COMIC_KEYS } from "./content.js";
import { getLang, LANGS, setLang, t } from "./i18n.js";
import { createStage, SCENES } from "./stage.js";
import { splitWords } from "./comic.js";

/** Slider ranges per number: [min, max, step, group]. Colours (the _r, _g, _b keys) get a colour picker instead. */
const RANGES = {
	hold: [1, 6, 1, "Timing"],
	light_drawings: [1, 8, 1, "Timing"],
	heavy_drawings: [1, 8, 1, "Timing"],
	kill_drawings: [1, 8, 1, "Timing"],
	light_stop: [0, 12, 1, "Hit stop (frames)"],
	heavy_stop: [0, 12, 1, "Hit stop (frames)"],
	kill_stop: [0, 16, 1, "Hit stop (frames)"],
	heavy_damage: [1, 60, 1, "Hit stop (frames)"],
	jitter: [0, 2, 0.05, "Each drawing"],
	shrink: [0, 0.4, 0.01, "Each drawing"],
	lift: [0, 1.5, 0.05, "Each drawing"],
	burst_size: [10, 120, 1, "Impact burst"],
	burst_spikes: [5, 24, 1, "Impact burst"],
	rays_size: [0, 3, 0.05, "Impact burst"],
	marks_size: [6, 60, 1, "Contact marks"],
	marks_count: [0, 8, 1, "Contact marks"],
	crack: [0, 1, 1, "Contact marks"],
	star: [0, 1, 1, "Impact burst"],
	zigzag: [0, 1, 1, "Impact burst"],
	ink: [0, 1, 0.05, "Each drawing"],
	speed_lines: [0, 1, 1, "Swings"],
	speed_count: [1, 16, 1, "Swings"],
	speed_len: [0.2, 2, 0.05, "Swings"],
	smear: [0, 1, 1, "Swings"],
	smear_drawings: [1, 8, 1, "Swings"],
	word_kill: [0, 1, 0.05, "SFX words"],
	word_heavy: [0, 1, 0.05, "SFX words"],
	word_gap: [0, 2, 0.05, "SFX words"],
	word_drawings: [1, 30, 1, "SFX words"],
	word_w: [20, 160, 1, "SFX words"],
	word_h: [12, 100, 1, "SFX words"],
	word_lift: [0, 120, 1, "SFX words"],
};
/** What each number does, for its tooltip. */
const HELP = {
	hold: "60 Hz frames each drawing is held: 4 is about 15 drawings a second",
	light_drawings: "Drawings a light hit's marks show",
	heavy_drawings: "Drawings a heavy hit's burst shows",
	kill_drawings: "Drawings a kill's burst shows",
	light_stop: "Hit stop of a light hit, in 60 Hz frames (changes the run)",
	heavy_stop: "Hit stop of a heavy hit (changes the run)",
	kill_stop: "Hit stop of a kill (changes the run)",
	heavy_damage: "A hit doing this much damage or more is heavy",
	jitter: "How far each drawing turns at random, in radians",
	shrink: "How much smaller each drawing is than the one before",
	lift: "How high up the body the hit lands, in body heights",
	burst_size: "Radius of the paper star",
	burst_spikes: "Spikes on the paper star",
	rays_size:
		"Reach of the ink rays, as a multiple of the star (under 1: no rays)",
	marks_size: "Length of the contact ticks",
	marks_count: "Ticks per light hit (0 for none)",
	crack: "A small ink crack under the ticks (0 off)",
	star: "The paper star (0 off). With no star and rays under 1, heavy hits leave bigger ticks instead",
	zigzag: "The zigzag inked inside the star (0 off)",
	ink: "How strong the ink of ticks, rays and speed lines is",
	speed_lines: "Speed lines on lunges and charges (0 off)",
	speed_count: "Lines in a set",
	speed_len: "Length of the lines, as a share of the path",
	smear: "Smear on swings (0 off)",
	smear_drawings: "Drawings a smear or set of speed lines shows",
	word_kill: "Chance a kill shows a word",
	word_heavy: "Chance a heavy hit shows a word",
	word_gap: "Seconds before another word can show",
	word_drawings: "Drawings a word shows (it is held longer to be read)",
	word_w: "Half width of the word's paper",
	word_h: "Half height of the word's paper",
	word_lift: "How far above the hit the word sits",
};
const COLORS = [
	["burst", "Impact burst", "Paper colour of the impact star"],
	["word", "SFX words", "Paper colour behind the word"],
];
const FONTS = [
	"Bakudai",
	"LXGW WenKai TC",
	"JR Numerals",
	"system-ui",
	"serif",
];
const TEXT_RANGES = {
	stroke_width: [0, 14, 0.5, "Outline width, pixels"],
	size: [0.2, 1.2, 0.01, "Letter height, as a share of the paper"],
	tilt: [0, 0.8, 0.01, "How far a word tilts at random, radians"],
	wobble: [
		0,
		0.6,
		0.01,
		"How far each letter turns, new each drawing, radians",
	],
};
const SPEEDS = [1, 0.5, 0.25];
const NO_WORDS = { word_kill: 0, word_heavy: 0 };
const NO_SWINGS = { smear: 0, speed_lines: 0 };
/**
 * Whole looks to start tuning from, each a set of numbers and lettering over the defaults in content/game.json.
 * Picking one replaces every tuned number and the lettering; the word lists stay.
 */
export const PRESETS = {
	default: { label: "Default", tip: "The defaults in content/game.json" },
	ink_rays: {
		label: "Ink rays",
		tip: "No paper: heavy hits get a small ring of ink rays; no words",
		numbers: {
			star: 0,
			rays_size: 1.3,
			burst_size: 22,
			ink: 0.75,
			...NO_WORDS,
		},
	},
	paper_star: {
		label: "Paper star",
		tip: "A small plain paper star with no ink inside it and no rays; no words",
		numbers: {
			zigzag: 0,
			rays_size: 0,
			burst_size: 18,
			burst_spikes: 9,
			...NO_WORDS,
		},
	},
	ticks: {
		label: "Ticks only",
		tip: "Every hit leaves a few ink ticks, bigger on heavy hits; no burst, smear, lines or words",
		numbers: {
			star: 0,
			rays_size: 0,
			marks_size: 16,
			crack: 0,
			ink: 0.7,
			...NO_SWINGS,
			...NO_WORDS,
		},
	},
	whisper: {
		label: "Whisper",
		tip: "Faint, tiny ink rays and two ticks, held briefly; no smear, lines or words",
		numbers: {
			star: 0,
			rays_size: 1.15,
			burst_size: 16,
			marks_size: 12,
			marks_count: 2,
			crack: 0,
			ink: 0.45,
			hold: 3,
			kill_drawings: 2,
			...NO_SWINGS,
			...NO_WORDS,
		},
	},
	kills_only: {
		label: "Kills only",
		tip: "Nothing on ordinary hits; a kill gets the burst and sometimes a word",
		numbers: { heavy_damage: 999, marks_count: 0, crack: 0, ...NO_SWINGS },
	},
	hit_stop: {
		label: "Hit stop only",
		tip: "No drawings at all, only the freeze on contact: the baseline to compare with",
		numbers: {
			star: 0,
			rays_size: 0,
			marks_count: 0,
			crack: 0,
			...NO_SWINGS,
			...NO_WORDS,
		},
	},
	loud: {
		label: "Loud (first try)",
		tip: "The first version: big gold stars, vermilion words, turning and shrinking drawings",
		numbers: {
			hold: 5,
			heavy_drawings: 3,
			jitter: 0.6,
			shrink: 0.12,
			lift: 0.55,
			burst_size: 46,
			rays_size: 1.75,
			burst_r: 0.98,
			burst_g: 0.86,
			burst_b: 0.45,
			marks_size: 32,
			word_kill: 0.6,
			word_heavy: 0.2,
			word_drawings: 9,
			word_w: 64,
			word_h: 40,
			word_lift: 46,
			word_r: 0.86,
			word_g: 0.33,
			word_b: 0.24,
		},
		text: {
			fill: "#fffdf6",
			stroke: "#2b2622",
			stroke_width: 5,
			tilt: 0.22,
			wobble: 0.18,
		},
	},
};
const STEP = 1 / 60;
const INK = "#2b2622";
const FAINT = "#b9ae95";
/** The scenes that show comic effects, first the one shown at the start. */
const FX_SCENES = [
	"cleave",
	"cleave_kill",
	"swing",
	"kill",
	"lunge_through",
	"pulse",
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

/** The word keys in src/i18n.js, by tier name. */
const WORD_KEYS = { kill: "fx.words.kill", heavy: "fx.words.heavy" };

/** Apply tuned comic values (from this browser's ?debug store) to the core and the words layer. */
export function applyComic(core, words, tuned) {
	const numbers = { ...COMIC.numbers, ...(tuned?.numbers ?? {}) };
	COMIC_KEYS.forEach((k, i) => {
		core.jr_set_comic(i, numbers[k]);
	});
	if (words) {
		Object.assign(words.style, COMIC.text, tuned?.text ?? {});
		const lists = tuned?.words;
		words.words = (tier) => {
			const name = tier === 2 ? "kill" : "heavy";
			const own = lists?.[getLang()]?.[name];
			return splitWords(own ?? t(WORD_KEYS[name]));
		};
		words.refresh();
	}
	return numbers;
}

/**
 * Whether `font` draws every character of `text` itself, rather than a fallback font: each character is measured
 * with two different fallbacks behind the font, and a character the font lacks comes out at two widths.
 */
function missingGlyphs(font, text) {
	const c = document.createElement("canvas").getContext("2d");
	const missing = [];
	for (const ch of new Set(text.replace(/[\s|]/g, ""))) {
		c.font = `40px "${font}", monospace`;
		const a = c.measureText(ch).width;
		c.font = `40px "${font}", serif`;
		const b = c.measureText(ch).width;
		if (Math.abs(a - b) > 0.01) missing.push(ch);
	}
	return missing;
}

/** Set up the page. `game` gives the core, the canvas and the words layer. Returns the frame tick. */
export function addFxGallery(store, game) {
	const { core, canvas, words } = game;
	const saved = store.load().comic ?? {};
	const tuned = {
		numbers: { ...COMIC.numbers, ...(saved.numbers ?? {}) },
		text: { ...COMIC.text, ...(saved.text ?? {}) },
		words: structuredClone(saved.words ?? {}),
	};
	const view = {
		scene: FX_SCENES[0],
		speed: 0.5,
		paused: false,
		hits: 0,
		note: "",
	};
	const stage = createStage(
		core,
		(name) => {
			if (name === "hit") view.hits++;
		},
		// A new seed every loop, so a word's chance and each drawing's variant can be judged over a few loops.
		{ seeds: true },
	);

	function apply() {
		applyComic(core, words, tuned);
	}
	function save() {
		const all = store.load();
		const numbers = Object.fromEntries(
			Object.entries(tuned.numbers).filter(([k, v]) => v !== COMIC.numbers[k]),
		);
		const text = Object.fromEntries(
			Object.entries(tuned.text).filter(([k, v]) => v !== COMIC.text[k]),
		);
		all.comic = { numbers, text, words: tuned.words };
		store.save(all);
	}
	const changed = () => {
		apply();
		save();
	};

	const style = document.createElement("style");
	style.textContent = `.screen, #hud { display: none !important; }
	#numbers { z-index: 60; }
	#game { right: auto !important; bottom: auto !important; z-index: 55; border-radius: 4px; }
	#fxg { position: fixed; inset: 12px; z-index: 50; display: grid; grid-template-columns: minmax(25em, 30em) 1fr; gap: 10px;
	  font: 12px system-ui, sans-serif; color: ${INK}; }
	#fxg .fx-card { background: #fffdf6ee; border: 1px solid ${FAINT}; border-radius: 6px; padding: 6px 10px; }
	#fxg button { all: unset; cursor: pointer; padding: 1px 7px; border: 1px solid ${FAINT}; border-radius: 4px; background: #fffdf6; }
	#fxg button::before, #fxg button::after { content: none; }
	#fxg button:focus-visible { outline: 2px solid #2f6b5a; }
	#fxg button.on { background: #2f6b5a; color: #fffdf6; border-color: #2f6b5a; }
	#fxSide { overflow: auto; display: flex; flex-direction: column; gap: 8px; }
	#fxSide h3 { font: 600 12px system-ui, sans-serif; margin: 6px 0 2px; color: #2f6b5a; }
	#fxSide .row { display: grid; grid-template-columns: 7.5em minmax(5em, 1fr) 3.4em 1.8em; gap: 6px; align-items: center; }
	#fxSide .row input[type=range] { width: 100%; min-width: 0; margin: 0; }
	#fxSide output { font-variant-numeric: tabular-nums; }
	#fxSide .tuned label::after { content: " •"; color: #b5402a; }
	#fxSide textarea { width: 100%; box-sizing: border-box; font: 14px system-ui, sans-serif; resize: vertical; }
	#fxSide .warn { color: #b5402a; }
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

	function row(id, label, help, [min, max, step], value, dflt) {
		const tunedCls = value !== dflt ? "tuned" : "";
		return `<div class="row ${tunedCls}" title="${help}"><label for="${id}">${label}</label>
		<input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}">
		<output>${round(value)}</output><button type="button" data-reset="${id}" title="Reset to ${dflt}">↺</button></div>`;
	}

	function buildSide() {
		const groups = {};
		for (const k of COMIC_KEYS) {
			if (!RANGES[k]) continue;
			const g = RANGES[k][3];
			groups[g] ??= [];
			groups[g].push(
				row(
					`fx_${k}`,
					k.replaceAll("_", " "),
					HELP[k] ?? "",
					RANGES[k],
					tuned.numbers[k],
					COMIC.numbers[k],
				),
			);
		}
		for (const [key, group, help] of COLORS) {
			const n = tuned.numbers;
			const d = COMIC.numbers;
			const v = toHex(n[`${key}_r`], n[`${key}_g`], n[`${key}_b`]);
			const dv = toHex(d[`${key}_r`], d[`${key}_g`], d[`${key}_b`]);
			groups[
				group
			].push(`<div class="row ${v !== dv ? "tuned" : ""}" title="${help}"><label for="fx_c_${key}">${key} paper</label>
			<input id="fx_c_${key}" data-color="${key}" type="color" value="${v}"><output>${v}</output>
			<button type="button" data-reset-color="${key}" title="Reset to ${dv}">↺</button></div>`);
		}
		const tx = tuned.text;
		const lang = getLang();
		const wordRows = Object.entries(WORD_KEYS)
			.map(([name, key]) => {
				const own = tuned.words?.[lang]?.[name];
				const text = own ?? t(key);
				const missing = missingGlyphs(tx.font, text);
				return `<div class="${own !== undefined ? "tuned" : ""}"><label for="fx_w_${name}">${name === "kill" ? "Kill words" : "Heavy hit words"}</label>
				<button type="button" data-reset-words="${name}" title="Back to src/i18n.js">↺</button>
				<textarea id="fx_w_${name}" data-words="${name}" rows="2" spellcheck="false">${text}</textarea>
				${missing.length ? `<div class="warn">${tx.font} has no ${missing.join(" ")}: add the words to src/i18n.js and run tools/subset-fonts.sh</div>` : ""}</div>`;
			})
			.join("");
		side.innerHTML = `${Object.entries(groups)
			.map(([g, rows]) => `<h3>${g}</h3>${rows.join("")}`)
			.join("")}
		<h3>Lettering</h3>
		<div class="row ${tx.font !== COMIC.text.font ? "tuned" : ""}"><label for="fx_font">font</label>
		  <select id="fx_font">${FONTS.map((f) => `<option ${f === tx.font ? "selected" : ""}>${f}</option>`).join("")}</select><span></span>
		  <button type="button" data-reset-text="font" title="Reset to ${COMIC.text.font}">↺</button></div>
		${["fill", "stroke"]
			.map(
				(
					k,
				) => `<div class="row ${tx[k] !== COMIC.text[k] ? "tuned" : ""}"><label for="fx_t_${k}">${k === "fill" ? "letters" : "outline"}</label>
			<input id="fx_t_${k}" data-text-color="${k}" type="color" value="${tx[k]}"><output>${tx[k]}</output>
			<button type="button" data-reset-text="${k}" title="Reset to ${COMIC.text[k]}">↺</button></div>`,
			)
			.join("")}
		${Object.entries(TEXT_RANGES)
			.map(([k, r]) =>
				row(
					`fx_t_${k}`,
					k.replaceAll("_", " "),
					r[3],
					r,
					tx[k],
					COMIC.text[k],
				).replace("<input ", `<input data-text="${k}" `),
			)
			.join("")}
		<h3>Words (${lang})</h3>
		<div>Separate words with |. <label>Language <select id="fx_lang">${LANGS.map((l) => `<option ${l === lang ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
		${wordRows}
		<h3>Keep</h3>
		<div style="display:flex;flex-wrap:wrap;gap:6px">
		  <button type="button" id="fxCopy" title="Copy the comic block for content/game.json and the word lines for src/i18n.js">Copy values</button>
		  <button type="button" id="fxResetAll" title="Forget every value tuned here">Reset all</button>
		  <button type="button" id="fxGame" title="Play the game with the tuned values">Play with these (?debug)</button>
		</div>`;

		for (const el of side.querySelectorAll(
			"input[id^=fx_]:not([data-text]):not([data-color]):not([data-text-color])",
		)) {
			const k = el.id.slice(3);
			el.oninput = () => {
				tuned.numbers[k] = +el.value;
				el.nextElementSibling.textContent = round(+el.value);
				el.parentElement.classList.toggle(
					"tuned",
					+el.value !== COMIC.numbers[k],
				);
				changed();
			};
		}
		for (const el of side.querySelectorAll("[data-reset]")) {
			const k = el.dataset.reset.slice(3);
			el.onclick = () => {
				if (k.startsWith("t_")) tuned.text[k.slice(2)] = COMIC.text[k.slice(2)];
				else tuned.numbers[k] = COMIC.numbers[k];
				changed();
				buildSide();
			};
		}
		for (const el of side.querySelectorAll("[data-color]")) {
			const k = el.dataset.color;
			el.oninput = () => {
				const [r, g, b] = fromHex(el.value);
				Object.assign(tuned.numbers, {
					[`${k}_r`]: round(r),
					[`${k}_g`]: round(g),
					[`${k}_b`]: round(b),
				});
				el.nextElementSibling.textContent = el.value;
				changed();
			};
		}
		for (const el of side.querySelectorAll("[data-reset-color]")) {
			const k = el.dataset.resetColor;
			el.onclick = () => {
				for (const c of ["r", "g", "b"])
					tuned.numbers[`${k}_${c}`] = COMIC.numbers[`${k}_${c}`];
				changed();
				buildSide();
			};
		}
		for (const el of side.querySelectorAll("[data-text]")) {
			const k = el.dataset.text;
			el.oninput = () => {
				tuned.text[k] = +el.value;
				el.nextElementSibling.textContent = round(+el.value);
				changed();
			};
		}
		for (const el of side.querySelectorAll("[data-text-color]")) {
			const k = el.dataset.textColor;
			el.oninput = () => {
				tuned.text[k] = el.value;
				el.nextElementSibling.textContent = el.value;
				changed();
			};
		}
		for (const el of side.querySelectorAll("[data-reset-text]")) {
			const k = el.dataset.resetText;
			el.onclick = () => {
				tuned.text[k] = COMIC.text[k];
				changed();
				buildSide();
			};
		}
		side.querySelector("#fx_font").onchange = async (e) => {
			tuned.text.font = e.target.value;
			changed();
			await document.fonts.load(`40px "${tuned.text.font}"`).catch(() => {});
			buildSide();
		};
		side.querySelector("#fx_lang").onchange = (e) => {
			setLang(e.target.value);
			changed();
			buildSide();
		};
		for (const el of side.querySelectorAll("[data-words]")) {
			const name = el.dataset.words;
			el.onchange = () => {
				tuned.words[getLang()] ??= {};
				tuned.words[getLang()][name] = el.value.replace(/\s*\n\s*/g, "|");
				changed();
				buildSide();
			};
		}
		for (const el of side.querySelectorAll("[data-reset-words]")) {
			const name = el.dataset.resetWords;
			el.onclick = () => {
				delete tuned.words[getLang()]?.[name];
				changed();
				buildSide();
			};
		}
		side.querySelector("#fxCopy").onclick = copy;
		side.querySelector("#fxResetAll").onclick = () => {
			tuned.numbers = { ...COMIC.numbers };
			tuned.text = { ...COMIC.text };
			tuned.words = {};
			changed();
			buildSide();
		};
		side.querySelector("#fxGame").onclick = () => {
			location.search = "?debug";
		};
	}

	function copy() {
		const comic = { numbers: tuned.numbers, text: tuned.text };
		const lines = [`"comic": ${JSON.stringify(comic, null, 2)},`];
		for (const [lang, lists] of Object.entries(tuned.words))
			for (const [name, text] of Object.entries(lists ?? {}))
				lines.push(
					`// src/i18n.js, ${lang}: "${WORD_KEYS[name]}": ${JSON.stringify(text)},`,
				);
		const text = lines.join("\n");
		const say = (msg) => {
			view.note = msg;
		};
		(navigator.clipboard?.writeText(text) ?? Promise.reject())
			.then(() =>
				say(
					'Copied: paste the "comic" block over the one in content/game.json and run ./build.sh; word lines go in src/i18n.js.',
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
				const p = PRESETS[b.dataset.preset];
				view.preset = b.dataset.preset;
				tuned.numbers = { ...COMIC.numbers, ...(p.numbers ?? {}) };
				tuned.text = { ...COMIC.text, ...(p.text ?? {}) };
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

	apply();
	buildSide();
	buildBar();
	// The fonts arrive after the page is built; check the words against them once they have.
	document.fonts.ready.then(buildSide);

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
		note.textContent = `${view.note || "Light hits leave ticks, heavy hits a burst, kills a bigger burst and maybe a word."} · scene ${s} s`;
		return true;
	};
}
