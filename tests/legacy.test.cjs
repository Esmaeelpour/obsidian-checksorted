// With the 1.2.0 options off (the default), sorting must behave exactly like
// 1.1.9: same resulting text and same cursor line on thousands of random notes.
//
// One difference is intended. 1.1.9 deleted every line under the completed
// heading that was not a checked task (notes, cancelled tasks, other headings)
// when it moved or restored items. Those lines are now kept. For such notes the
// test checks that nothing else changed: all of 1.1.9's lines are still there,
// in the same order, and the only additions are lines 1.1.9 had deleted.
// Run after `npm run build`: node tests/legacy.test.cjs [iterations]
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DEFAULT_SETTINGS, loadPlugin, run, check, report } = require("./helpers.cjs");

const REFERENCE_URL = "https://github.com/Esmaeelpour/obsidian-checksorted/releases/download/1.1.9/main.js";
const REFERENCE = path.join(__dirname, ".cache", "main-1.1.9.js");

async function reference() {
	if (fs.existsSync(REFERENCE)) return REFERENCE;
	let lastError;
	for (let attempt = 1; attempt <= 4; attempt++) {
		try {
			const res = await fetch(REFERENCE_URL);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			fs.mkdirSync(path.dirname(REFERENCE), { recursive: true });
			fs.writeFileSync(REFERENCE, Buffer.from(await res.arrayBuffer()));
			return REFERENCE;
		} catch (e) {
			lastError = e;
			await new Promise((r) => setTimeout(r, attempt * 2000));
		}
	}
	throw new Error(`Could not download the 1.1.9 reference build from ${REFERENCE_URL}: ${lastError?.cause?.code ?? lastError?.message}`);
}

// Deterministic PRNG so a failure can be reproduced.
let seed = 12345;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

const words = ["milk", "eggs", "bread", "Call mom", "Write report", "a", "b"];
function randomLine() {
	const indent = pick(["", "", "", "    ", "    ", "\t", "        "]);
	const kind = rand();
	if (kind < 0.55) {
		const state = pick([" ", " ", "x", "X", "/", "-"]);
		const text = rand() < 0.1 ? "" : pick(words) + (rand() < 0.15 ? " ✅ 2026-01-01" : "");
		return `${indent}${pick(["-", "-", "*", "+"])} [${state}] ${text}`;
	}
	if (kind < 0.65) return `${indent}- plain bullet`;
	if (kind < 0.75) return `${indent}Some note text`;
	if (kind < 0.85) return "";
	if (kind < 0.9) return "# Title";
	return `${indent}![[pic.png]]`;
}

function randomNote(settings) {
	const lines = [];
	const n = 1 + Math.floor(rand() * 10);
	for (let i = 0; i < n; i++) lines.push(randomLine());
	if (rand() < 0.6) {
		lines.push("");
		lines.push(`${"#".repeat(Number(settings.completedAreaHierarchy))} ${settings.completedAreaName}`);
		const m = Math.floor(rand() * 6);
		for (let i = 0; i < m; i++) lines.push(randomLine());
	}
	return lines.join("\n");
}

const variants = [
	DEFAULT_SETTINGS,
	{ ...DEFAULT_SETTINGS, dateStamp: true },
	{ ...DEFAULT_SETTINGS, sortOrder: "prepend" },
	{ ...DEFAULT_SETTINGS, completedAreaHierarchy: "3", completedAreaName: "Done" },
	{ ...DEFAULT_SETTINGS, sortMethod: "in-place" },
	{ ...DEFAULT_SETTINGS, sortMethod: "in-place", dateStamp: true },
];
const ops = ["move", "moveSilent", "return", "returnClean", "restore", "clear", "sync"];
// The operations that rebuilt the completed area in 1.1.9, deleting other text.
const LOSSY_OPS = new Set(["move", "moveSilent", "restore", "sync"]);

const meaningful = (text) => text.split("\n").map((l) => l.trim()).filter((l) => l !== "");
const headingOf = (settings) => `${"#".repeat(Number(settings.completedAreaHierarchy))} ${settings.completedAreaName}`;

// The lines under the completed heading of a note, trimmed; [] without one.
function completedLines(note, settings) {
	const lines = note.split("\n");
	const at = lines.indexOf(headingOf(settings));
	return at < 0 ? [] : meaningful(lines.slice(at + 1).join("\n"));
}

// Checks that `now` is `old` plus lines that 1.1.9 deleted from the completed
// area, and nothing else.
function assertOnlyKeepsMore(now, old, note, settings) {
	const were = completedLines(note, settings);
	const allowed = new Set([...were, headingOf(settings)]);
	const oldLines = meaningful(old);
	const nowLines = meaningful(now);
	let next = 0;
	const added = [];
	for (const line of nowLines) {
		if (next < oldLines.length && line === oldLines[next]) next++;
		else added.push(line);
	}
	assert.equal(next, oldLines.length, "a line 1.1.9 kept is missing or out of order");
	assert.ok(added.length > 0, "differs from 1.1.9 without keeping more");
	for (const line of added) assert.ok(allowed.has(line), `unexpected new line: ${line}`);
	// Text that was under the heading and is not a task is still in the note.
	for (const line of were) {
		if (!/^[-*+] \[.\]/.test(line)) assert.ok(nowLines.includes(line), `lost: ${line}`);
	}
}

(async () => {
	const oldBuild = await reference();
	const iterations = Number(process.argv[2] ?? 5000);

	let kept = 0;
	check(`${iterations} random notes match 1.1.9`, () => {
		for (let i = 0; i < iterations; i++) {
			const settings = pick(variants);
			// The old settings object lacks the new keys, like an existing user's data.json.
			const current = loadPlugin("main.js", { ...settings, keepSubtasks: false, readingViewAutoMove: false, touchDeleteButton: false });
			const old = loadPlugin(oldBuild, { ...settings });
			const note = randomNote(settings);
			const lines = note.split("\n");
			let cursor = Math.floor(rand() * lines.length);
			let op = pick(ops);
			if (settings.sortMethod === "in-place") {
				// 1.1.9's in-place sort marked the cursor by inserting text at it, which
				// broke sorting when the cursor was at the start of a task line or on a
				// blank line. That bug is fixed (see sorting.test.cjs), so compare only
				// where 1.1.9 was right: the cursor at the end of a non-blank line, and
				// not after a full sync, which can leave it on a blank line.
				while (lines[cursor].trim() === "") cursor = (cursor + 1) % lines.length;
				if (op === "sync") op = "move";
			}
			const ch = lines[cursor].length;
			const a = run(current, op, note, cursor, ch);
			const b = run(old, op, note, cursor, ch);
			try {
				if (a.text !== b.text && LOSSY_OPS.has(op) && settings.sortMethod !== "in-place") {
					assertOnlyKeepsMore(a.text, b.text, note, settings);
					kept++;
					continue;
				}
				assert.equal(a.text, b.text);
				assert.equal(a.cursor.line, b.cursor.line, "cursor line");
			} catch (e) {
				throw new Error(`${e.message}\nop=${op} settings=${JSON.stringify(settings)} cursor=${cursor}\nNOTE:\n${note}\nNOW:\n${a.text}\n1.1.9:\n${b.text}`);
			}
		}
	});

	console.log(`legacy: in ${kept} of ${iterations} notes, text that 1.1.9 deleted is now kept`);
	report("legacy");
})();
