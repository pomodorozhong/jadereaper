// Tests for tools/decisions.mjs, with made-up records and the real ones.
// Run with `npm test`.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
	check,
	DIR,
	duplicateNumbers,
	recordNumber,
	statusOf,
} from "./decisions.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const record = (status, extra = "") =>
	[
		"# 0003: Use paper",
		"",
		`- Status: ${status}`,
		"- Date: 2026-11-01",
		"- Issue: #3",
		"",
		"## Context",
		"",
		"Why it came up.",
		"",
		"## Decision",
		"",
		"Paper.",
		"",
		"## Consequences",
		"",
		"No plastic.",
		"",
	].join("\n") + extra;

const NAME = "0003-use-paper.md";
const OTHER = "0004-use-card.md";

/** Check one change of NAME, with OTHER present after it, and return the rewrite messages. */
function rewrites(before, after) {
	return check(
		new Map([[NAME, before]]),
		new Map([
			[NAME, after],
			[OTHER, record("decided")],
		]),
	).rewrites;
}

test("record numbers and statuses", () => {
	assert.equal(recordNumber("0007-build-the-wasm-in-ci.md"), "0007");
	assert.equal(recordNumber("0000-template.md"), null);
	assert.equal(recordNumber("README.md"), null);
	assert.equal(statusOf(record("decided")), "decided");
	assert.equal(statusOf(record("superseded by 0004")), "superseded by 0004");
	assert.equal(statusOf("# No status\n"), null);
});

test("an unchanged decided record passes", () => {
	assert.deepEqual(rewrites(record("decided"), record("decided")), []);
});

test("changing a decided record's text fails", () => {
	const after = record("decided").replace("Paper.", "Paper and glue.");
	const [problem] = rewrites(record("decided"), after);
	assert.match(problem, /^0003-use-paper\.md: its text changed/);
});

test("changing the date or issue line fails", () => {
	const after = record("decided").replace("#3", "#30");
	assert.equal(rewrites(record("decided"), after).length, 1);
});

test("marking it superseded by a record that exists passes", () => {
	assert.deepEqual(
		rewrites(record("decided"), record("superseded by 0004")),
		[],
	);
});

test("marking it superseded by a missing record fails", () => {
	const [problem] = rewrites(record("decided"), record("superseded by 0009"));
	assert.match(problem, /there is no record 0009/);
});

test("any other status change fails", () => {
	for (const status of ["proposed", "decided again", "superseded by 4"])
		assert.match(
			rewrites(record("decided"), record(status))[0],
			/status changed/,
		);
	assert.match(
		rewrites(record("superseded by 0004"), record("decided"))[0],
		/status changed/,
	);
});

test("superseding and changing the text at once fails", () => {
	const after = record("superseded by 0004").replace("Paper.", "Card.");
	assert.match(rewrites(record("decided"), after)[0], /its text changed/);
});

test("adding a Later notes section at the end passes", () => {
	const after = record("decided", "\n## Later notes\n\n- 2026-12-01: moved.\n");
	assert.deepEqual(rewrites(record("decided"), after), []);
	// With the status change in the same PR, and without a trailing newline.
	const both = `${record("superseded by 0004")}\n## Later notes\n\nSee 0004.`;
	assert.deepEqual(rewrites(record("decided"), both), []);
});

test("adding to an existing Later notes section passes", () => {
	const before = record("decided", "\n## Later notes\n\n- One.\n");
	assert.deepEqual(rewrites(before, `${before}- Two.\n`), []);
});

test("editing an existing later note fails", () => {
	const before = record("decided", "\n## Later notes\n\n- One.\n");
	const after = before.replace("- One.", "- Uno.");
	assert.match(rewrites(before, after)[0], /its text changed/);
});

test("text added at the end without the heading fails", () => {
	const after = record("decided", "\nMore consequences.\n");
	assert.match(rewrites(record("decided"), after)[0], /without a `## Later/);
	// Text before the new heading still lands in the last section.
	const sneaked = record("decided", "\nMore.\n\n## Later notes\n\n- One.\n");
	assert.match(rewrites(record("decided"), sneaked)[0], /without a `## Later/);
});

test("a section other than Later notes at the end fails", () => {
	const after = record(
		"decided",
		"\n## Later notes\n\nA.\n\n## Reasons\n\nB.\n",
	);
	assert.match(rewrites(record("decided"), after)[0], /other than/);
});

test("a second Later notes heading fails", () => {
	const before = record("decided", "\n## Later notes\n\n- One.\n");
	const after = `${before}\n## Later notes\n\n- Two.\n`;
	assert.match(rewrites(before, after)[0], /second `## Later notes`/);
});

test("appending to the last line itself fails", () => {
	const before = record("decided").trimEnd();
	assert.match(
		rewrites(before, `${before} And no foil.`)[0],
		/its text changed/,
	);
});

test("deleting or renaming a decided record fails", () => {
	const { rewrites: deleted } = check(
		new Map([[NAME, record("decided")]]),
		new Map([["0003-use-card.md", record("decided")]]),
	);
	assert.deepEqual(deleted, [
		"0003-use-paper.md: the decided record was deleted or renamed",
	]);
});

test("records that are new, or not decided on the base, can change freely", () => {
	const { rewrites: none } = check(
		new Map([
			["0000-template.md", record("decided | superseded by NNNN")],
			["README.md", "# Decision records\n"],
		]),
		new Map([
			[NAME, record("decided").replace("Paper.", "Card.")],
			["0000-template.md", "# Template\n"],
			["README.md", "# Records\n"],
		]),
	);
	assert.deepEqual(none, []);
});

test("without a base, only the numbers are checked", () => {
	assert.deepEqual(check(null, new Map([[NAME, record("decided")]])), {
		duplicates: [],
		rewrites: [],
	});
});

test("two records with the same number fail, as 0007 did with #44 and #50", () => {
	const problems = duplicateNumbers([
		"0006-paper-puppets-in-3d.md",
		"0007-paper-puppet-art-plan.md",
		"0007-build-the-wasm-in-ci.md",
		"0000-template.md",
		"README.md",
	]);
	assert.equal(problems.length, 1);
	assert.match(
		problems[0],
		/^0007-build-the-wasm-in-ci\.md, 0007-paper-puppet-art-plan\.md share the number 0007\./,
	);
});

test("the records in docs/decisions are numbered once each and all decided", () => {
	const names = readdirSync(join(ROOT, DIR));
	assert.deepEqual(duplicateNumbers(names), []);
	for (const name of names.filter(recordNumber)) {
		const status = statusOf(readFileSync(join(ROOT, DIR, name), "utf8"));
		assert.match(status, /^(decided|superseded by \d{4})$/, name);
	}
});
