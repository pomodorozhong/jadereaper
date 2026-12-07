// Screenshots of the 3D scene views (#71), for comparing them side by side.
//
//     node tools/scene-shots.mjs [out folder] [scene numbers...]
//
// For each view it starts a run in headless Chromium, pauses the game and steps the core itself with fixed
// inputs (so every view is shot at the same moments of the same run): standing, mid-walk, mid-roll and
// mid-attack in the first room, then each boss room. It fails on any console error. Needs ./build.sh first.
// Scene 0 is the flat game with no ?scene, for reference.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { missingWasm, serve } from "./serve.mjs";

const out = process.argv[2] ?? "scene-shots";
const wanted = process.argv.slice(3).map(Number);
const scenes = wanted.length ? wanted : [0, 1, 2, 3, 4, 5];
const TIMEOUT_MS = 30000;
// Button bits (B_* in core/src/defs.rs).
const SKILL1 = 1;
const ROLL = 8;

const missing = missingWasm();
if (missing) {
	console.error(`scene-shots: ${missing}`);
	process.exit(1);
}
mkdirSync(out, { recursive: true });

const server = await serve(0);
const url = `http://localhost:${server.address().port}/`;
// JR_BROWSER_CHANNEL=chromium picks the full browser: on Windows the default headless shell has no WebGPU.
const browser = await chromium.launch({
	args: ["--enable-unsafe-webgpu"],
	channel: process.env.JR_BROWSER_CHANNEL || undefined,
});
const problems = [];
/** Console errors of the page being shot. */
let errors = [];

/** Step the core `n` fixed steps with the given input, and the view's own animation with it. */
const step = (page, n, input = {}) =>
	page.evaluate(
		({ n, mx = 0, my = 0, ax = 0, ay = 0, buttons = 0 }) => {
			const j = window.jadereaper;
			for (let i = 0; i < n; i++) {
				j.core.jr_input(mx, my, ax, ay, buttons);
				j.core.jr_update(1 / 60);
				j.scenes?.advance(new Float32Array(j.state()), 1 / 60);
			}
		},
		{ n, ...input },
	);

/** Step until `test` (run in the page with the animation records) holds, at most `max` steps. */
const stepUntil = (page, test, max, input = {}) =>
	page.evaluate(
		({ test, max, mx = 0, my = 0, ax = 0, ay = 0, buttons = 0 }) => {
			const j = window.jadereaper;
			const ok = new Function("anims", `return (${test})(anims)`);
			for (let i = 0; i < max; i++) {
				if (ok(j.anims())) return i;
				j.core.jr_input(mx, my, ax, ay, buttons);
				j.core.jr_update(1 / 60);
				j.scenes?.advance(new Float32Array(j.state()), 1 / 60);
			}
			return -1;
		},
		{ test: test.toString(), max, ...input },
	);

try {
	for (const n of scenes) {
		const page = await browser.newPage({
			viewport: { width: 1280, height: 720 },
		});
		errors = [];
		page.on("console", (msg) => {
			if (
				msg.type() === "error" &&
				!msg.location().url?.endsWith("favicon.ico")
			)
				errors.push(`${msg.text()} ${msg.location().url ?? ""}`);
		});
		page.on("pageerror", (err) => errors.push(`page error: ${err.message}`));
		page.on("response", (res) => {
			if (res.status() >= 400)
				errors.push(`HTTP ${res.status()}: ${res.url()}`);
		});
		const shot = async (name) => {
			// Two frames, so the paused loop has drawn the stepped state.
			await page.evaluate(
				() =>
					new Promise((r) =>
						requestAnimationFrame(() => requestAnimationFrame(r)),
					),
			);
			await page.screenshot({ path: join(out, `scene${n}-${name}.png`) });
		};

		await page.goto(n ? `${url}?scene=${n}` : url);
		await page.locator("#title:not([hidden])").waitFor({ timeout: TIMEOUT_MS });
		if (n)
			await page.waitForFunction(() => window.jadereaper?.scenes?.view, null, {
				timeout: TIMEOUT_MS,
			});
		await page.locator('#title [data-action="start"]').click();
		await page.locator("#skillpick").waitFor({ state: "visible" });
		await page.waitForTimeout(400);
		for (let i = 0; i < 3; i++)
			await page.locator("#skillCards .card").nth(i).click();
		await page.locator("#pickBegin").click();
		await page.locator("#levelup").waitFor({ state: "visible" });
		await page.waitForTimeout(400);
		await page.locator("#cards .card").first().click();
		await page.locator("#hud").waitFor({ state: "visible" });
		// Pause, hide the pause screen, and drive the core from here.
		await page.keyboard.press("Escape");
		await page.addStyleTag({ content: "#pause{display:none!important}" });

		await step(page, 20);
		await shot("room-stand");
		await step(page, 26, { mx: 1, my: -0.5 });
		await shot("room-walk");
		await step(page, 9, { mx: 1, my: -0.5, buttons: ROLL });
		await shot("room-roll");
		// Wait for the first wave and let it close in, then cut towards the nearest enemy.
		await step(page, 150, { mx: -0.3, my: -0.6 });
		const aim = await page.evaluate(() => {
			const a = window.jadereaper.anims();
			const foe = a
				.slice(1)
				.sort(
					(p, q) =>
						Math.hypot(p.X - a[0].X, p.Y - a[0].Y) -
						Math.hypot(q.X - a[0].X, q.Y - a[0].Y),
				)[0];
			return foe ? { ax: foe.X - a[0].X, ay: foe.Y - a[0].Y } : { ax: 80 };
		});
		await stepUntil(page, (a) => a[0].PHASE === 2 && a[0].K > 0.5, 90, {
			...aim,
			buttons: SKILL1,
		});
		await shot("room-windup");
		await stepUntil(page, (a) => a[0].PHASE === 3, 60, {
			...aim,
			buttons: SKILL1,
		});
		await step(page, 3, aim);
		await shot("room-attack");
		// An enemy winding up, for its warning on the ground.
		await stepUntil(page, (a) => a.slice(1).some((e) => e.PHASE === 2), 400, {
			mx: 0.2,
		});
		await step(page, 14);
		await shot("room-warning");

		for (const [room, name] of [
			[4, "glutton"],
			[5, "dragon"],
		]) {
			await page.evaluate((r) => {
				window.jadereaper.core.jr_enter_room(r);
				window.jadereaper.core.jr_stage_player_hp(100);
			}, room);
			await step(page, 110, { my: -1 });
			await shot(`${name}-stand`);
			await stepUntil(page, (a) => a.slice(1).some((e) => e.PHASE === 2), 600);
			await step(page, 20);
			await shot(`${name}-windup`);
		}

		for (const text of errors) problems.push(`scene ${n}: ${text}`);
		console.log(`scene-shots: scene ${n} done`);
		await page.close();
	}
} catch (err) {
	problems.push(`scene-shots failed: ${err.message}`, ...errors);
} finally {
	await browser.close();
	server.close();
}

if (problems.length) {
	for (const problem of problems) console.error(`  ${problem}`);
	process.exitCode = 1;
} else {
	console.log(`scene-shots: wrote ${out}/`);
}
