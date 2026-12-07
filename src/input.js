// Keyboard, mouse and gamepad input.
//
// `poll()` is called once per frame and returns the movement vector, the aim, the held action buttons, plus
// one-shot menu actions (navigate, confirm, back, pause) from the gamepad. Keyboard menu actions are delivered
// through the `onKey` callback, because Enter and Space already click the focused button natively.
//
// Actions: left mouse button, right mouse button and Q are the three skills, Space rolls. On a gamepad X, Y and RB
// are the skills and A or B rolls; the right stick aims. A press is latched until the next poll, so a click that
// starts and ends between two frames still reaches the core.

import { BUTTON } from "./data.js";

const DEADZONE = 0.22;
const AIM_DEADZONE = 0.3;
const REPEAT_FIRST = 0.35;
const REPEAT_NEXT = 0.14;

const MOVE_KEYS = {
	KeyW: [0, -1],
	ArrowUp: [0, -1],
	KeyS: [0, 1],
	ArrowDown: [0, 1],
	KeyA: [-1, 0],
	ArrowLeft: [-1, 0],
	KeyD: [1, 0],
	ArrowRight: [1, 0],
};
const ACTION_KEYS = { KeyQ: BUTTON.SKILL3, Space: BUTTON.ROLL };
const MOUSE_BUTTONS = { 0: BUTTON.SKILL1, 2: BUTTON.SKILL2 };
// Standard gamepad mapping: 0 A, 1 B, 2 X, 3 Y, 5 RB.
const PAD_BUTTONS = [
	[2, BUTTON.SKILL1],
	[3, BUTTON.SKILL2],
	[5, BUTTON.SKILL3],
	[0, BUTTON.ROLL],
	[1, BUTTON.ROLL],
];

export function createInput({ onKey, canvas }) {
	const held = new Set();
	let actionKeys = 0; // held action buttons from the keyboard and mouse
	let latched = 0; // pressed since the last poll
	let prevButtons = [];
	let navHeld = 0;
	let navDir = "";
	let padName = "";
	// The last device used: "keys" (keyboard and mouse) or "pad". The skill chips name the buttons of this one.
	let device = "keys";
	// Where the aim comes from: the mouse (a screen point) or the right stick (a direction).
	let aim = { kind: "mouse", x: 0, y: 0 };
	let mouse = null;
	let mouseAt = 0; // when the mouse last moved or was pressed (performance.now())
	let mouseHeld = 0; // the mouse buttons held down

	const press = (bit) => {
		actionKeys |= bit;
		latched |= bit;
	};
	const release = (bit) => {
		actionKeys &= ~bit;
	};

	window.addEventListener("keydown", (e) => {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		device = "keys";
		if (e.code in MOVE_KEYS) {
			held.add(e.code);
			e.preventDefault();
			if (!e.repeat || e.code.startsWith("Arrow"))
				onKey({ nav: MOVE_KEYS[e.code] });
		} else if (e.code === "Escape" || e.code === "KeyP") {
			if (!e.repeat) onKey({ pause: true });
			e.preventDefault();
		} else if (/^Digit[1-3]$/.test(e.code)) {
			onKey({ pick: Number(e.code.slice(5)) - 1 });
		} else if (e.code === "KeyM" && !e.repeat) {
			onKey({ mute: true });
		}
		// Space still clicks a focused menu button; it only rolls when nothing is focused.
		if (
			e.code in ACTION_KEYS &&
			!(e.code === "Space" && e.target instanceof HTMLButtonElement)
		) {
			if (!e.repeat) press(ACTION_KEYS[e.code]);
			if (e.code === "Space") e.preventDefault();
		}
	});
	window.addEventListener("keyup", (e) => {
		held.delete(e.code);
		if (e.code in ACTION_KEYS) release(ACTION_KEYS[e.code]);
	});
	window.addEventListener("blur", () => {
		held.clear();
		actionKeys = 0;
	});
	if (canvas) {
		canvas.addEventListener("pointermove", (e) => {
			mouse = [e.clientX, e.clientY];
			mouseAt = performance.now();
			aim = { kind: "mouse" };
		});
		canvas.addEventListener("pointerdown", (e) => {
			mouse = [e.clientX, e.clientY];
			mouseAt = performance.now();
			mouseHeld = e.buttons;
			aim = { kind: "mouse" };
			if (e.button in MOUSE_BUTTONS) press(MOUSE_BUTTONS[e.button]);
		});
		window.addEventListener("pointerup", (e) => {
			mouseHeld = e.buttons;
			if (e.button in MOUSE_BUTTONS) release(MOUSE_BUTTONS[e.button]);
		});
		canvas.addEventListener("contextmenu", (e) => e.preventDefault());
	}
	window.addEventListener("pointerdown", () => {
		device = "keys";
	});
	window.addEventListener("gamepadconnected", (e) => {
		padName = e.gamepad.id;
	});
	window.addEventListener("gamepaddisconnected", () => {
		padName = "";
	});

	function poll(dt) {
		let mx = 0,
			my = 0;
		for (const code of held) {
			mx += MOVE_KEYS[code][0];
			my += MOVE_KEYS[code][1];
		}
		let buttons = actionKeys | latched;
		latched = 0;
		const out = {
			mx,
			my,
			buttons: 0,
			aim: null,
			nav: null,
			confirm: false,
			back: false,
			pause: false,
			pad: padName,
			device: "keys",
		};

		const pads = navigator.getGamepads ? navigator.getGamepads() : [];
		const pad = Array.from(pads).find((p) => p?.connected);
		if (pad) {
			let ax = pad.axes[0] || 0,
				ay = pad.axes[1] || 0;
			if (Math.hypot(ax, ay) < DEADZONE) {
				ax = 0;
				ay = 0;
			}
			const b = (i) => !!pad.buttons[i]?.pressed;
			const dx = (b(15) ? 1 : 0) - (b(14) ? 1 : 0);
			const dy = (b(13) ? 1 : 0) - (b(12) ? 1 : 0);
			if (ax || ay || dx || dy) {
				mx += ax + dx;
				my += ay + dy;
			}
			const rx = pad.axes[2] || 0,
				ry = pad.axes[3] || 0;
			if (
				ax ||
				ay ||
				dx ||
				dy ||
				Math.hypot(rx, ry) > AIM_DEADZONE ||
				pad.buttons.some((x) => x.pressed)
			)
				device = "pad";
			const pressed = (i) => b(i) && !prevButtons[i];
			out.confirm = pressed(0);
			out.back = pressed(1);
			out.pause = pressed(9);
			for (const [i, bit] of PAD_BUTTONS) if (b(i)) buttons |= bit;

			if (Math.hypot(rx, ry) > AIM_DEADZONE)
				aim = { kind: "stick", x: rx, y: ry };
			else if (aim.kind === "stick") aim = { kind: "stick", x: 0, y: 0 };

			// Menu navigation from stick or d-pad, with key-repeat.
			const sx = ax + dx,
				sy = ay + dy;
			let dir = "";
			if (Math.abs(sx) > 0.5 || Math.abs(sy) > 0.5) {
				dir =
					Math.abs(sx) > Math.abs(sy)
						? sx > 0
							? "r"
							: "l"
						: sy > 0
							? "d"
							: "u";
			}
			if (dir && dir !== navDir) {
				navHeld = REPEAT_FIRST;
				out.nav = dir;
			} else if (dir) {
				navHeld -= dt;
				if (navHeld <= 0) {
					navHeld = REPEAT_NEXT;
					out.nav = dir;
				}
			}
			navDir = dir;
			if (out.nav)
				out.nav = { l: [-1, 0], r: [1, 0], u: [0, -1], d: [0, 1] }[out.nav];
			prevButtons = pad.buttons.map((x) => x.pressed);
		} else {
			prevButtons = [];
			navDir = "";
		}

		const len = Math.hypot(mx, my);
		if (len > 1) {
			mx /= len;
			my /= len;
		}
		out.device = device;
		out.mx = mx;
		out.my = my;
		out.buttons = buttons;
		out.aim =
			aim.kind === "mouse"
				? mouse
					? {
							kind: "mouse",
							x: mouse[0],
							y: mouse[1],
							// Seconds since the mouse last moved or was pressed, and whether a button is held.
							idle: (performance.now() - mouseAt) / 1000,
							held: mouseHeld !== 0,
						}
					: null
				: aim;
		return out;
	}

	return { poll };
}
