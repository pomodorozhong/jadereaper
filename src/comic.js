// SFX words over the scene (#69): the core draws each word's jagged paper and says where it is each frame
// (jr_words_ptr, comic::WORD_FLOATS floats per word, see core/src/comic.rs); this letters the word over it.
// The words come from src/i18n.js ("fx.words.kill" and "fx.words.heavy", "|" between words), and how they are
// drawn from COMIC.text in content/game.json. ?fx can override both. The letters step with the core's drawings
// (on twos), each drawing giving every letter a new small turn, like hand lettering redrawn.
import { COMIC } from "./content.js";
import { t } from "./i18n.js";

/** Floats per word in the core's words buffer. Keep in sync with WORD_FLOATS in core/src/comic.rs. */
export const WORD_FLOATS = 8;

/** The words for a tier (1 heavy, 2 kill) in the current language, from i18n. */
export function defaultWords(tier) {
	return splitWords(t(tier === 2 ? "fx.words.kill" : "fx.words.heavy"));
}

/** "POP!!|SNAP!" to a list of words. */
export function splitWords(text) {
	return String(text)
		.split("|")
		.map((w) => w.trim())
		.filter(Boolean);
}

/** A number from 0 to 1 that stays the same for the same inputs. */
function hash(a, b, c) {
	const v = Math.sin(a * 91.37 + b * 17.13 + c * 3.71) * 43758.547;
	return v - Math.floor(v);
}

/**
 * The words layer. `draw(core, rect, view, cam)` letters this frame's words: `rect` is the canvas's screen box,
 * `view` the visible area in world units ({ w, h }), `cam` the camera's world point ([x, y]). `style` and
 * `words(tier)` can be replaced, by ?fx.
 */
export function createWords() {
	const layer = document.createElement("div");
	layer.id = "words";
	layer.setAttribute("aria-hidden", "true");
	layer.style.cssText =
		"position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:58";
	document.body.append(layer);
	/** One element per word slot, reused frame to frame. */
	const pool = [];
	const api = {
		style: { ...COMIC.text },
		words: defaultWords,
		draw(core, rect, view, [cx, cy]) {
			const n = core.jr_word_count();
			const buf = n
				? new Float32Array(
						core.memory.buffer,
						core.jr_words_ptr(),
						n * WORD_FLOATS,
					)
				: null;
			const px = rect.width / view.w;
			for (let i = 0; i < Math.max(n, pool.length); i++) {
				if (i >= n) {
					pool[i].el.style.display = "none";
					continue;
				}
				const w = buf.subarray(i * WORD_FLOATS, (i + 1) * WORD_FLOATS);
				const [x, y, hw, hh, rot, pick, tier, k] = w;
				const list = api.words(tier);
				const word = list.length
					? list[Math.min(list.length - 1, Math.floor(pick * list.length))]
					: "";
				const slot = pool[i] ?? addSlot();
				letter(slot, word, hw * px, hh * px, pick, k);
				const sx = rect.left + ((x - cx) / view.w + 0.5) * rect.width;
				const sy = rect.top + ((y - cy) / view.h + 0.5) * rect.height;
				const tilt = api.style.tilt * (hash(pick, 1, 0) - 0.5) * 2;
				slot.el.style.display = "";
				slot.el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%) rotate(${rot + tilt}rad) scale(${slot.fit})`;
			}
		},
		/** Forget the lettering, so a changed style or word list is redrawn. */
		refresh() {
			for (const s of pool) s.key = "";
		},
	};

	function addSlot() {
		const el = document.createElement("div");
		el.style.cssText =
			"position:absolute;left:0;top:0;white-space:nowrap;line-height:1;transform-origin:50% 50%";
		layer.append(el);
		const slot = { el, key: "", fit: 1, letters: [] };
		pool.push(slot);
		return slot;
	}

	/** Set a slot's word, size and this drawing's letter turns. Only does the work when something changed. */
	function letter(slot, word, wpx, hpx, pick, k) {
		const s = api.style;
		const size = Math.max(6, hpx * 2 * s.size);
		const key = `${word}|${Math.round(size)}|${s.font}|${s.fill}|${s.stroke}|${s.stroke_width}`;
		if (key !== slot.key) {
			slot.key = key;
			slot.el.style.font = `700 ${size}px "${s.font}", var(--title), sans-serif`;
			slot.el.style.color = s.fill;
			// The outline is drawn behind the fill (paint-order), so a thick one does not eat the letters.
			slot.el.style.webkitTextStroke = `${s.stroke_width}px ${s.stroke}`;
			slot.el.style.paintOrder = "stroke fill";
			slot.el.replaceChildren(
				...[...word].map((ch) => {
					const span = document.createElement("span");
					span.textContent = ch;
					span.style.display = "inline-block";
					return span;
				}),
			);
			slot.letters = [...slot.el.children];
			// Shrink a long word to fit inside its paper.
			slot.el.style.transform = "none";
			const room = wpx * 2 * 0.82;
			const width = slot.el.scrollWidth || 1;
			slot.fit = Math.min(1, room / width);
			slot.k = -1;
		}
		if (slot.k !== k) {
			slot.k = k;
			slot.letters.forEach((span, j) => {
				const a = s.wobble * (hash(pick, k, j + 1) - 0.5) * 2;
				const dy = (hash(pick, k, j + 31) - 0.5) * size * 0.12;
				span.style.transform = `translateY(${dy}px) rotate(${a}rad)`;
			});
		}
	}

	return api;
}
