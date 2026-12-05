// The comic effects gallery (?fx, #69): a moment of the game replayed on a loop (src/stage.js) with sliders for
// every comic hit effect number (comic.numbers in content/game.json, sent with jr_set_comic), the SFX words'
// lettering (comic.text) and the words themselves in each language (fx.words.* in src/i18n.js). Run the scene at
// ½× or ¼×, or pause it and step a frame at a time, to see each drawing held on twos. Tuned values are kept in
// this browser with the ?debug values (key "comic"), so ?debug plays with them; "Copy values" gives the "comic"
// block for content/game.json and the word lines for src/i18n.js.
import { COMIC, COMIC_KEYS, SKILLS } from "./content.js";
import { getLang, LANGS, setLang, t } from "./i18n.js";
import { createStage, SCENES } from "./stage.js";
import { splitWords } from "./comic.js";

/**
 * The sections of the settings, in order, each with a line saying what it is for. Every number is in one; a
 * colour (its _r, _g and _b numbers) gets a colour picker in the section COLORS names.
 */
const GROUPS = [
	["Which hit gets what", "By damage only, whether or not the hit kills."],
	[
		"Light hits: ink ticks",
		"A few short curved ink strokes, and a small crack.",
	],
	[
		"Heavy hits: ink rays",
		"A ring of thin ink rays round the point of contact.",
	],
	["Big hits: paper star", "A small star cut from plain paper."],
	["Kills", "A kill keeps the effect its damage gives, a little bigger."],
	["SFX words", "A word lettered on a jagged paper burst, now and then."],
	[
		"Swings",
		"A faint dry-brush smear on swings; speed lines on lunges and charges.",
	],
	["Every drawing", "Each effect is a few drawings, each held a few frames."],
];
/** Slider ranges per number: [min, max, step, section, help]. */
const RANGES = {
	heavy_damage: [
		1,
		80,
		1,
		0,
		"From this damage, a hit gets ink rays instead of ticks",
	],
	star_damage: [
		1,
		999,
		1,
		0,
		"From this damage, a hit gets the paper star (999: never)",
	],
	marks_size: [6, 60, 1, 1, "Length of the ticks"],
	marks_count: [0, 8, 1, 1, "Ticks per hit (0 for none)"],
	crack: [0, 1, 1, 1, "The small ink crack under the ticks (0 off)"],
	light_drawings: [1, 8, 1, 1, "Drawings the ticks show"],
	light_stop: [0, 12, 1, 1, "Hit stop, in 60 Hz frames (changes the run)"],
	rays_size: [
		0,
		120,
		1,
		2,
		"Radius of the ring of rays (under 1: no rays, heavy hits get bigger ticks)",
	],
	heavy_drawings: [1, 8, 1, 2, "Drawings the rays show"],
	heavy_stop: [0, 12, 1, 2, "Hit stop, in 60 Hz frames (changes the run)"],
	star_size: [6, 120, 1, 3, "Radius of the star"],
	star_spikes: [5, 24, 1, 3, "Spikes on the star"],
	zigzag: [0, 1, 1, 3, "A zigzag inked inside the star (0 off)"],
	star_rays: [
		0,
		3,
		0.05,
		3,
		"Ink rays behind the star, as a multiple of its size (0: none)",
	],
	star_drawings: [1, 8, 1, 3, "Drawings the star shows"],
	star_stop: [0, 16, 1, 3, "Hit stop, in 60 Hz frames (changes the run)"],
	kill_size: [1, 2, 0.05, 4, "How much bigger a kill's effect is"],
	kill_stop: [
		0,
		16,
		1,
		4,
		"A kill freezes at least this many frames (changes the run)",
	],
	word_star: [0, 1, 0.05, 5, "Chance a paper-star hit shows a word"],
	word_heavy: [0, 1, 0.05, 5, "Chance an ink-rays hit shows a word"],
	word_kill: [
		0,
		1,
		0.05,
		5,
		"Chance a kill shows a word, whatever its damage (from the kill words)",
	],
	word_gap: [0, 2, 0.05, 5, "Seconds before another word can show"],
	word_drawings: [
		1,
		30,
		1,
		5,
		"Drawings a word shows (it is held longer to be read)",
	],
	word_w: [10, 160, 1, 5, "Half width of the word's paper"],
	word_h: [8, 100, 1, 5, "Half height of the word's paper"],
	word_lift: [0, 120, 1, 5, "How far above the hit the word sits"],
	smear: [0, 1, 1, 6, "Smear on swings (0 off)"],
	speed_lines: [0, 1, 1, 6, "Speed lines on lunges and charges (0 off)"],
	speed_count: [1, 16, 1, 6, "Lines in a set"],
	speed_len: [0.2, 2, 0.05, 6, "Length of the lines, as a share of the path"],
	smear_drawings: [1, 8, 1, 6, "Drawings a smear or set of lines shows"],
	hold: [
		1,
		8,
		1,
		7,
		"60 Hz frames each drawing is held: 4 is about 15 drawings a second",
	],
	ink: [0, 1, 0.05, 7, "How strong the ink of ticks, rays and speed lines is"],
	jitter: [0, 2, 0.05, 7, "How far each drawing turns at random, in radians"],
	shrink: [
		0,
		0.4,
		0.01,
		7,
		"How much smaller each drawing is than the one before",
	],
	lift: [
		0,
		1.5,
		0.05,
		7,
		"How high up the body the hit lands, in body heights",
	],
};
const COLORS = [
	["star", 3, "star paper", "Paper colour of the star"],
	["word", 5, "word paper", "Paper colour behind the word"],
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
const NO_WORDS = { word_star: 0, word_kill: 0, word_heavy: 0 };
const NO_SWINGS = { smear: 0, speed_lines: 0 };
/**
 * Whole looks to start tuning from, each a set of numbers and lettering over the defaults in content/game.json.
 * Picking one replaces every tuned number and the lettering; the word lists stay.
 */
export const PRESETS = {
	default: {
		label: "Ink rays + paper star",
		tip: "The defaults: ticks, ink rays from 16 damage, a paper star from 34, words on half the star hits",
	},
	no_words: {
		label: "No words",
		tip: "The defaults with no SFX words",
		numbers: NO_WORDS,
	},
	ink_rays: {
		label: "Ink rays only",
		tip: "Never the paper star: ticks, then ink rays; no words",
		numbers: { star_damage: 999, ...NO_WORDS },
	},
	paper_star: {
		label: "Paper star only",
		tip: "No rays: ticks, then the paper star from 34 damage; no words",
		numbers: { heavy_damage: 999, ...NO_WORDS },
	},
	whisper: {
		label: "Whisper",
		tip: "Fainter and smaller, held briefly; no smear, lines or words",
		numbers: {
			ink: 0.45,
			rays_size: 20,
			star_size: 13,
			marks_size: 12,
			marks_count: 2,
			crack: 0,
			hold: 3,
			star_drawings: 2,
			...NO_SWINGS,
			...NO_WORDS,
		},
	},
	hit_stop: {
		label: "Hit stop only",
		tip: "No drawings at all, only the freeze on contact: the baseline to compare with",
		numbers: {
			rays_size: 0,
			star_damage: 999,
			marks_count: 0,
			crack: 0,
			...NO_SWINGS,
			...NO_WORDS,
		},
	},
	loud: {
		label: "Loud (first try)",
		tip: "The first version: big gold stars with a zigzag and rays on every heavy hit, vermilion words, turning and shrinking drawings",
		numbers: {
			hold: 5,
			star_damage: 16,
			star_drawings: 3,
			jitter: 0.6,
			shrink: 0.12,
			lift: 0.55,
			ink: 0.92,
			star_size: 46,
			star_spikes: 11,
			zigzag: 1,
			star_rays: 1.75,
			star_r: 0.98,
			star_g: 0.86,
			star_b: 0.45,
			marks_size: 32,
			word_star: 0.2,
			word_kill: 0.6,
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
	"lunge_through",
	"cleave",
	"swing",
	"pulse",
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

/** The word keys in src/i18n.js, by list: kills, and other hits. */
const WORD_KEYS = { heavy: "fx.words.heavy", kill: "fx.words.kill" };
const WORD_LABELS = { heavy: "Hit words", kill: "Kill words" };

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
			Object.entries(tuned.numbers).filter(
				// Numbers no longer used (renamed or dropped) are left behind.
				([k, v]) => k in COMIC.numbers && v !== COMIC.numbers[k],
			),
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
	#fxSide section { border-top: 1px solid ${FAINT}; padding-top: 4px; }
	#fxSide section:first-child { border-top: none; }
	#fxSide h3 { font: 600 13px system-ui, sans-serif; margin: 4px 0 0; color: #2f6b5a; }
	#fxSide h4 { font: 600 12px system-ui, sans-serif; margin: 8px 0 2px; color: #7a6f5c; }
	#fxSide .about { margin: 0 0 4px; color: #7a6f5c; }
	#fxSide .ladder { border-collapse: collapse; margin: 2px 0; font-variant-numeric: tabular-nums; }
	#fxSide .ladder td, #fxSide .ladder th { padding: 0 10px 0 0; text-align: left; }
	#fxSide .ladder th { color: #7a6f5c; font-weight: 500; }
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

	/** Each skill's base damage and the effect it gets now, so the thresholds can be read against the game. */
	function ladder() {
		const n = tuned.numbers;
		const effect = (d) =>
			d >= n.star_damage
				? "paper star"
				: d >= n.heavy_damage && n.rays_size >= 1
					? "ink rays"
					: d >= n.heavy_damage
						? "bigger ticks"
						: "ticks";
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
		for (const k of COMIC_KEYS) {
			const r = RANGES[k];
			if (!r) continue;
			groups[r[3]].push(
				row(
					`fx_${k}`,
					k.replaceAll("_", " "),
					r[4],
					r,
					tuned.numbers[k],
					COMIC.numbers[k],
				),
			);
		}
		for (const [key, group, label, help] of COLORS) {
			const n = tuned.numbers;
			const d = COMIC.numbers;
			const v = toHex(n[`${key}_r`], n[`${key}_g`], n[`${key}_b`]);
			const dv = toHex(d[`${key}_r`], d[`${key}_g`], d[`${key}_b`]);
			groups[
				group
			].push(`<div class="row ${v !== dv ? "tuned" : ""}" title="${help}"><label for="fx_c_${key}">${label}</label>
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
				return `<div class="${own !== undefined ? "tuned" : ""}"><label for="fx_w_${name}">${WORD_LABELS[name]}</label>
				<button type="button" data-reset-words="${name}" title="Back to src/i18n.js">↺</button>
				<textarea id="fx_w_${name}" data-words="${name}" rows="2" spellcheck="false">${text}</textarea>
				${missing.length ? `<div class="warn">${tx.font} has no ${missing.join(" ")}: add the words to src/i18n.js and run tools/subset-fonts.sh</div>` : ""}</div>`;
			})
			.join("");
		const lettering = `<h4>Lettering</h4>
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
		<h4>Words (${lang})</h4>
		<div>Separate words with |. Kills use the kill words, other hits the hit words. <label>Language <select id="fx_lang">${LANGS.map((l) => `<option ${l === lang ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
		${wordRows}`;
		side.innerHTML = `${GROUPS.map(
			([g, about], i) =>
				`<section><h3>${g}</h3><p class="about">${about}</p>${i === 0 ? `<div id="fxLadder">${ladder()}</div>` : ""}${groups[i].join("")}${i === 5 ? lettering : ""}</section>`,
		).join("")}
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
				side.querySelector("#fxLadder").innerHTML = ladder();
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
		note.textContent = `${view.note || "Light hits leave ink ticks, heavy hits ink rays, big hits a paper star; see the table on the left."} · scene ${s} s`;
		return true;
	};
}
