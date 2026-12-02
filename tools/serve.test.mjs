// Tests for the local server's sound upload (decision 0009): node --test tools/serve.test.mjs (or npm test).
// The upload tests need ffmpeg and are skipped without it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve, soundFileName } from "./serve.mjs";

const SOUNDS = new URL("../assets/sounds/", import.meta.url);

test("upload names are lowercase, -separated .mp3 names that are not taken", () => {
	const dir = mkdtempSync(join(tmpdir(), "jr-names-"));
	try {
		assert.equal(
			soundFileName("Paper Rip (take 2).WAV", dir),
			"paper-rip-take-2.mp3",
		);
		assert.equal(soundFileName("../../etc/passwd.wav", dir), "passwd.mp3");
		assert.equal(soundFileName("木.m4a", dir), "sound.mp3");
		writeFileSync(join(dir, "rip.mp3"), "");
		assert.equal(soundFileName("rip.wav", dir), "rip-2.mp3");
	} finally {
		rmSync(dir, { recursive: true });
	}
});

let ffmpeg = true;
try {
	execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
} catch {
	ffmpeg = false;
}

/** POST to the upload endpoint of a server on a free port. */
async function post(query, body, origin) {
	const server = await serve(0);
	const base = `http://localhost:${server.address().port}`;
	try {
		const res = await fetch(
			`${base}/api/sounds?${new URLSearchParams(query)}`,
			{
				method: "POST",
				body,
				headers: { Origin: origin ?? base },
			},
		);
		return { status: res.status, body: await res.json().catch(() => ({})) };
	} finally {
		server.close();
	}
}

test("uploads from another origin are refused", async () => {
	const { status } = await post(
		{ name: "x.wav", license: "own" },
		"x",
		"http://evil.example",
	);
	assert.equal(status, 403);
});

test("a CC0 upload needs a source, and other licenses are refused", async () => {
	assert.equal(
		(await post({ name: "x.wav", license: "CC0" }, "x")).status,
		400,
	);
	assert.equal(
		(await post({ name: "x.wav", license: "CC BY", source: "y" }, "x")).status,
		400,
	);
});

test("an upload is converted to mono MP3, saved, and listed in SOURCES.md", {
	skip: !ffmpeg && "no ffmpeg",
}, async () => {
	const tmp = mkdtempSync(join(tmpdir(), "jr-upload-"));
	const sourcesBefore = readFileSync(new URL("SOURCES.md", SOUNDS), "utf8");
	let saved;
	try {
		// Half a second of silence, then half a second of a stereo 440 Hz tone, as a WAV.
		const wav = join(tmp, "in.wav");
		execFileSync("ffmpeg", [
			"-loglevel",
			"error",
			"-f",
			"lavfi",
			"-i",
			"anullsrc=r=48000:cl=stereo:d=0.5",
			"-f",
			"lavfi",
			"-i",
			"sine=frequency=440:duration=0.5:sample_rate=48000",
			"-filter_complex",
			"[1]aformat=channel_layouts=stereo[t];[0][t]concat=n=2:v=0:a=1",
			wav,
		]);
		const { status, body } = await post(
			{ name: "Test Tone.wav", license: "own", source: "" },
			readFileSync(wav),
		);
		assert.equal(status, 200, JSON.stringify(body));
		saved = new URL(body.file, SOUNDS);
		assert.match(body.file, /^test-tone(-\d+)?\.mp3$/);
		assert.ok(existsSync(saved));
		const info = JSON.parse(
			execFileSync("ffprobe", [
				"-v",
				"error",
				"-show_streams",
				"-show_format",
				"-of",
				"json",
				saved.pathname,
			]),
		);
		assert.equal(info.streams[0].codec_name, "mp3");
		assert.equal(info.streams[0].channels, 1);
		// The leading silence was trimmed.
		assert.ok(
			Number(info.format.duration) < 0.75,
			`duration ${info.format.duration}`,
		);
		assert.match(
			readFileSync(new URL("SOURCES.md", SOUNDS), "utf8"),
			new RegExp(
				`\\| \`${body.file}\` \\| own \\| Recorded by the maintainer \\|`,
			),
		);
		const junk = await post(
			{ name: "junk.wav", license: "own" },
			"not audio at all",
		);
		assert.equal(junk.status, 422);
	} finally {
		if (saved && existsSync(saved)) rmSync(saved);
		writeFileSync(new URL("SOURCES.md", SOUNDS), sourcesBefore);
		rmSync(tmp, { recursive: true });
	}
});
