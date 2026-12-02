// A small static file server for local play, the Lightbox and the smoke test,
// with no dependencies. WebGPU needs a secure origin, which http://localhost is.
//
//     node tools/serve.mjs [port]   (default 5173; `npm start` runs it)
//
// The Lightbox is then at http://localhost:5173/tools/lightbox.html.
//
// It has two write endpoints for the sound gallery, which both convert a file with ffmpeg and save it into
// assets/sounds/ with its row in SOURCES.md; nothing else is ever written:
//   POST /api/sounds           an uploaded file (decision 0009)
//   POST /api/voices/import    a clip from the clip gallery, for a voice line (decision 0010)
// and read-only ones: GET /api/sounds (the folder's files), GET /api/voices/candidates (the clip gallery's clips)
// and GET /api/voices/clip (one clip's audio, to audition). The clip gallery is the jipandan-clip-gallary
// checkout next to this one, or the folder in CLIP_GALLERY.

import { execFile } from "node:child_process";
import {
	appendFileSync,
	createReadStream,
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
	SOUND_DIR,
	SOUND_FILE,
	SOUND_LICENSES,
	SOUND_LIMITS,
	parseSoundSources,
} from "./content.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// Apart from LOCAL_ONLY below, only what the Pages site publishes is served,
// so a file the game loads but the deploy leaves out fails here too. Must match the copy step in
// .github/workflows/pages.yml. Entries ending in '/' are folders.
const PUBLISHED = ["index.html", "style.css", "src/", "wasm/", "assets/"];

// Served here but not published: tools for working on the game. Decision 0004
// keeps them static, so publishing one later only means moving it to PUBLISHED
// and to the copy step. The game must never load these; the smoke test fails
// if it does.
const LOCAL_ONLY = ["tools/lightbox.html"];

const listed = (list, rel) =>
	list.some((p) => (p.endsWith("/") ? rel.startsWith(p) : rel === p));
export const isLocalOnly = (rel) => listed(LOCAL_ONLY, rel);
const isServed = (rel) => listed(PUBLISHED, rel) || isLocalOnly(rel);

const TYPES = {
	".html": "text/html; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".wgsl": "text/plain; charset=utf-8",
	".wasm": "application/wasm",
	".woff2": "font/woff2",
	".png": "image/png",
	".jpg": "image/jpeg",
	".svg": "image/svg+xml",
	".mp3": "audio/mpeg",
	".md": "text/markdown; charset=utf-8",
	".txt": "text/plain; charset=utf-8",
};

// The built core is not committed (decision 0007): ./build.sh writes it, and CI builds it for the deploy.
// The game needs it; the Lightbox does not, so serving goes ahead without it.
const WASM = "wasm/jadereaper_core.wasm";

/** Why the game cannot load, or null when the built core is there. */
export function missingWasm() {
	if (existsSync(join(ROOT, WASM))) return null;
	return `${WASM} is missing, so the game cannot load. Build it with ./build.sh (needs Rust: rustup target add wasm32-unknown-unknown).`;
}

/** The biggest upload taken before converting: a few minutes of a phone recording. */
const MAX_UPLOAD = 25 * 1024 * 1024;

/**
 * ffmpeg's arguments to turn any audio file into the game's format: mono, 44.1 kHz, silence trimmed from both
 * ends, loudness evened out to -16 LUFS, MP3 at 80 kbps.
 */
export const FFMPEG_ARGS = (input, output) => [
	"-hide_banner",
	"-loglevel",
	"error",
	"-y",
	"-i",
	input,
	"-vn",
	"-ac",
	"1",
	"-ar",
	"44100",
	"-af",
	[
		"silenceremove=start_periods=1:start_threshold=-50dB",
		"areverse",
		"silenceremove=start_periods=1:start_threshold=-50dB",
		"areverse",
		"loudnorm=I=-16:TP=-1.5:LRA=11",
	].join(","),
	"-c:a",
	"libmp3lame",
	"-b:a",
	"80k",
	output,
];

/** A file name for an upload: its name lowercased to a-z, 0-9 and -, as .mp3, not taken yet in `dir`. */
export function soundFileName(original, dir) {
	const stem =
		String(original)
			.split(/[\\/]/)
			.pop()
			.replace(/\.[^.]*$/, "")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 40) || "sound";
	for (let i = 1; ; i++) {
		const name = `${i === 1 ? stem : `${stem}-${i}`}.mp3`;
		if (!existsSync(join(dir, name))) return name;
	}
}

/** Read a request body up to `max` bytes; rejects with a 413 when it is bigger. */
function readBody(req, max) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let size = 0;
		req.on("data", (c) => {
			size += c.length;
			if (size > max) {
				reject(Object.assign(new Error("too big"), { status: 413 }));
				req.destroy();
			} else chunks.push(c);
		});
		req.on("end", () => resolve(Buffer.concat(chunks)));
		req.on("error", reject);
	});
}

const json = (res, status, body) =>
	res
		.writeHead(status, { "Content-Type": "application/json; charset=utf-8" })
		.end(JSON.stringify(body));

const sameOrigin = (req) => req.headers.origin === `http://${req.headers.host}`;

/**
 * Convert `bytes` (any audio file) with ffmpeg, save it into assets/sounds/ under a name made from `hint`, and add
 * its row to SOURCES.md. Answers `{ file, bytes }`, or `{ error }`.
 */
async function saveSound(res, bytes, hint, license, source) {
	const dir = join(ROOT, SOUND_DIR);
	const tmp = mkdtempSync(join(tmpdir(), "jadereaper-sound-"));
	try {
		const input = join(tmp, "upload");
		const output = join(tmp, "out.mp3");
		writeFileSync(input, bytes);
		try {
			await promisify(execFile)("ffmpeg", FFMPEG_ARGS(input, output));
		} catch (err) {
			json(res, err.code === "ENOENT" ? 501 : 422, {
				error:
					err.code === "ENOENT"
						? "Converting needs ffmpeg (brew install ffmpeg), then restart npm start."
						: `ffmpeg could not read it as audio: ${String(
								err.stderr || err.message,
							)
								.trim()
								.split("\n")
								.pop()}`,
			});
			return;
		}
		const mp3 = readFileSync(output);
		if (mp3.length > SOUND_LIMITS.file) {
			json(res, 413, {
				error: `Converted, it is ${Math.ceil(mp3.length / 1024)} KB, over the ${SOUND_LIMITS.file / 1024} KB limit (about 20 s). Trim it and try again.`,
			});
			return;
		}
		const file = soundFileName(hint, dir);
		if (!SOUND_FILE.test(file)) throw new Error(`bad file name ${file}`);
		writeFileSync(join(dir, file), mp3, { flag: "wx" });
		const sources = join(dir, "SOURCES.md");
		const text = readFileSync(sources, "utf8");
		appendFileSync(
			sources,
			`${text.endsWith("\n") ? "" : "\n"}| \`${file}\` | ${license} | ${source} |\n`,
		);
		json(res, 200, { file, bytes: mp3.length });
	} catch (err) {
		json(res, 500, { error: err.message });
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

/**
 * POST /api/sounds?name=<original file name>&license=own|CC0&source=<where it came from>, with the file as the
 * body. Converts it, saves it into assets/sounds/ under a new name, adds its row to SOURCES.md, and answers
 * `{ file, bytes }`, or `{ error }`. Only same-origin requests are taken, so another site open in the
 * browser cannot write here.
 */
async function uploadSound(req, res, url) {
	if (!sameOrigin(req)) {
		json(res, 403, {
			error: "Uploads are only taken from this server's own pages.",
		});
		return;
	}
	const license = url.searchParams.get("license");
	const source = (url.searchParams.get("source") ?? "")
		.replace(/[|\r\n]+/g, " ")
		.trim();
	if (!SOUND_LICENSES.includes(license)) {
		json(res, 400, {
			error: `The license should be ${SOUND_LICENSES.join(" or ")}.`,
		});
		return;
	}
	if (license !== "own" && !source) {
		json(res, 400, { error: "Say where a CC0 sound came from (a link)." });
		return;
	}
	let body;
	try {
		body = await readBody(req, MAX_UPLOAD);
	} catch (err) {
		json(res, err.status ?? 400, {
			error:
				err.status === 413
					? `The file is over ${MAX_UPLOAD / 1024 / 1024} MB; trim it first.`
					: err.message,
		});
		return;
	}
	if (!body.length) {
		json(res, 400, { error: "The file is empty." });
		return;
	}
	await saveSound(
		res,
		body,
		url.searchParams.get("name"),
		license,
		source || "Recorded by the maintainer",
	);
}

/** The clip gallery's folder, or null: CLIP_GALLERY, or jipandan-clip-gallary next to this checkout or its main one. */
export function clipGallery() {
	if (process.env.CLIP_GALLERY)
		return existsSync(process.env.CLIP_GALLERY)
			? process.env.CLIP_GALLERY
			: null;
	const roots = [ROOT];
	// In a worktree, .git is a file pointing into the main checkout's .git folder.
	try {
		const git = readFileSync(join(ROOT, ".git"), "utf8");
		const m = git.match(/^gitdir: (.*)[\\/]\.git[\\/]worktrees[\\/]/m);
		if (m) roots.push(m[1]);
	} catch {}
	for (const root of roots) {
		const dir = join(root, "..", "jipandan-clip-gallary");
		if (existsSync(join(dir, "src", "data", "clips.json"))) return dir;
	}
	return null;
}

/** The clip gallery's clips.json, or null when there is no clip gallery. */
function readClips() {
	const dir = clipGallery();
	if (!dir) return null;
	const data = JSON.parse(
		readFileSync(join(dir, "src", "data", "clips.json"), "utf8"),
	);
	return { dir, data };
}

/** The SOURCES.md source of a clip imported from the clip gallery; also how an earlier import is found. */
export const clipSource = (clip) =>
	`jipandan-clip-gallary src/${clip.audio} (${[
		clip["source-game"],
		clip.recording,
	]
		.filter(Boolean)
		.join(", ")})`.replace(/[|\r\n]+/g, " ");

const NO_GALLERY = {
	error:
		"No clip gallery found: check out jipandan-clip-gallary next to this repository, or set CLIP_GALLERY to its folder, then restart npm start.",
};

/** A listed clip by its `audio` path, so only the clip gallery's own clips are ever read. */
function findClip(clips, audio) {
	return clips.data.clips.find((c) => c.audio === audio) ?? null;
}

/** The handlers for /api/..., by method and path. Each answers JSON or the clip's audio. */
async function api(req, res, url) {
	const route = `${req.method} ${url.pathname}`;
	const dir = join(ROOT, SOUND_DIR);
	const sources = () =>
		parseSoundSources(readFileSync(join(dir, "SOURCES.md"), "utf8"));
	if (route === "POST /api/sounds") return uploadSound(req, res, url);
	if (route === "GET /api/sounds") {
		const files = readdirSync(dir)
			.filter((f) => f !== "SOURCES.md" && !f.startsWith("."))
			.map((file) => ({ file, bytes: statSync(join(dir, file)).size }));
		return json(res, 200, { files, limits: SOUND_LIMITS });
	}
	if (url.pathname.startsWith("/api/voices/")) {
		const clips = readClips();
		// Not an error for the page: it says so in the voice card. (The smoke test fails on any 4xx.)
		if (!clips && route === "GET /api/voices/candidates")
			return json(res, 200, { available: false, ...NO_GALLERY });
		if (!clips) return json(res, 404, NO_GALLERY);
		if (route === "GET /api/voices/candidates") {
			const imported = new Map(
				[...sources()].map(([file, row]) => [row.source, file]),
			);
			return json(res, 200, {
				dimensions: clips.data.dimensions ?? [],
				clips: clips.data.clips.map((c) => {
					const path = join(clips.dir, "src", c.audio);
					return {
						...c,
						bytes: existsSync(path) ? statSync(path).size : 0,
						imported: imported.get(clipSource(c)) ?? null,
					};
				}),
			});
		}
		const clip = findClip(clips, url.searchParams.get("audio"));
		const path = clip && join(clips.dir, "src", clip.audio);
		if (!clip || !existsSync(path))
			return json(res, 404, { error: "No such clip in the clip gallery." });
		if (route === "GET /api/voices/clip") {
			res.writeHead(200, {
				"Content-Type": TYPES[extname(path)] || "application/octet-stream",
				"Content-Length": statSync(path).size,
			});
			createReadStream(path).pipe(res);
			return;
		}
		if (route === "POST /api/voices/import") {
			if (!sameOrigin(req))
				return json(res, 403, {
					error: "Imports are only taken from this server's own pages.",
				});
			const source = clipSource(clip);
			for (const [file, row] of sources())
				if (row.source === source && existsSync(join(dir, file)))
					return json(res, 200, {
						file,
						bytes: statSync(join(dir, file)).size,
						reused: true,
					});
			const stem = clip.audio.split("/").pop();
			return saveSound(res, readFileSync(path), `voice-${stem}`, "own", source);
		}
	}
	res.writeHead(404).end();
}

/** Start serving the repository root on 127.0.0.1. Resolves to the server once it listens. */
export function serve(port = 5173) {
	const server = createServer((req, res) => {
		if (req.url.startsWith("/api/")) {
			api(req, res, new URL(req.url, "http://localhost")).catch((err) =>
				json(res, 500, { error: err.message }),
			);
			return;
		}
		let path;
		try {
			path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
		} catch {
			res.writeHead(400).end();
			return;
		}
		if (path.endsWith("/")) path += "index.html";
		const file = normalize(join(ROOT, path));
		let stat;
		try {
			stat = statSync(file);
		} catch {
			stat = null;
		}
		const inside = file.startsWith(ROOT + sep);
		const rel = inside
			? file
					.slice(ROOT.length + 1)
					.split(sep)
					.join("/")
			: "";
		if (!inside || !isServed(rel) || !stat?.isFile()) {
			res
				.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
				.end("Not found");
			return;
		}
		res.writeHead(200, {
			"Content-Type": TYPES[extname(file)] || "application/octet-stream",
			"Content-Length": stat.size,
			"Cache-Control": "no-cache",
		});
		createReadStream(file).pipe(res);
	});
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, "127.0.0.1", () => resolve(server));
	});
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const port = Number(process.argv[2] || 5173);
	await serve(port);
	console.log(`Serving on http://localhost:${port}`);
	const missing = missingWasm();
	if (missing) console.warn(`Warning: ${missing} The Lightbox still works.`);
}
