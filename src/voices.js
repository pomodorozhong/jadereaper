// The voice-line picker in the sound gallery (?sounds), decision 0010. For the selected row it holds the voice
// entry (chance, priority, gain, cooldown, delay and 5 to 10 clips), guides picking those clips from the clip
// gallery's clips of the matching use case, and shows the sound folder against its 2 MB. The clip gallery and
// importing need the local server (npm start); without it the picker still tunes and plays the voices there are.
// A skill event has a row per weight ("slash", "slash medium+", "slash heavy+"), each with its own voice; the
// heaviest one a skill reaches speaks (voiceFor in src/audio.js).
import { loadSamples, sample } from "./audio.js";
import { VOICES } from "./content.js";

/** The clip gallery's use case to suggest for each event. */
export const VOICE_USE_CASE = {
	hurt: "受傷",
	death: "失敗",
	slash: "攻擊",
	shoot: "攻擊",
	pulse: "攻擊",
	levelup: "贏啦/獎勵",
	clear: "贏啦/獎勵",
	win: "贏啦/獎勵",
	pickup: "贏啦/獎勵",
};
/** A new entry's numbers, by event: dying always speaks and beats everything; a hurt line beats a shout. */
const NEW_VOICE = {
	death: { chance: 1, priority: 3 },
	hurt: { chance: 0.3, priority: 2 },
	win: { chance: 1, priority: 3 },
	clear: { chance: 0.5, priority: 2 },
	levelup: { chance: 0.5, priority: 2 },
	slash: { chance: 0.3, priority: 1 },
	shoot: { chance: 0.3, priority: 1 },
	pulse: { chance: 0.3, priority: 1 },
};
const PICKS = { min: 5, max: 10 };
const WEIGHTS = ["light", "medium", "heavy"];
/** Events whose value is the weight of the skill that fired them (WEIGHTED_EVENTS in tools/content.mjs). */
export const WEIGHTED = ["slash", "shoot", "pulse"];

/** A voice's key: its event, plus " medium+" or " heavy+" for a heavier skill's entry (voiceKey in tools/content.mjs). */
export const voiceKey = (event, weight = 0) =>
	weight ? `${event} ${WEIGHTS[weight]}+` : event;
/** The event and weight of a row or key, such as "slash heavy+". */
export function parseVoiceKey(key) {
	const m = key.match(/^(\S+) (medium|heavy)\+$/);
	return m
		? { event: m[1], weight: WEIGHTS.indexOf(m[2]) }
		: { event: key, weight: 0 };
}
/** The gallery's rows for the sounds `names`: each sound, then a medium+ and a heavy+ row after a skill event. */
export const voiceRows = (names) =>
	names.flatMap((n) =>
		WEIGHTED.includes(n) ? [n, voiceKey(n, 1), voiceKey(n, 2)] : [n],
	);
/** Clip gallery files are 128 kbps; converted voices are 80 kbps (decision 0009). */
const SOURCE_BYTES_PER_S = 16000;
const SAVED_BYTES_PER_S = 10000;
const HEARD_KEY = "jadereaper.voices.heard";

const clone = (v) => JSON.parse(JSON.stringify(v));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const esc = (s) =>
	String(s).replace(
		/[&<>"]/g,
		(c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
	);
const kb = (b) => `${Math.round(b / 1024)} KB`;

/** The "voices" list as game.json writes it, so "Copy values" can paste it over the old one. */
export function voicesJson(voices) {
	const items = Object.entries(voices).map(([key, v]) => {
		const head = {
			name: v.event ?? parseVoiceKey(key).event,
			chance: v.chance,
			priority: v.priority,
			gain: v.gain,
		};
		head.cooldown = v.cooldown;
		if (v.delay) head.delay = v.delay;
		if (v.weight) head.weight = WEIGHTS[v.weight];
		const fields = Object.entries(head)
			.map(([k, x]) => `"${k}": ${JSON.stringify(x)}`)
			.join(", ");
		return `    { ${fields}, "clips": [${v.clips.length ? `\n${v.clips.map((c) => `      ${JSON.stringify(c)}`).join(",\n")}\n    ` : ""}] }`;
	});
	return items.length
		? `  "voices": [\n${items.join(",\n")}\n  ]`
		: `  "voices": []`;
}

function loadHeard() {
	try {
		return new Set(JSON.parse(localStorage.getItem(HEARD_KEY) ?? "[]"));
	} catch {
		return new Set();
	}
}

/**
 * `box` is the card to fill; `store` loads and saves the ?debug values (key "voices"); `onChange` is called after
 * any change, so the gallery can mark the sound as tuned.
 */
export function createVoicePicker({ box, audio, store, onChange }) {
	/** The voice entries being tuned, by key ("slash", "slash heavy+"). */
	const voices = clone(VOICES);
	for (const [key, v] of Object.entries(store.load().voices ?? {})) {
		// Voices tuned before rows per weight were keyed by event alone, with the weight inside.
		const event = v.event ?? key;
		const tuned = { event, ...v, weight: v.weight ?? 0 };
		tuned.delay ??= 0;
		voices[voiceKey(event, tuned.weight)] = tuned;
	}
	for (const [key, v] of Object.entries(voices)) audio.setVoice(key, v);
	let current = null;
	const heard = loadHeard();
	const view = {
		useCase: null,
		batch: "all",
		hideHeard: false,
		sort: "short",
		always: false,
		note: "",
		error: false,
	};
	/** The clip gallery's clips and dimensions, the sound folder's files; null until loaded or when unavailable. */
	let gallery = null;
	let galleryError = "";
	let folder = null;
	const listen = new Audio();
	let listening = null;

	async function loadGallery() {
		try {
			const res = await fetch("api/voices/candidates");
			const body = await res.json().catch(() => ({}));
			if (!res.ok || body.available === false)
				throw new Error(body.error ?? "");
			gallery = body;
			galleryError = "";
		} catch (err) {
			gallery = null;
			galleryError =
				err.message ||
				"Picking clips needs the local server: run npm start and open this page from it.";
		}
	}
	async function loadFolder() {
		try {
			const res = await fetch("api/sounds");
			folder = res.ok ? await res.json() : null;
		} catch {
			folder = null;
		}
	}

	const save = () => {
		const tuned = Object.fromEntries(
			Object.entries(voices).filter(([n, v]) => !same(v, VOICES[n])),
		);
		store.save({ ...store.load(), voices: tuned });
	};
	const changed = (rebuild = true) => {
		audio.setVoice(current, voices[current] ?? null);
		save();
		onChange();
		if (rebuild) build();
	};

	/** The clip gallery's clip a saved file came from, by file name. */
	const clipOf = (file) => gallery?.clips.find((c) => c.imported === file);
	const usedFiles = () =>
		new Set(Object.values(voices).flatMap((v) => v.clips));

	/**
	 * Show which candidate is playing and which were heard, in place: rebuilding the card would reset the
	 * candidate list's scroll. A clip heard just now stays shown with "hide heard" until the next rebuild.
	 */
	function markListening() {
		for (const b of box.querySelectorAll("[data-listen]")) {
			const on = b.dataset.listen === listening;
			b.classList.toggle("on", on);
			b.textContent = on ? "■" : "▶";
			b.closest(".vc-cand")?.classList.toggle(
				"heard",
				heard.has(b.dataset.listen),
			);
		}
		const count = box.querySelector(".vc-heard");
		if (count && heardOf) count.textContent = heardText(heardOf);
	}

	function play(audioPath) {
		listen.pause();
		if (listening === audioPath) {
			listening = null;
			markListening();
			return;
		}
		listening = audioPath;
		listen.src = `api/voices/clip?audio=${encodeURIComponent(audioPath)}`;
		listen.play().catch(() => {});
		listen.onended = () => {
			listening = null;
			markListening();
		};
		heard.add(audioPath);
		try {
			localStorage.setItem(HEARD_KEY, JSON.stringify([...heard]));
		} catch {}
		markListening();
	}

	/** The use case whose "heard" count the card shows. */
	let heardOf = null;
	const heardText = (useCase) => {
		const clips = gallery.clips.filter((c) =>
			[].concat(c["use-case"] ?? []).includes(useCase),
		);
		return `heard ${clips.filter((c) => heard.has(c.audio)).length} of ${clips.length}`;
	};

	async function add(clip) {
		const v = voices[current];
		if (v.clips.length >= PICKS.max) return;
		view.note = `Converting ${clip.title}…`;
		view.error = false;
		build();
		let res;
		let body;
		try {
			res = await fetch(
				`api/voices/import?audio=${encodeURIComponent(clip.audio)}`,
				{ method: "POST" },
			);
			body = await res.json().catch(() => ({}));
		} catch (err) {
			body = { error: err.message };
		}
		if (!res?.ok) {
			view.note = body.error ?? "The import failed.";
			view.error = true;
			build();
			return;
		}
		clip.imported = body.file;
		await loadSamples([body.file]);
		if (!v.clips.includes(body.file)) v.clips.push(body.file);
		view.note = body.reused
			? `Added ${clip.title}: already in assets/sounds/ as ${body.file}, so it is shared.`
			: `Added ${clip.title} as assets/sounds/${body.file} (${kb(body.bytes)}).`;
		await loadFolder();
		changed();
	}

	/** One line about how many clips are picked, and what to do next. */
	function guide(n) {
		if (n === 0)
			return `Pick ${PICKS.min} to ${PICKS.max} lines below: listen to each, then add the best.`;
		if (n < PICKS.min)
			return `${n} picked: pick ${PICKS.min - n} more, so the same line doesn't keep coming back.`;
		if (n < PICKS.max)
			return `${n} picked: enough. Add up to ${PICKS.max - n} more only if they say something new.`;
		return `${n} picked: that's the most. Remove one to add another.`;
	}

	function budget() {
		if (!folder) return "";
		const total = folder.files.reduce((a, f) => a + f.bytes, 0);
		const used = usedFiles();
		const unused = folder.files.filter(
			(f) => f.file.startsWith("voice-") && !used.has(f.file),
		);
		const share = Math.min(1, total / folder.limits.total);
		const color = share > 0.9 ? "#b5402a" : share > 0.7 ? "#c28a2c" : "#2f6b5a";
		return `<div style="display:flex;gap:8px;align-items:center;margin:6px 0">
		  <span title="Every sound file in assets/sounds/, voices and samples (decision 0009)">Sound files</span>
		  <span style="flex:0 1 14em;height:8px;border:1px solid #b9ae95;border-radius:4px;overflow:hidden"><span style="display:block;height:100%;width:${share * 100}%;background:${color}"></span></span>
		  <span>${kb(total)} of ${kb(folder.limits.total)}</span>
		  ${unused.length ? `<span style="color:#b5402a" title="${esc(unused.map((f) => f.file).join(", "))}">${unused.length} voice file${unused.length > 1 ? "s" : ""} no longer picked (${kb(unused.reduce((a, f) => a + f.bytes, 0))}): delete before committing; the check fails on them</span>` : ""}
		</div>`;
	}

	function pickedList(v) {
		return v.clips
			.map((file, i) => {
				const clip = clipOf(file);
				const buf = sample(file);
				const dur = buf ? `${buf.duration.toFixed(1)} s` : "loading";
				const speaking =
					audio.line?.file === file && audio.line?.name === current;
				return `<span class="vc-pick${speaking ? " on" : ""}" data-file="${esc(file)}">
				  <button type="button" data-say="${i}" title="Say this line">▶</button>
				  <span title="${esc(file)}">${esc(clip?.title ?? file)}</span><span class="vc-dim">${dur}</span>
				  <button type="button" data-drop="${i}" title="Remove from this voice (the file stays until you delete it)">✕</button></span>`;
			})
			.join("");
	}

	function candidates(v) {
		if (!gallery)
			return `<div class="vc-dim" style="margin-top:6px">${esc(galleryError || "Loading the clip gallery…")}</div>`;
		const useCases = gallery.dimensions.find((d) => d.key === "use-case")
			?.order ?? [
			...new Set(gallery.clips.flatMap((c) => [].concat(c["use-case"] ?? []))),
		];
		// The gallery's order first, then any others; only use cases that have clips.
		const withClips = new Set(
			gallery.clips.flatMap((c) => [].concat(c["use-case"] ?? [])),
		);
		const allCases = [...new Set([...useCases, ...withClips])].filter((u) =>
			withClips.has(u),
		);
		const batches = [
			...new Set(gallery.clips.map((c) => c.batch ?? c.wave).filter(Boolean)),
		]
			.sort()
			.reverse();
		const useCase =
			view.useCase ??
			VOICE_USE_CASE[parseVoiceKey(current).event] ??
			allCases[0];
		let list = gallery.clips.filter((c) =>
			[].concat(c["use-case"] ?? []).includes(useCase),
		);
		if (view.batch !== "all")
			list = list.filter((c) => (c.batch ?? c.wave) === view.batch);
		if (view.hideHeard) list = list.filter((c) => !heard.has(c.audio));
		list.sort((a, b) =>
			view.sort === "short"
				? a.bytes - b.bytes
				: String(b.batch).localeCompare(String(a.batch)) ||
					a.title.localeCompare(b.title),
		);
		heardOf = useCase;
		const full = v.clips.length >= PICKS.max;
		return `<div class="vc-bar" style="margin-top:8px">
		  <b>Candidates</b>
		  <label>use case <select data-v="useCase">${allCases.map((u) => `<option ${u === useCase ? "selected" : ""}>${esc(u)}</option>`).join("")}</select></label>
		  <label>batch <select data-v="batch"><option value="all">all</option>${batches.map((b) => `<option ${b === view.batch ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>
		  <label>sort <select data-v="sort"><option value="short" ${view.sort === "short" ? "selected" : ""}>shortest first</option><option value="batch" ${view.sort === "batch" ? "selected" : ""}>newest batch first</option></select></label>
		  <label><input type="checkbox" data-v="hideHeard" ${view.hideHeard ? "checked" : ""}> hide heard</label>
		  <span class="vc-dim vc-heard">${heardText(useCase)}</span>
		</div>
		<div class="vc-dim" style="margin:4px 0">Keep the clearest: a mix of words and moods; short lines (under about 2 s) cut in better; skip any with another game's music or sounds behind the voice.</div>
		<div class="vc-cands">${list
			.map((c) => {
				const dur = c.bytes / SOURCE_BYTES_PER_S;
				const picked = c.imported && v.clips.includes(c.imported);
				return `<div class="vc-cand${heard.has(c.audio) ? " heard" : ""}${picked ? " picked" : ""}">
				  <button type="button" data-listen="${esc(c.audio)}" class="${listening === c.audio ? "on" : ""}" title="Listen">${listening === c.audio ? "■" : "▶"}</button>
				  <span class="vc-text"><span class="vc-title" title="${esc(c.title)}\n${esc(c.audio)}">${esc(c.title)}</span>
				  <span class="vc-dim vc-meta">${dur.toFixed(1)} s · ${esc(c["source-game"] ?? "")} · ${esc(c.batch ?? c.wave ?? "")}</span></span>
				  ${picked ? `<span class="vc-dim">picked</span>` : `<button type="button" data-add="${esc(c.audio)}" ${full ? "disabled" : ""} title="Add to this voice (about ${kb(dur * SAVED_BYTES_PER_S)} once converted${c.imported ? "; already in assets/sounds/, so free" : ""})">+ add</button>`}
				</div>`;
			})
			.join("")}</div>`;
	}

	/** Rebuild the card, keeping the candidate list's scroll when it shows the same clips. */
	function build() {
		const old = box.querySelector(".vc-cands");
		const scroll = old?.scrollTop ?? 0;
		const key = `${current} ${view.useCase} ${view.batch} ${view.sort} ${view.hideHeard}`;
		render();
		const list = box.querySelector(".vc-cands");
		if (list && old && key === listKey) list.scrollTop = scroll;
		listKey = key;
	}
	let listKey = null;

	function render() {
		if (!current) return;
		const v = voices[current];
		const { event, weight } = parseVoiceKey(current);
		const useCase = VOICE_USE_CASE[event];
		if (!v) {
			box.innerHTML = `<div class="vc-bar"><b>Voice lines</b>
			  <span class="vc-dim">none for ${esc(current)}.</span>
			  <button type="button" id="vcCreate">+ Add voice lines</button>
			  <span class="vc-dim">${useCase ? `Suggested: the clip gallery's ${esc(useCase)} clips.` : "Speaks some of the time, on top of this sound."}</span></div>`;
			box.querySelector("#vcCreate").onclick = () => {
				voices[current] = {
					event,
					chance: 0.5,
					priority: 1,
					gain: 0.8,
					cooldown: 2,
					delay: 0,
					clips: [],
					...NEW_VOICE[event],
					weight,
				};
				changed();
			};
			return;
		}
		const n = v.clips.length;
		const ok = n >= PICKS.min && n <= PICKS.max;
		const slider = (k, min, max, step, label, title) =>
			`<label title="${title}">${label} <input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${v[k]}"> <output>${v[k]}</output></label>`;
		box.innerHTML = `<div class="vc-bar"><b>Voice lines</b>
		  ${slider("chance", 0, 1, 0.05, "chance", "How often this event speaks: 1 is every time")}
		  <label title="A higher priority cuts off a line that is playing; an equal or lower one stays silent">priority <select data-k="priority">${[1, 2, 3, 4, 5].map((p) => `<option ${p === v.priority ? "selected" : ""}>${p}</option>`).join("")}</select></label>
		  ${slider("gain", 0, 2, 0.05, "gain", "Loudness of the lines")}
		  ${slider("cooldown", 0, 10, 0.5, "cooldown s", "Shortest time between two lines of this event")}
		  ${slider("delay", 0, 1, 0.01, "delay s", "How long after the event the line starts, so it lands after the impact sound instead of on top of it. Heard in the scene; the ▶ buttons play at once")}
		  <span style="flex:1"></span>
		  <button type="button" id="vcSay" ${n ? "" : "disabled"} title="Say a random line, as the game would pick it">▶ Random line</button>
		  <label title="In the scene, speak on every event, ignoring the chance and cooldown, to hear the picks in place"><input type="checkbox" id="vcAlways" ${view.always ? "checked" : ""}> speak every time in the scene</label>
		  <button type="button" id="vcReset" title="This voice back to content/game.json">Reset voice</button>
		  <button type="button" id="vcRemove" title="No voice lines for this event">Remove voice</button>
		</div>
		${WEIGHTED.includes(event) ? `<div class="vc-dim" style="margin-top:4px">${weightNote(event, weight)}</div>` : ""}
		<div style="margin:6px 0;color:${ok ? "#2f6b5a" : "#b5402a"}">${guide(n)}</div>
		<div class="vc-picks">${pickedList(v)}</div>
		${budget()}
		${view.note ? `<div style="color:${view.error ? "#b5402a" : "#7a6f5c"}">${esc(view.note)}</div>` : ""}
		${candidates(v)}`;
		for (const el of box.querySelectorAll("[data-k]")) {
			const k = el.dataset.k;
			el.oninput = () => {
				v[k] = +el.value;
				if (el.nextElementSibling) el.nextElementSibling.textContent = v[k];
				changed(false);
			};
		}
		box.querySelector("#vcSay").onclick = async () => {
			await audio.unlock();
			audio.sayNow(current);
			build();
		};
		box.querySelector("#vcAlways").onchange = (e) => {
			view.always = e.target.checked;
		};
		box.querySelector("#vcReset").onclick = () => {
			if (VOICES[current]) voices[current] = clone(VOICES[current]);
			else delete voices[current];
			changed();
		};
		box.querySelector("#vcRemove").onclick = () => {
			delete voices[current];
			changed();
		};
		for (const b of box.querySelectorAll("[data-say]"))
			b.onclick = async () => {
				await audio.unlock();
				audio.sayNow(current, v.clips[+b.dataset.say]);
				build();
			};
		for (const b of box.querySelectorAll("[data-drop]"))
			b.onclick = () => {
				v.clips.splice(+b.dataset.drop, 1);
				changed();
			};
		for (const el of box.querySelectorAll("[data-v]"))
			el.onchange = () => {
				view[el.dataset.v] = el.type === "checkbox" ? el.checked : el.value;
				build();
			};
		for (const b of box.querySelectorAll("[data-listen]"))
			b.onclick = () => play(b.dataset.listen);
		for (const b of box.querySelectorAll("[data-add]"))
			b.onclick = () =>
				add(gallery.clips.find((c) => c.audio === b.dataset.add));
	}

	/** Which skills a weighted row speaks for, given the other rows of its event. */
	function weightNote(event, weight) {
		const heavier = [1, 2].filter(
			(w) => w > weight && voices[voiceKey(event, w)]?.clips.length,
		);
		const upTo = heavier.length ? WEIGHTS[heavier[0] - 1] : null;
		const which =
			weight === 0
				? upTo
					? `light skills${upTo === "medium" ? " and medium ones" : ""}`
					: "every skill"
				: upTo
					? `${WEIGHTS[weight]} skills`
					: `${WEIGHTS[weight]}${weight === 1 ? " and heavy" : ""} skills`;
		const scene =
			weight > 0
				? ` In the scene, ${event} plays as if from a ${WEIGHTS[weight]} skill.`
				: "";
		return `Speaks for ${which}: the heaviest of ${esc(event)}, ${esc(voiceKey(event, 1))} and ${esc(voiceKey(event, 2))} that has lines and that the skill reaches speaks.${scene}`;
	}

	let lastLine = null;
	Promise.all([loadGallery(), loadFolder()]).then(build);

	return {
		/** Show the voice of row `name` ("slash" or "slash heavy+"). */
		show(name) {
			if (name !== current) {
				view.useCase = null;
				view.note = "";
			}
			current = name;
			build();
		},
		/** Whether a row's voice differs from content/game.json. */
		isTuned(name) {
			return !same(voices[name], VOICES[name]);
		},
		/** Whether the scene should speak on every event. */
		get always() {
			return view.always;
		},
		/** The voices list, for "Copy values". */
		json() {
			return voicesJson(voices);
		},
		/** Every voice back to content/game.json. */
		resetAll() {
			for (const name of new Set([
				...Object.keys(voices),
				...Object.keys(VOICES),
			])) {
				if (VOICES[name]) voices[name] = clone(VOICES[name]);
				else delete voices[name];
				audio.setVoice(name, voices[name] ?? null);
			}
			const rest = store.load();
			delete rest.voices;
			store.save(rest);
			build();
		},
		/** Call every frame: marks the picked line that is speaking. */
		tick() {
			const line = audio.line;
			const now = audio.now();
			const speaking = line && now !== null && now < line.end ? line : null;
			if (speaking === lastLine) return;
			lastLine = speaking;
			for (const el of box.querySelectorAll(".vc-pick"))
				el.classList.toggle(
					"on",
					!!speaking &&
						speaking.name === current &&
						el.dataset.file === speaking.file,
				);
		},
	};
}
