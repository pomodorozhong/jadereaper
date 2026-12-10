// Check that a PR does not rewrite a decided record in docs/decisions/, and
// that no two records share a number. The Decisions workflow
// (.github/workflows/decisions.yml) runs it on PRs that touch the records.
//
//     node tools/decisions.mjs [--base <rev>] [--fix-approved]
//
// It reads the records in the working tree. With --base, every record that has
// the status `decided` or `superseded by NNNN` at <rev> must keep its text,
// apart from two changes:
//
// - its `Status` line going from `decided` to `superseded by NNNN`, where
//   NNNN is a record that exists, and
// - text added at the end under a `## Later notes` heading.
//
// Anything else, deleting or renaming the record included, is a rewrite. With
// --fix-approved (the `decision-fix` label on the PR) rewrites are reported
// but pass, for typo, link and renamed-path fixes. Two records with the same
// number always fail; this is what happens when two branches each add the
// next free number and both merge.
//
// Exits 1 when the check fails, 2 on bad arguments.

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const DIR = "docs/decisions";
export const LATER_NOTES = "## Later notes";

const RECORD = /^(\d{4})-.+\.md$/;
const STATUS = /^- Status: *(.*?) *$/m;
const SUPERSEDED = /^superseded by (\d{4})$/;

/** The record number of a file name such as `0007-build-the-wasm-in-ci.md`, or null. The template (0000) is not a record. */
export function recordNumber(name) {
	const m = name.match(RECORD);
	return m && m[1] !== "0000" ? m[1] : null;
}

/** The value of a record's `- Status:` line, or null when it has none. */
export function statusOf(text) {
	return text.match(STATUS)?.[1] ?? null;
}

/** Whether a record with this status is decided and so may no longer be rewritten. */
export function isDecided(status) {
	return status === "decided" || SUPERSEDED.test(status ?? "");
}

/** Problems with records that share a number, given the file names of the records. */
export function duplicateNumbers(names) {
	const byNumber = new Map();
	for (const name of [...names].sort()) {
		const n = recordNumber(name);
		if (n) byNumber.set(n, [...(byNumber.get(n) ?? []), name]);
	}
	return [...byNumber]
		.filter(([, files]) => files.length > 1)
		.map(
			([n, files]) =>
				`${files.join(", ")} share the number ${n}. Give the newer record the next free number, and update its title and the links to it.`,
		);
}

/**
 * Why `after` is not an allowed change of the decided record `before`, or null when it is. `numbers` is the set of
 * record numbers that exist after the change, for checking a `superseded by` status.
 */
export function rewriteOf(before, after, numbers) {
	const from = statusOf(before);
	const to = statusOf(after);
	let base = before;
	if (to !== from) {
		const by = to?.match(SUPERSEDED)?.[1];
		if (from !== "decided" || !by)
			return `its status changed from "${from}" to "${to ?? "(none)"}"; a decided record's status may only become "superseded by NNNN"`;
		if (!numbers.has(by))
			return `its status says "superseded by ${by}", but there is no record ${by}`;
		base = before.replace(STATUS, `- Status: ${to}`);
	}
	if (after === base) return null;
	const kept = base.trimEnd();
	const added = after.slice(kept.length);
	if (!after.startsWith(kept) || !/^\r?\n/.test(added))
		return "its text changed; only additions at the end, under a `## Later notes` heading, are allowed";
	const hasNotes = headings(kept).at(-1) === LATER_NOTES;
	const newHeadings = headings(added);
	if (!hasNotes && !/^## Later notes *\r?\n/.test(added.trimStart()))
		return "text was added at the end without a `## Later notes` heading first";
	if (newHeadings.some((h) => h !== LATER_NOTES) || newHeadings.length > 1)
		return "text added at the end starts a section other than `## Later notes`";
	if (hasNotes && newHeadings.length)
		return "it has a second `## Later notes` heading; add to the existing section";
	return null;
}

const headings = (text) =>
	text
		.split(/\r?\n/)
		.filter((line) => /^## /.test(line))
		.map((line) => line.trimEnd());

/**
 * Check the records. `before` and `after` map file names in docs/decisions/ to their text, before and after the
 * change; `before` is null when there is nothing to compare with. Returns the duplicate-number problems and the
 * rewrites of decided records, each as a list of messages.
 */
export function check(before, after) {
	const numbers = new Set([...after.keys()].map(recordNumber).filter(Boolean));
	const rewrites = [];
	for (const [name, text] of before ?? []) {
		if (!recordNumber(name) || !isDecided(statusOf(text))) continue;
		if (!after.has(name)) {
			rewrites.push(`${name}: the decided record was deleted or renamed`);
			continue;
		}
		const why = rewriteOf(text, after.get(name), numbers);
		if (why) rewrites.push(`${name}: ${why}`);
	}
	return { duplicates: duplicateNumbers(after.keys()), rewrites };
}

function readTree(root) {
	const files = new Map();
	for (const name of readdirSync(join(root, DIR)))
		if (name.endsWith(".md"))
			files.set(name, readFileSync(join(root, DIR, name), "utf8"));
	return files;
}

function readRev(root, rev) {
	const git = (...args) =>
		execFileSync("git", ["-C", root, ...args], {
			encoding: "utf8",
			maxBuffer: 64 << 20,
		});
	const files = new Map();
	const names = git("ls-tree", "--name-only", `${rev}:${DIR}`).split("\n");
	for (const name of names)
		if (name.endsWith(".md"))
			files.set(name, git("show", `${rev}:${DIR}/${name}`));
	return files;
}

function main(args) {
	let base = null;
	let fixApproved = false;
	for (let i = 0; i < args.length; i++) {
		if (args[i] === "--base" && args[i + 1]) base = args[++i];
		else if (args[i] === "--fix-approved") fixApproved = true;
		else {
			console.error(
				"usage: node tools/decisions.mjs [--base <rev>] [--fix-approved]",
			);
			return 2;
		}
	}
	const root = join(dirname(fileURLToPath(import.meta.url)), "..");
	const { duplicates, rewrites } = check(
		base && readRev(root, base),
		readTree(root),
	);
	for (const problem of duplicates) console.error(`decisions: ${problem}`);
	for (const problem of rewrites) console.error(`decisions: ${problem}`);
	if (rewrites.length && fixApproved)
		console.log(
			"decisions: the decision-fix label is on the PR, so these changes pass. It is meant for typo, link and renamed-path fixes only.",
		);
	else if (rewrites.length)
		console.error(
			"decisions: a decided record is not rewritten. To change the decision, write a new record that supersedes it (see docs/decisions/README.md). For a typo, link or renamed-path fix, ask the maintainer for the decision-fix label.",
		);
	const failed = duplicates.length > 0 || (rewrites.length > 0 && !fixApproved);
	if (!failed && !rewrites.length) console.log("decisions: ok");
	return failed ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
	process.exitCode = main(process.argv.slice(2));
