// The 3D scene experiment (#71): five views of the same game that put its flat paper puppets into a 3D world,
// picked with ?scene=1 to ?scene=5 and cycled in play with V on the keyboard or Select/Back on a gamepad.
//
// Without ?scene nothing here is loaded and the game draws as it always has. With it, the core runs exactly the
// same simulation; only the drawing changes. Each view is one module (sceneN.js) and one shader (sceneN.wgsl) on
// top of the shared kit (kit.js, kit.wgsl, mesh.js), so deleting a view's two files and its entry in COUNT below
// removes it.

import { createKit, toGround, toScreen } from "./kit.js";

/** How many views there are: scene1.js to sceneN.js. */
export const COUNT = 5;
/** Standard gamepad mapping: 8 is Select / Back / View. */
const PAD_CYCLE = 8;
/** World units kept round the flat view when the core culls, so a 3D camera that sees further finds its paper. */
const CULL_PAD = 1600;

/** The view number a ?scene value asks for, 1..COUNT (anything else is 1). */
export function sceneNumber(value) {
	const n = Number.parseInt(value, 10);
	return n >= 1 && n <= COUNT ? n : 1;
}

/**
 * @param n the view to start with, 1..COUNT
 * @param renderer the flat renderer (src/renderer.js)
 * @param core the wasm exports
 */
export function createScenes({ n, renderer, core, canvas }) {
	const kit = createKit(renderer.scene, core);
	core.jr_set_cull(CULL_PAD);
	// A draw the GPU rejects is otherwise silent; say so where the smoke test and a developer will see it.
	renderer.scene.device.addEventListener("uncapturederror", (e) => {
		console.error(`scene ${current}: ${e.error.message}`);
	});
	const views = new Map();
	let current = 0;
	let view = null;
	let padHeld = false;

	// A small tag saying which view is showing. Plain system font: it is a tool's label, not game text.
	const tag = document.createElement("div");
	tag.id = "sceneTag";
	tag.style.cssText =
		"position:fixed;left:8px;bottom:8px;z-index:50;padding:3px 10px;" +
		"font:13px/1.4 system-ui,sans-serif;color:#2b2621;background:rgba(246,240,223,.82);" +
		"border:1px solid rgba(43,38,33,.45);border-radius:3px;pointer-events:none;white-space:nowrap";
	document.body.append(tag);

	/** Show view `next` (1..COUNT). Until its shader is ready the flat renderer keeps drawing. */
	async function set(next) {
		current = sceneNumber(next);
		const wanted = current;
		tag.textContent = `scene ${wanted}/${COUNT} ...`;
		const url = new URL(location.href);
		url.searchParams.set("scene", String(wanted));
		history.replaceState(null, "", url);
		try {
			if (!views.has(wanted)) {
				const mod = await import(`./scene${wanted}.js`);
				views.set(wanted, await kit.load(mod.default));
			}
		} catch (err) {
			console.error(`scene ${wanted} could not start`, err);
			if (current === wanted)
				tag.textContent = `scene ${wanted}: ${err.message}`;
			return;
		}
		// A later request may have replaced this one while it loaded.
		if (current !== wanted) return;
		view = views.get(wanted);
		kit.reset(view);
		tag.textContent = `scene ${wanted}/${COUNT}: ${view.spec.name} | V / Select: next`;
	}

	const cycle = () => set((current % COUNT) + 1);

	window.addEventListener("keydown", (e) => {
		if (e.code !== "KeyV" || e.repeat || e.metaKey || e.ctrlKey || e.altKey)
			return;
		if (e.target instanceof HTMLInputElement) return;
		cycle();
	});

	/** Once per frame, after the core's update: step the view's own animation by the frame's time. */
	function advance(state, dt) {
		const pads = navigator.getGamepads ? navigator.getGamepads() : [];
		const pad = Array.from(pads).find((p) => p?.connected);
		const down = !!pad?.buttons[PAD_CYCLE]?.pressed;
		if (down && !padHeld) cycle();
		padHeld = down;
		if (view && view.spec.id === current) kit.advance(view, state, dt);
	}

	/** Draw the frame. False while no view is ready, so the caller draws the flat one. */
	function draw(state) {
		if (!view || view.spec.id !== current || !view.camera) return false;
		kit.draw(view, state);
		return true;
	}

	/** The ground point under a point of the page (client coordinates), or null while no view is ready. */
	function aim(clientX, clientY) {
		if (!view?.camera) return null;
		const r = canvas.getBoundingClientRect();
		const nx = ((clientX - r.left) / r.width) * 2 - 1;
		const ny = 1 - ((clientY - r.top) / r.height) * 2;
		return toGround(view.camera, nx, ny, 0);
	}

	/** Where on the page (client coordinates) the point `up` above ground point (x, y) shows, or null. */
	function place(x, y, up) {
		if (!view?.camera) return null;
		const s = toScreen(view.camera, [x, view.height(x, y) + up, y]);
		const r = canvas.getBoundingClientRect();
		return [
			r.left + (s[0] * 0.5 + 0.5) * r.width,
			r.top + (0.5 - s[1] * 0.5) * r.height,
		];
	}

	set(n);
	return {
		set,
		cycle,
		advance,
		draw,
		aim,
		place,
		get current() {
			return current;
		},
		/** The view that is showing, once it has loaded (for scripted checks). */
		get view() {
			return view?.spec.id === current ? view : null;
		},
	};
}
